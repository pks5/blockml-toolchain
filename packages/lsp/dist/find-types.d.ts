import type { WorkspaceState } from "./workspace.js";
export declare const FIND_TYPES_REQUEST = "blockml/findTypes";
export interface FindTypesParams {
    baseType: string;
    typeArgument?: string;
}
export interface FindTypesHit {
    fqn: string;
    uri: string;
}
/** Concrete types in the workspace corpus whose baseType chain contains baseType. */
export declare function findTypesFor(workspace: WorkspaceState, params: FindTypesParams): FindTypesHit[];
//# sourceMappingURL=find-types.d.ts.map