import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { collectBaseTypeChain } from "@blockml/framework";
export const FIND_TYPES_REQUEST = "blockml/findTypes";
const TYPE_EXPR_CHARS = /[(){}[\]|<>,:]/;
function firstNamedTypeArgument(block) {
    const expression = block.baseTypeExpression;
    if (expression?.kind !== "named") {
        return undefined;
    }
    const first = expression.typeArguments?.[0];
    return first?.kind === "named" ? first.fqn : undefined;
}
function fileUri(filePath) {
    return isAbsolute(filePath) ? pathToFileURL(filePath).href : filePath;
}
function matchesBaseType(block, workspace, baseType, typeArgument) {
    const chain = collectBaseTypeChain(block, workspace.registry);
    for (const layer of chain) {
        if (layer.baseType !== baseType) {
            continue;
        }
        if (!typeArgument) {
            return true;
        }
        return firstNamedTypeArgument(layer) === typeArgument;
    }
    return false;
}
/** Concrete types in the workspace corpus whose baseType chain contains baseType. */
export function findTypesFor(workspace, params) {
    const baseType = params.baseType?.trim();
    if (!baseType) {
        return [];
    }
    const typeArgument = params.typeArgument?.trim() || undefined;
    const hits = [];
    for (const fqn of workspace.registry.keys()) {
        if (!fqn || TYPE_EXPR_CHARS.test(fqn)) {
            continue;
        }
        const document = workspace.registry.get(fqn);
        const block = document?.block;
        if (!document || !block?.type || block.abstract === true) {
            continue;
        }
        if (!matchesBaseType(block, workspace, baseType, typeArgument)) {
            continue;
        }
        const filePath = document.source?.filePath;
        if (!filePath || filePath.startsWith("<")) {
            continue;
        }
        hits.push({ fqn: block.type, uri: fileUri(filePath) });
    }
    return hits.sort((left, right) => left.fqn.localeCompare(right.fqn));
}
//# sourceMappingURL=find-types.js.map