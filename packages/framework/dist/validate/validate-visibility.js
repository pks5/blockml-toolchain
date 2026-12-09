import { memberIdentityKey, resolveEffectiveMembers, } from "../resolve/resolve-effective-members.js";
function diag(code, message, file, line = 1, column = 1) {
    return { severity: "error", code, message, source: { file, line, column } };
}
function visibilityKey(member) {
    const vis = member.visibility ?? "public";
    return `${member.name}:${vis}`;
}
function validateBlockVisibility(block, registry, file, diagnostics) {
    // Effective members are merged by logical name, so variants are only visible on local members.
    const seen = new Map();
    for (const member of block.members) {
        const identity = memberIdentityKey(member);
        const first = seen.get(identity);
        if (first) {
            diagnostics.push(diag("BML_DUPLICATE_MEMBER_VISIBILITY_VARIANT", `Duplicate member visibility variant: ${visibilityKey(member)} (already declared as ${visibilityKey(first)})`, file, member.source?.line, member.source?.column));
            continue;
        }
        seen.set(identity, member);
    }
    for (const member of resolveEffectiveMembers(block, registry)) {
        if (member.visibility === "private" && member.override) {
            diagnostics.push(diag("BML_VISIBILITY_PRIVATE_OVERRIDE", `Private member ${member.name} cannot override`, file, member.source?.line, member.source?.column));
        }
    }
    for (const sub of block.subBlocks) {
        validateBlockVisibility(sub, registry, file, diagnostics);
    }
}
export function validateVisibility(document, registry) {
    const diagnostics = [];
    const file = document.source.filePath ?? "<memory>";
    validateBlockVisibility(document.block, registry, file, diagnostics);
    return diagnostics;
}
//# sourceMappingURL=validate-visibility.js.map