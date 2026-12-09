import type { BlockDefinition, BlockInstance, BomDocument } from "@blockml/bom";
import type { TypeRegistry } from "../registry/type-registry.js";
export type InstanceIdLoc = {
    file: string;
    line?: number;
    column?: number;
};
export declare function instanceId(instance: BlockInstance): string | undefined;
export declare function collectDocumentInstanceIds(block: BlockDefinition, file: string): Map<string, InstanceIdLoc>;
export type InstanceRefScope = {
    ids: Map<string, InstanceIdLoc>;
    registry: TypeRegistry;
    bindings: Record<string, string>;
    /** FQNs of the current document's Block and its Sub-Blocks / embedded Blocks. */
    localFqns: Set<string>;
    exportCache: Map<string, Map<string, boolean> | null>;
};
export type InstanceRefResolution = "resolved" | "unresolved" | "unexported";
export declare function createInstanceRefScope(document: BomDocument, registry: TypeRegistry, ids: Map<string, InstanceIdLoc>): InstanceRefScope;
/**
 * Splits `{owner}::{id}` into the owning Block FQN and the instance id.
 * Returns ownerFqn undefined for local ids and local nested paths (wall::bottom).
 * Returns null when the owner uses an unbound xmlns prefix.
 */
export declare function parseInstanceRef(token: string, bindings: Record<string, string>): {
    ownerFqn?: string;
    id: string;
} | null;
export declare function resolveInstanceRef(token: string, scope: InstanceRefScope): InstanceRefResolution;
//# sourceMappingURL=instance-ids.d.ts.map