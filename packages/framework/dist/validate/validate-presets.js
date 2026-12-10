import { resolveEffectiveMembers } from "../resolve/resolve-effective-members.js";
function diag(code, message, file, line = 1, column = 1) {
    return { severity: "error", code, message, source: { file, line, column } };
}
function validatePresetProperties(block, registry, file, diagnostics) {
    const effective = resolveEffectiveMembers(block, registry);
    const names = new Set(effective.map((m) => m.name));
    for (const member of block.members) {
        if (member.kind !== "property" || !member.suggestions?.length) {
            continue;
        }
        for (const suggestion of member.suggestions) {
            const propName = suggestion.memberValues["name"];
            if (propName?.kind === "literal" &&
                typeof propName.value === "string" &&
                !names.has(propName.value)) {
                diagnostics.push(diag("BML_UNKNOWN_PROPERTY", `Preset property ${propName.value} is not a member of ${block.type}`, file, suggestion.source?.line, suggestion.source?.column));
            }
        }
    }
    for (const sub of block.subBlocks) {
        validatePresetProperties(sub, registry, file, diagnostics);
    }
}
export function validatePresets(document, registry) {
    const diagnostics = [];
    const file = document.source.filePath ?? "<memory>";
    validatePresetProperties(document.block, registry, file, diagnostics);
    return diagnostics;
}
//# sourceMappingURL=validate-presets.js.map