import type { BlockDefinition, BomDocument, Diagnostic } from "@blockml/bom";
import type { TypeRegistry } from "../registry/type-registry.js";
import { resolveEffectiveMembers } from "../resolve/resolve-effective-members.js";

function diag(
  code: string,
  message: string,
  file: string,
  line = 1,
  column = 1,
): Diagnostic {
  return { severity: "error", code, message, source: { file, line, column } };
}

function validatePresetProperties(
  block: BlockDefinition,
  registry: TypeRegistry,
  file: string,
  diagnostics: Diagnostic[],
): void {
  const effective = resolveEffectiveMembers(block, registry);
  const names = new Set(effective.map((m) => m.name));

  for (const member of block.members) {
    if (member.kind !== "property" || !member.suggestions?.length) {
      continue;
    }
    for (const suggestion of member.suggestions) {
      const propName = suggestion.memberValues["name"];
      if (
        propName?.kind === "literal" &&
        typeof propName.value === "string" &&
        !names.has(propName.value)
      ) {
        diagnostics.push(
          diag(
            "BML_UNKNOWN_PROPERTY",
            `Preset property ${propName.value} is not a member of ${block.type}`,
            file,
            suggestion.source?.line,
            suggestion.source?.column,
          ),
        );
      }
    }
  }

  for (const sub of block.subBlocks) {
    validatePresetProperties(sub, registry, file, diagnostics);
  }
}

export function validatePresets(
  document: BomDocument,
  registry: TypeRegistry,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const file = document.source.filePath ?? "<memory>";
  validatePresetProperties(document.block, registry, file, diagnostics);
  return diagnostics;
}
