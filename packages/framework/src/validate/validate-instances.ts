import type {
  AggregationDefinition,
  BlockDefinition,
  BlockInstance,
  BomDocument,
  CompositionNode,
  CompositionTemplate,
  Diagnostic,
  MemberDefinition,
} from "@blockml/bom";
import type { TypeRegistry } from "../registry/type-registry.js";
import { resolveEffectiveMembers } from "../resolve/resolve-effective-members.js";
import {
  cardinalityViolation,
  countAssociationTokens,
  countCompositionChildren,
} from "./cardinality.js";
import {
  collectDocumentInstanceIds,
  createInstanceRefScope,
  instanceId,
  resolveInstanceRef,
  type InstanceRefScope,
} from "./instance-ids.js";

function diag(
  code: string,
  message: string,
  file: string,
  line = 1,
  column = 1,
): Diagnostic {
  return { severity: "error", code, message, source: { file, line, column } };
}

function validateInstanceSemantics(
  instance: BlockInstance,
  registry: TypeRegistry,
  file: string,
  diagnostics: Diagnostic[],
): void {
  if (!instance.typeFqn) {
    diagnostics.push(
      diag(
        "BML_UNKNOWN_TYPE",
        "Unknown type: (missing instance typeFqn)",
        file,
        instance.source?.line,
        instance.source?.column,
      ),
    );
    return;
  }
  const typeDoc = registry.get(instance.typeFqn);
  if (!typeDoc) {
    diagnostics.push(
      diag(
        "BML_UNKNOWN_TYPE",
        `Unknown type: ${instance.typeFqn}`,
        file,
        instance.source?.line,
        instance.source?.column,
      ),
    );
    return;
  }
  const effective = resolveEffectiveMembers(typeDoc.block, registry);
  const names = new Set(effective.map((m) => m.name));
  for (const key of Object.keys(instance.memberValues)) {
    if (!names.has(key)) {
      diagnostics.push(
        diag(
          "BML_UNKNOWN_PROPERTY",
          `Unknown property: ${key} on ${instance.typeFqn}`,
          file,
          instance.source?.line,
          instance.source?.column,
        ),
      );
    }
  }
  for (const agg of instance.aggregationCompositions ?? []) {
    if (!names.has(agg.aggregationName)) {
      diagnostics.push(
        diag(
          "BML_UNKNOWN_PROPERTY",
          `Unknown property: ${agg.aggregationName} on ${instance.typeFqn}`,
          file,
          agg.composition.source?.line ?? instance.source?.line,
          agg.composition.source?.column ?? instance.source?.column,
        ),
      );
    }
  }
  validateInstanceCardinality(instance, effective, file, diagnostics);
}

function pushCardinalityViolation(
  message: string | undefined,
  file: string,
  loc: { line?: number; column?: number } | undefined,
  diagnostics: Diagnostic[],
): void {
  if (message) {
    diagnostics.push(diag("BML_CARDINALITY_VIOLATION", message, file, loc?.line, loc?.column));
  }
}

function validateCompositionCardinality(
  compositions: CompositionTemplate[],
  effective: MemberDefinition[],
  file: string,
  fallbackLoc: { line?: number; column?: number } | undefined,
  diagnostics: Diagnostic[],
): void {
  for (const composition of compositions) {
    const member = effective.find(
      (m): m is AggregationDefinition =>
        m.kind === "aggregation" && m.name === composition.aggregationName,
    );
    if (member) {
      pushCardinalityViolation(
        cardinalityViolation(member, countCompositionChildren(composition.children)),
        file,
        composition.source ?? fallbackLoc,
        diagnostics,
      );
    }
  }
}

function validateInstanceCardinality(
  instance: BlockInstance,
  effective: MemberDefinition[],
  file: string,
  diagnostics: Diagnostic[],
): void {
  for (const member of effective) {
    if (member.kind !== "association") {
      continue;
    }
    const value = instance.memberValues[member.name];
    const count = value ? countAssociationTokens(value) : undefined;
    if (count) {
      pushCardinalityViolation(cardinalityViolation(member, count), file, instance.source, diagnostics);
    }
  }
  validateCompositionCardinality(
    (instance.aggregationCompositions ?? []).map((agg) => agg.composition),
    effective,
    file,
    instance.source,
    diagnostics,
  );
}

function validateInstanceRefs(
  instance: BlockInstance,
  ids: InstanceRefScope,
  file: string,
  diagnostics: Diagnostic[],
): void {
  const resolution = instance.basePresets
    ? resolveInstanceRef(instance.basePresets, ids)
    : "resolved";
  if (resolution === "unresolved") {
    diagnostics.push(
      diag(
        "BML_UNRESOLVABLE_INSTANCE_REF",
        `Unresolved basePresets reference: ${instance.basePresets}`,
        file,
        instance.source?.line,
        instance.source?.column,
      ),
    );
  } else if (resolution === "unexported") {
    diagnostics.push(
      diag(
        "BML_UNEXPORTED_INSTANCE_REF",
        `basePresets reference ${instance.basePresets} targets an instance outside a public aggregation`,
        file,
        instance.source?.line,
        instance.source?.column,
      ),
    );
  }

  for (const agg of instance.aggregationCompositions ?? []) {
    for (const child of agg.composition.children) {
      if (child.kind === "blockInstance") {
        validateInstanceRefs(child.instance, ids, file, diagnostics);
      }
    }
  }
}

function validateCompositionNodes(
  nodes: CompositionNode[],
  ids: InstanceRefScope,
  registry: TypeRegistry,
  file: string,
  diagnostics: Diagnostic[],
): void {
  for (const node of nodes) {
    if (node.kind === "blockInstance") {
      const hasEach = node.directives?.some((d) => d.type === "each");
      if (hasEach && !instanceId(node.instance)) {
        diagnostics.push(
          diag(
            "BML_MISSING_ID",
            "bml:each requires explicit bml:id on the block instance",
            file,
            node.source?.line ?? node.instance.source?.line,
            node.source?.column ?? node.instance.source?.column,
          ),
        );
      }
      validateInstanceSemantics(node.instance, registry, file, diagnostics);
      validateInstanceRefs(node.instance, ids, file, diagnostics);
      for (const agg of node.instance.aggregationCompositions ?? []) {
        validateCompositionNodes(agg.composition.children, ids, registry, file, diagnostics);
      }
    } else {
      const hasEach = node.directives?.some((d) => d.type === "each");
      if (hasEach) {
        diagnostics.push(
          diag(
            "BML_MISSING_ID",
            "bml:each requires explicit bml:id on the container element",
            file,
            node.source?.line,
            node.source?.column,
          ),
        );
      }
      validateCompositionNodes(node.children, ids, registry, file, diagnostics);
    }
  }
}

function walkBlockInstances(
  block: BlockDefinition,
  registry: TypeRegistry,
  file: string,
  ids: InstanceRefScope,
  diagnostics: Diagnostic[],
): void {
  if (block.compositions.length > 0) {
    validateCompositionCardinality(
      block.compositions,
      resolveEffectiveMembers(block, registry),
      file,
      block.source,
      diagnostics,
    );
  }
  for (const template of block.compositions) {
    validateCompositionNodes(template.children, ids, registry, file, diagnostics);
  }
  for (const instance of block.constraints ?? []) {
    validateInstanceSemantics(instance, registry, file, diagnostics);
    validateInstanceRefs(instance, ids, file, diagnostics);
    for (const agg of instance.aggregationCompositions ?? []) {
      validateCompositionNodes(agg.composition.children, ids, registry, file, diagnostics);
    }
  }
  for (const member of block.members) {
    for (const instance of member.constraints ?? []) {
      validateInstanceSemantics(instance, registry, file, diagnostics);
      validateInstanceRefs(instance, ids, file, diagnostics);
    }
    if (member.kind === "property") {
      for (const instance of member.suggestions ?? []) {
        validateInstanceSemantics(instance, registry, file, diagnostics);
      }
    }
  }
  for (const sub of block.subBlocks) {
    walkBlockInstances(sub, registry, file, ids, diagnostics);
  }
  for (const embedded of block.embeddedBlocks) {
    walkBlockInstances(embedded, registry, file, ids, diagnostics);
  }
}

export function validateInstances(
  document: BomDocument,
  registry: TypeRegistry,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const file = document.source.filePath ?? "<memory>";
  const ids = createInstanceRefScope(
    document,
    registry,
    collectDocumentInstanceIds(document.block, file),
  );
  walkBlockInstances(document.block, registry, file, ids, diagnostics);
  return diagnostics;
}
