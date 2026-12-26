import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import type {
  BlockDefinition,
  BlockInstance,
  BomDocument,
  CompositionNode,
  CompositionTemplate,
  Diagnostic,
  MemberDefinition,
} from "@blockml/bom";
import {
  collectBaseTypeChain,
  collectTypeDescriptions,
  resolveEffectiveMembers,
  resolvePresets,
  type ResolvedPreset,
  type TypeDescription,
} from "@blockml/framework";
import { parse } from "@blockml/parser";
import { validate } from "@blockml/validator";
import { diagnosticToLsp, type LspDiagnostic } from "./positions.js";
import { workspaceWithOpenDocument, type WorkspaceState } from "./workspace.js";

export const BLOCK_INFO_REQUEST = "blockml/blockInfo";
export const BLOCK_MODEL_REQUEST = "blockml/blockModel";
export const MODEL_CHANGED_NOTIFICATION = "blockml/modelChanged";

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
  textDocument: { uri: string };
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

interface ParsedSource {
  document: BomDocument | null;
  diagnostics: Diagnostic[];
  workspace: WorkspaceState;
}

function defaultUri(filePath: string): string {
  return isAbsolute(filePath) ? pathToFileURL(filePath).href : filePath;
}

function emptyInfo(uri: string, version: number | null, status: BlockStatus): BlockInfo {
  return { uri, version, status, baseTypeChain: [], contracts: [], abstract: false };
}

export function notABlockInfo(uri: string, version: number | null = null): BlockInfo {
  return emptyInfo(uri, version, "notABlock");
}

export function notABlockModel(uri: string, version: number | null = null): BlockModel {
  return {
    uri,
    version,
    status: "notABlock",
    info: notABlockInfo(uri, version),
    diagnostics: [],
  };
}

function compositionInstances(template: CompositionTemplate): BlockInstance[] {
  const instances: BlockInstance[] = [];
  const walk = (nodes: CompositionNode[]): void => {
    for (const node of nodes) {
      if (node.kind === "blockInstance") {
        instances.push(node.instance);
      } else {
        walk(node.children);
      }
    }
  };
  walk(template.children);
  return instances;
}

function hasLiteralId(instance: BlockInstance): boolean {
  return instance.id?.kind === "literal";
}

function resolvedPresetsOf(
  document: BomDocument,
  filePath: string,
): { resolvedPresets: Record<string, ResolvedPreset[]>; diagnostics: Diagnostic[] } {
  const resolvedPresets: Record<string, ResolvedPreset[]> = {};
  const diagnostics: Diagnostic[] = [];
  for (const member of document.block.members) {
    if (member.kind !== "aggregation" || !member.composition) {
      continue;
    }
    const instances = compositionInstances(member.composition);
    if (!instances.some(hasLiteralId)) {
      continue;
    }
    const resolved = resolvePresets(instances, { file: filePath });
    resolvedPresets[member.name] = resolved.presets;
    diagnostics.push(...resolved.diagnostics);
  }
  return { resolvedPresets, diagnostics };
}

function parseSource(text: string, filePath: string, workspace: WorkspaceState): ParsedSource {
  const parsed = parse(text, { filePath, continueOnError: true });
  return {
    document: parsed.document,
    diagnostics: parsed.diagnostics,
    workspace: parsed.document ? workspaceWithOpenDocument(workspace, parsed.document) : workspace,
  };
}

function resolvedAncestors(block: BlockDefinition, workspace: WorkspaceState): BlockDefinition[] {
  const seen = new Set<string>([block.type]);
  const ancestors: BlockDefinition[] = [];
  for (const ancestor of collectBaseTypeChain(block, workspace.registry).slice(0, -1).reverse()) {
    if (seen.has(ancestor.type)) {
      continue;
    }
    seen.add(ancestor.type);
    ancestors.push(ancestor);
  }
  return ancestors;
}

function infoFromParsed(parsed: ParsedSource, uri: string, version: number | null): BlockInfo {
  const hasParseErrors = parsed.diagnostics.some((d) => d.severity === "error");
  const block = parsed.document?.block;
  if (!block?.type) {
    return emptyInfo(uri, version, hasParseErrors ? "parseError" : "notABlock");
  }

  const ancestors = resolvedAncestors(block, parsed.workspace);
  const contracts = new Set<string>();
  for (const layer of [block, ...ancestors]) {
    for (const contract of layer.contracts ?? []) {
      contracts.add(contract.value);
    }
  }

  const info: BlockInfo = {
    uri,
    version,
    status: hasParseErrors ? "parseError" : "ok",
    fqn: block.type,
    baseTypeChain: ancestors.map((ancestor) => ancestor.type),
    contracts: [...contracts],
    abstract: block.abstract === true,
  };
  const topBaseType = (ancestors[ancestors.length - 1] ?? block).baseType;
  if (topBaseType && !parsed.workspace.registry.has(topBaseType)) {
    info.unresolvedBaseTypes = [topBaseType];
  }
  return info;
}

export function blockInfoFor(
  text: string,
  filePath: string,
  workspace: WorkspaceState,
  options: BlockInfoOptions = {},
): BlockInfo {
  const parsed = parseSource(text, filePath, workspace);
  return infoFromParsed(parsed, options.uri ?? defaultUri(filePath), options.version ?? null);
}

export function blockModelFor(
  text: string,
  filePath: string,
  workspace: WorkspaceState,
  options: BlockModelOptions = {},
): BlockModel {
  const parsed = parseSource(text, filePath, workspace);
  const info = infoFromParsed(parsed, options.uri ?? defaultUri(filePath), options.version ?? null);

  const diagnostics: Diagnostic[] = [...workspace.bootstrapDiagnostics, ...parsed.diagnostics];
  if (parsed.document) {
    const validated = validate(parsed.document, {
      typeRegistry: parsed.workspace.registry,
      continueOnError: true,
    });
    diagnostics.push(...validated.diagnostics);
  }

  const model: BlockModel = {
    uri: info.uri,
    version: info.version,
    status: info.status,
    info,
    diagnostics: diagnostics
      .filter((d) => d.severity === "error")
      .map((d) => diagnosticToLsp(d, text)),
  };
  if (parsed.document) {
    model.document = parsed.document;
    const includeMembers = options.includeEffectiveMembers !== false;
    const includeTypes = options.includeTypeDescriptions === true;
    if (info.fqn && (includeMembers || includeTypes)) {
      const members = resolveEffectiveMembers(parsed.document.block, parsed.workspace.registry);
      if (includeMembers) {
        model.effectiveMembers = members;
      }
      if (includeTypes) {
        const hull = collectTypeDescriptions(members, parsed.workspace.registry);
        model.typeDescriptions = hull.types;
        if (hull.unresolvedTypes.length > 0) {
          model.unresolvedTypes = hull.unresolvedTypes;
        }
        if (hull.truncated) {
          model.typeDescriptionsTruncated = true;
        }
      }
    }
    if (options.includeResolvedPresets === true) {
      const resolved = resolvedPresetsOf(parsed.document, filePath);
      model.resolvedPresets = resolved.resolvedPresets;
      if (resolved.diagnostics.length > 0) {
        model.diagnostics = [
          ...model.diagnostics,
          ...resolved.diagnostics.map((diagnostic) => diagnosticToLsp(diagnostic, text)),
        ];
      }
    }
  }
  return model;
}
