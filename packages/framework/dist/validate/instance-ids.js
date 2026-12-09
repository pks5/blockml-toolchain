import { resolveEffectiveMembers } from "../resolve/resolve-effective-members.js";
function literalString(val) {
    if (!val || val.kind !== "literal") {
        return undefined;
    }
    return typeof val.value === "string" ? val.value : String(val.value);
}
export function instanceId(instance) {
    return literalString(instance.id);
}
function collectIdsInComposition(nodes, ids, file) {
    for (const node of nodes) {
        if (node.kind === "blockInstance") {
            const id = instanceId(node.instance);
            if (id) {
                const loc = { file };
                if (node.instance.source?.line !== undefined) {
                    loc.line = node.instance.source.line;
                }
                if (node.instance.source?.column !== undefined) {
                    loc.column = node.instance.source.column;
                }
                ids.set(id, loc);
            }
            for (const agg of node.instance.aggregationCompositions ?? []) {
                collectIdsInComposition(agg.composition.children, ids, file);
            }
        }
        else {
            collectIdsInComposition(node.children, ids, file);
        }
    }
}
export function collectDocumentInstanceIds(block, file) {
    const ids = new Map();
    for (const template of block.compositions) {
        collectIdsInComposition(template.children, ids, file);
    }
    for (const sub of block.subBlocks) {
        for (const [id, loc] of collectDocumentInstanceIds(sub, file)) {
            ids.set(id, loc);
        }
    }
    for (const embedded of block.embeddedBlocks) {
        for (const [id, loc] of collectDocumentInstanceIds(embedded, file)) {
            ids.set(id, loc);
        }
    }
    return ids;
}
const QUALIFIED_FQN = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+$/;
const QUALIFIED_QNAME = /^([A-Za-z_][\w-]*):([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)$/;
function collectBlockFqns(block, out) {
    out.add(block.type);
    for (const sub of block.subBlocks) {
        collectBlockFqns(sub, out);
    }
    for (const embedded of block.embeddedBlocks) {
        collectBlockFqns(embedded, out);
    }
    return out;
}
export function createInstanceRefScope(document, registry, ids) {
    return {
        ids,
        registry,
        bindings: document.source.namespaceBindings ?? {},
        localFqns: collectBlockFqns(document.block, new Set()),
        exportCache: new Map(),
    };
}
/**
 * Splits `{owner}::{id}` into the owning Block FQN and the instance id.
 * Returns ownerFqn undefined for local ids and local nested paths (wall::bottom).
 * Returns null when the owner uses an unbound xmlns prefix.
 */
export function parseInstanceRef(token, bindings) {
    const trimmed = token.trim();
    const first = trimmed.indexOf("::");
    if (first < 0) {
        return { id: trimmed };
    }
    const head = trimmed.slice(0, first);
    const id = trimmed.slice(trimmed.lastIndexOf("::") + 2);
    const qname = QUALIFIED_QNAME.exec(head);
    if (qname) {
        const ns = bindings[qname[1]];
        return ns === undefined ? null : { ownerFqn: `${ns}.${qname[2]}`, id };
    }
    if (QUALIFIED_FQN.test(head)) {
        return { ownerFqn: head, id };
    }
    return { id };
}
function findBlockDefinition(block, fqn) {
    if (block.type === fqn) {
        return block;
    }
    for (const child of [...block.subBlocks, ...block.embeddedBlocks]) {
        const found = findBlockDefinition(child, fqn);
        if (found) {
            return found;
        }
    }
    return undefined;
}
function collectExportedIds(nodes, exported, out) {
    for (const node of nodes) {
        if (node.kind === "blockInstance") {
            const id = instanceId(node.instance);
            if (id && !out.get(id)) {
                out.set(id, exported);
            }
            for (const agg of node.instance.aggregationCompositions ?? []) {
                collectExportedIds(agg.composition.children, exported, out);
            }
        }
        else {
            collectExportedIds(node.children, exported, out);
        }
    }
}
/** bml:id → exported (inside a public aggregation) for the Block `ownerFqn`; null if unknown. */
function ownerInstanceIds(ownerFqn, scope) {
    const cached = scope.exportCache.get(ownerFqn);
    if (cached !== undefined) {
        return cached;
    }
    const doc = scope.registry.get(ownerFqn);
    const block = doc ? (findBlockDefinition(doc.block, ownerFqn) ?? doc.block) : undefined;
    let result = null;
    if (block) {
        result = new Map();
        const members = resolveEffectiveMembers(block, scope.registry);
        for (const template of block.compositions) {
            const member = members.find((m) => m.kind === "aggregation" && m.name === template.aggregationName);
            const exported = (member?.visibility ?? "public") === "public";
            collectExportedIds(template.children, exported, result);
        }
    }
    scope.exportCache.set(ownerFqn, result);
    return result;
}
export function resolveInstanceRef(token, scope) {
    const parsed = parseInstanceRef(token, scope.bindings);
    if (!parsed || !parsed.id) {
        return "unresolved";
    }
    if (parsed.ownerFqn === undefined || scope.localFqns.has(parsed.ownerFqn)) {
        return scope.ids.has(parsed.id) ? "resolved" : "unresolved";
    }
    const ids = ownerInstanceIds(parsed.ownerFqn, scope);
    const exported = ids?.get(parsed.id);
    if (exported === undefined) {
        return "unresolved";
    }
    return exported ? "resolved" : "unexported";
}
//# sourceMappingURL=instance-ids.js.map