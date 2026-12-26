import type {
  BlockDefinition,
  BlockInstance,
  CompositionNode,
  MemberDefinition,
  PropertyDefinition,
  TypeExpression,
} from "@blockml/bom";
import type { TypeRegistry } from "../registry/type-registry.js";
import { namedTypeFqn } from "../validate/reference-kinds.js";
import { resolveGenericApplication } from "./resolve-generic-application.js";
import { collectBaseTypeChain, resolveEffectiveMembers } from "./resolve-effective-members.js";
import { satisfiesTypeBound } from "./satisfies-type-bound.js";

export const TYPE_DESCRIPTION_DOC_TRUNCATE = 400;
export const DEFAULT_MAX_TYPE_DESCRIPTIONS = 256;

const CONSTANT_TYPE = "org.blockml.bml.type.ConstantType";
const ENUM_TYPE = "org.blockml.bml.type.EnumType";
const STRUCT_TYPE = "org.blockml.bml.type.StructType";
const PRIMITIVE_TYPE = "org.blockml.bml.type.PrimitiveType";
const VALUE_TYPE = "org.blockml.bml.core.ValueType";
const NUMBER_TYPE = "org.blockml.bml.type.Number";
const TEMPORAL_TYPE = "org.blockml.bml.type.Temporal";
const TEXT_TYPE = "org.blockml.bml.type.Text";

const PRIMITIVE_BRANCH_BASES = new Set([PRIMITIVE_TYPE, NUMBER_TYPE, TEMPORAL_TYPE, TEXT_TYPE]);

export type ValueTypeKind =
  | "primitive"
  | "enum"
  | "struct"
  | "constant"
  | "valueType"
  | "block"
  | "unresolved";

export interface TypeDescriptionEnumValue {
  id: string;
  label?: string;
  documentation?: string;
  documentationTruncated?: boolean;
}

export interface TypeDescriptionStructField {
  name: string;
  typeFqn?: string;
  type?: TypeExpression;
  documentation?: string;
  documentationTruncated?: boolean;
}

export interface TypeDescription {
  fqn: string;
  kind: ValueTypeKind;
  baseTypeChain: string[];
  primitiveType?: string;
  summary?: string;
  documentation?: string;
  documentationTruncated?: boolean;
  typeArguments?: TypeExpression[];
  enumValues?: TypeDescriptionEnumValue[];
  fields?: TypeDescriptionStructField[];
  constantValue?: unknown;
  constraints?: BlockInstance[];
}

export interface TypeDescriptionResult {
  types: Record<string, TypeDescription>;
  unresolvedTypes: string[];
  truncated: boolean;
}

export interface CollectTypeDescriptionsOptions {
  maxTypes?: number;
}

interface NamedApplication {
  fqn: string;
  typeArguments?: TypeExpression[];
}

export function collectNamedTypeFqns(expr: TypeExpression | undefined, typeFqn?: string): string[] {
  const out: string[] = [];
  if (typeFqn) {
    out.push(typeFqn);
  }
  if (expr) {
    walkNamedFqns(expr, out);
  }
  return [...new Set(out)];
}

export function classifyValueTypeKind(typeFqn: string, registry: TypeRegistry): ValueTypeKind {
  if (!registry.has(typeFqn)) {
    return "unresolved";
  }
  if (satisfiesTypeBound(typeFqn, CONSTANT_TYPE, registry)) {
    return "constant";
  }
  if (satisfiesTypeBound(typeFqn, ENUM_TYPE, registry)) {
    return "enum";
  }
  if (satisfiesTypeBound(typeFqn, STRUCT_TYPE, registry)) {
    return "struct";
  }
  if (satisfiesTypeBound(typeFqn, PRIMITIVE_TYPE, registry)) {
    return "primitive";
  }
  if (satisfiesTypeBound(typeFqn, VALUE_TYPE, registry)) {
    return "valueType";
  }
  return "block";
}

export function collectEnumValues(
  typeFqn: string,
  registry: TypeRegistry,
): TypeDescriptionEnumValue[] | undefined {
  if (classifyValueTypeKind(typeFqn, registry) !== "enum") {
    return undefined;
  }
  const block = registry.get(typeFqn)?.block;
  if (!block) {
    return undefined;
  }
  const values = resolveEffectiveMembers(block, registry).find(
    (member) => member.kind === "aggregation" && member.name === "values",
  );
  const collected: TypeDescriptionEnumValue[] = [];
  if (values?.kind === "aggregation" && values.composition) {
    collectEnumMembers(values.composition.children, collected);
  }
  return collected;
}

export function collectStructFields(
  typeFqn: string,
  registry: TypeRegistry,
  typeArguments: TypeExpression[] = [],
): TypeDescriptionStructField[] | undefined {
  if (classifyValueTypeKind(typeFqn, registry) !== "struct") {
    return undefined;
  }
  const block = registry.get(typeFqn)?.block;
  if (!block) {
    return undefined;
  }
  const bindings = genericBindings(block, typeArguments, registry);
  const fields: TypeDescriptionStructField[] = [];
  for (const member of resolveEffectiveMembers(block, registry)) {
    if (member.kind !== "property") {
      continue;
    }
    fields.push(describeStructField(member, bindings));
  }
  return fields;
}

export function collectTypeDescriptions(
  members: MemberDefinition[],
  registry: TypeRegistry,
  options: CollectTypeDescriptionsOptions = {},
): TypeDescriptionResult {
  const maxTypes = options.maxTypes ?? DEFAULT_MAX_TYPE_DESCRIPTIONS;
  const types: Record<string, TypeDescription> = {};
  const unresolvedTypes: string[] = [];
  const seen = new Set<string>();
  const signatures = new Map<string, string>();
  const resetToDefaults = new Set<string>();
  const queue: NamedApplication[] = [];
  let truncated = false;

  for (const member of members) {
    if (member.kind !== "property") {
      continue;
    }
    enqueuePropertyType(member, queue);
  }

  while (queue.length > 0) {
    const application = queue.shift()!;
    const signature = applicationSignature(application);
    if (seen.has(application.fqn)) {
      if (
        !resetToDefaults.has(application.fqn) &&
        signatures.get(application.fqn) !== signature
      ) {
        resetToDefaults.add(application.fqn);
        const description = describeNamedType({ fqn: application.fqn }, registry);
        types[application.fqn] = description;
        enqueueDescriptionFollowups(description, queue);
      }
      continue;
    }
    if (seen.size >= maxTypes) {
      truncated = true;
      break;
    }
    seen.add(application.fqn);
    signatures.set(application.fqn, signature);
    const description = describeNamedType(application, registry);
    types[application.fqn] = description;
    if (description.kind === "unresolved") {
      unresolvedTypes.push(application.fqn);
      continue;
    }
    enqueueDescriptionFollowups(description, queue);
  }

  return { types, unresolvedTypes, truncated };
}

function describeNamedType(application: NamedApplication, registry: TypeRegistry): TypeDescription {
  const kind = classifyValueTypeKind(application.fqn, registry);
  if (kind === "unresolved") {
    return { fqn: application.fqn, kind, baseTypeChain: [] };
  }

  const block = registry.get(application.fqn)!.block;
  const chain = collectBaseTypeChain(block, registry);
  const ancestors = chain.slice(0, -1).reverse();
  const description: TypeDescription = {
    fqn: application.fqn,
    kind,
    baseTypeChain: ancestors.map((ancestor) => ancestor.type),
  };

  const primitiveType = primitiveGroundType(block, registry);
  if (primitiveType) {
    description.primitiveType = primitiveType;
  }
  if (block.is) {
    description.summary = block.is;
  }
  assignDocumentation(description, block.documentations?.[0]?.text);

  const typeArguments = effectiveTypeArguments(block, application.typeArguments ?? [], registry);
  if (typeArguments) {
    description.typeArguments = typeArguments;
  }

  if (kind === "enum") {
    description.enumValues = collectEnumValues(application.fqn, registry) ?? [];
  }
  if (kind === "struct") {
    description.fields = collectStructFields(application.fqn, registry, application.typeArguments ?? []) ?? [];
  }
  if (kind === "constant") {
    const constantValue = constantLiteral(block, registry);
    if (constantValue !== undefined) {
      description.constantValue = constantValue;
    }
  }

  const constraints = collectTypeConstraints(block, registry);
  if (constraints.length > 0) {
    description.constraints = constraints;
  }
  return description;
}

function primitiveGroundType(block: BlockDefinition, registry: TypeRegistry): string | undefined {
  for (const layer of [...collectBaseTypeChain(block, registry)].reverse()) {
    if (!satisfiesTypeBound(layer.type, PRIMITIVE_TYPE, registry)) {
      continue;
    }
    if (layer.baseType && PRIMITIVE_BRANCH_BASES.has(layer.baseType)) {
      return layer.type;
    }
  }
  return undefined;
}

function effectiveTypeArguments(
  block: BlockDefinition,
  authored: TypeExpression[],
  registry: TypeRegistry,
): TypeExpression[] | undefined {
  const params = block.genericTypes ?? [];
  if (params.length === 0) {
    return undefined;
  }
  const { bindings } = resolveGenericApplication(params, authored, registry);
  return params.map((param) => bindings.get(param.name) ?? { kind: "genericParam", name: param.name });
}

function genericBindings(
  block: BlockDefinition,
  authored: TypeExpression[],
  registry: TypeRegistry,
): Map<string, TypeExpression> {
  const params = block.genericTypes ?? [];
  if (params.length === 0) {
    return new Map();
  }
  return resolveGenericApplication(params, authored, registry).bindings;
}

function describeStructField(
  member: PropertyDefinition,
  bindings: Map<string, TypeExpression>,
): TypeDescriptionStructField {
  const substituted = member.type
    ? substituteTypeExpression(member.type, bindings)
    : member.typeFqn
      ? ({ kind: "named", fqn: member.typeFqn } satisfies TypeExpression)
      : undefined;
  const field: TypeDescriptionStructField = { name: member.name };
  const typeFqn = namedTypeFqn(substituted, substituted ? undefined : member.typeFqn);
  if (typeFqn && substituted?.kind !== "union" && substituted?.kind !== "anonymousStruct") {
    field.typeFqn = typeFqn;
  }
  if (substituted) {
    field.type = substituted;
  }
  assignDocumentation(field, member.documentations?.[0]?.text);
  return field;
}

export function substituteTypeExpression(
  expr: TypeExpression,
  bindings: Map<string, TypeExpression>,
): TypeExpression {
  switch (expr.kind) {
    case "genericParam": {
      const bound = bindings.get(expr.name);
      return bound ? substituteTypeExpression(bound, bindings) : expr;
    }
    case "named": {
      const next: TypeExpression = { kind: "named", fqn: expr.fqn };
      if (expr.typeArguments?.length) {
        next.typeArguments = expr.typeArguments.map((arg) => substituteTypeExpression(arg, bindings));
      }
      if (expr.instanceConfiguration) {
        next.instanceConfiguration = expr.instanceConfiguration;
      }
      if (expr.multiplicity) {
        next.multiplicity = expr.multiplicity;
      }
      return next;
    }
    case "union":
      return {
        kind: "union",
        alternatives: expr.alternatives.map((alt) => substituteTypeExpression(alt, bindings)),
      };
    case "grouped": {
      const next: TypeExpression = {
        kind: "grouped",
        expression: substituteTypeExpression(expr.expression, bindings),
      };
      if (expr.multiplicity) {
        next.multiplicity = expr.multiplicity;
      }
      return next;
    }
    case "anonymousStruct":
      return {
        kind: "anonymousStruct",
        fields: expr.fields.map((field) => ({
          name: field.name,
          type: substituteTypeExpression(field.type, bindings),
        })),
      };
    case "self":
      return expr;
  }
}

function constantLiteral(block: BlockDefinition, registry: TypeRegistry): unknown {
  const value = resolveEffectiveMembers(block, registry).find(
    (member) => member.kind === "property" && member.name === "value",
  );
  if (value?.kind === "property" && value.value?.kind === "literal") {
    return value.value.value;
  }
  return undefined;
}

function collectTypeConstraints(block: BlockDefinition, registry: TypeRegistry): BlockInstance[] {
  const constraints: BlockInstance[] = [];
  for (const layer of collectBaseTypeChain(block, registry)) {
    for (const constraint of layer.constraints ?? []) {
      constraints.push(constraint);
    }
  }
  return constraints;
}

function applicationSignature(application: NamedApplication): string {
  return JSON.stringify(application.typeArguments ?? []);
}

function enqueueDescriptionFollowups(description: TypeDescription, queue: NamedApplication[]): void {
  for (const arg of description.typeArguments ?? []) {
    enqueueExpression(arg, queue);
  }
  for (const field of description.fields ?? []) {
    enqueueExpression(field.type, queue, field.typeFqn);
  }
}

function enqueuePropertyType(member: PropertyDefinition, queue: NamedApplication[]): void {
  if (member.type) {
    enqueueExpression(member.type, queue, member.typeFqn);
    return;
  }
  if (member.typeFqn) {
    queue.push({ fqn: member.typeFqn });
  }
}

function enqueueExpression(
  expr: TypeExpression | undefined,
  queue: NamedApplication[],
  fallbackFqn?: string,
): void {
  if (expr) {
    walkApplications(expr, queue);
    return;
  }
  if (fallbackFqn) {
    queue.push({ fqn: fallbackFqn });
  }
}

function walkApplications(expr: TypeExpression, queue: NamedApplication[]): void {
  switch (expr.kind) {
    case "named":
      queue.push({
        fqn: expr.fqn,
        ...(expr.typeArguments?.length ? { typeArguments: expr.typeArguments } : {}),
      });
      for (const arg of expr.typeArguments ?? []) {
        walkApplications(arg, queue);
      }
      return;
    case "union":
      for (const alternative of expr.alternatives) {
        walkApplications(alternative, queue);
      }
      return;
    case "grouped":
      walkApplications(expr.expression, queue);
      return;
    case "anonymousStruct":
      for (const field of expr.fields) {
        walkApplications(field.type, queue);
      }
      return;
    case "genericParam":
    case "self":
      return;
  }
}

function walkNamedFqns(expr: TypeExpression, out: string[]): void {
  switch (expr.kind) {
    case "named":
      out.push(expr.fqn);
      for (const arg of expr.typeArguments ?? []) {
        walkNamedFqns(arg, out);
      }
      return;
    case "union":
      for (const alternative of expr.alternatives) {
        walkNamedFqns(alternative, out);
      }
      return;
    case "grouped":
      walkNamedFqns(expr.expression, out);
      return;
    case "anonymousStruct":
      for (const field of expr.fields) {
        walkNamedFqns(field.type, out);
      }
      return;
    case "genericParam":
    case "self":
      return;
  }
}

function collectEnumMembers(nodes: CompositionNode[], out: TypeDescriptionEnumValue[]): void {
  for (const node of nodes) {
    if (node.kind === "blockInstance") {
      const id = node.instance.id;
      if (id?.kind === "literal" && typeof id.value === "string" && id.value.trim()) {
        out.push({ id: id.value.trim() });
      }
      continue;
    }
    collectEnumMembers(node.children, out);
  }
}

function assignDocumentation(
  target: { documentation?: string; documentationTruncated?: boolean },
  text: string | undefined,
): void {
  if (!text) {
    return;
  }
  if (text.length <= TYPE_DESCRIPTION_DOC_TRUNCATE) {
    target.documentation = text;
    return;
  }
  target.documentation = `${text.slice(0, TYPE_DESCRIPTION_DOC_TRUNCATE)}…`;
  target.documentationTruncated = true;
}
