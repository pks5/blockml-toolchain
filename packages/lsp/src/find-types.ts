import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import type { BlockDefinition, TypeExpression } from "@blockml/bom";
import { collectBaseTypeChain } from "@blockml/framework";
import type { WorkspaceState } from "./workspace.js";

export const FIND_TYPES_REQUEST = "blockml/findTypes";

const TYPE_EXPR_CHARS = /[(){}[\]|<>,:]/;

export interface FindTypesParams {
  baseType: string;
  typeArgument?: string;
}

export interface FindTypesHit {
  fqn: string;
  uri: string;
}

function firstNamedTypeArgument(block: BlockDefinition): string | undefined {
  const expression: TypeExpression | undefined = block.baseTypeExpression;
  if (expression?.kind !== "named") {
    return undefined;
  }
  const first = expression.typeArguments?.[0];
  return first?.kind === "named" ? first.fqn : undefined;
}

function fileUri(filePath: string): string {
  return isAbsolute(filePath) ? pathToFileURL(filePath).href : filePath;
}

function matchesBaseType(
  block: BlockDefinition,
  workspace: WorkspaceState,
  baseType: string,
  typeArgument: string | undefined,
): boolean {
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
export function findTypesFor(workspace: WorkspaceState, params: FindTypesParams): FindTypesHit[] {
  const baseType = params.baseType?.trim();
  if (!baseType) {
    return [];
  }
  const typeArgument = params.typeArgument?.trim() || undefined;
  const hits: FindTypesHit[] = [];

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
