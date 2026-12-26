import type { BomDocument, MemberDefinition } from "@blockml/bom";
import { type ResolvedPreset, type TypeDescription } from "@blockml/framework";
import { type LspDiagnostic } from "./positions.js";
import { type WorkspaceState } from "./workspace.js";
export declare const BLOCK_INFO_REQUEST = "blockml/blockInfo";
export declare const BLOCK_MODEL_REQUEST = "blockml/blockModel";
export declare const MODEL_CHANGED_NOTIFICATION = "blockml/modelChanged";
export type BlockStatus = "ok" | "parseError" | "notABlock";
export interface BlockInfo {
    uri: string;
    version: number | null;
    status: BlockStatus;
    fqn?: string;
    baseTypeChain: string[];
    contracts: string[];
    abstract: boolean;
    unresolvedBaseTypes?: string[];
}
export interface BlockModel {
    uri: string;
    version: number | null;
    status: BlockStatus;
    info: BlockInfo;
    document?: BomDocument;
    effectiveMembers?: MemberDefinition[];
    typeDescriptions?: Record<string, TypeDescription>;
    unresolvedTypes?: string[];
    typeDescriptionsTruncated?: boolean;
    resolvedPresets?: Record<string, ResolvedPreset[]>;
    diagnostics: LspDiagnostic[];
}
export interface BlockInfoParams {
    textDocument: {
        uri: string;
    };
}
export interface BlockModelParams extends BlockInfoParams {
    includeEffectiveMembers?: boolean;
    includeTypeDescriptions?: boolean;
    includeResolvedPresets?: boolean;
}
export interface ModelChangedParams {
    uris: string[] | null;
}
export interface BlockInfoOptions {
    uri?: string;
    version?: number | null;
}
export interface BlockModelOptions extends BlockInfoOptions {
    includeEffectiveMembers?: boolean;
    includeTypeDescriptions?: boolean;
    includeResolvedPresets?: boolean;
}
export declare function notABlockInfo(uri: string, version?: number | null): BlockInfo;
export declare function notABlockModel(uri: string, version?: number | null): BlockModel;
export declare function blockInfoFor(text: string, filePath: string, workspace: WorkspaceState, options?: BlockInfoOptions): BlockInfo;
export declare function blockModelFor(text: string, filePath: string, workspace: WorkspaceState, options?: BlockModelOptions): BlockModel;
//# sourceMappingURL=block-model.d.ts.map