import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";

export const CONFIG_FILE = "blockml.config.json";
export const DEFAULT_SRC_DIR = "blocks";

export function readJson(path: string): unknown | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

/** True when a disk path is inside a node_modules tree (npm / dependency copy). */
export function isNodeModulesPath(filePath: string | undefined): boolean {
  if (!filePath) {
    return false;
  }
  return filePath.replaceAll("\\", "/").split("/").includes("node_modules");
}

export function canonicalPath(path: string): string {
  const abs = resolve(path);
  try {
    return realpathSync(abs);
  } catch {
    return abs;
  }
}

export interface PackageBlockml {
  library?: string;
  srcDir?: string;
  extraLibraries?: string[];
}

/** package.json blockml object, when it is an object. */
export function readPackageBlockml(packageDir: string): PackageBlockml | undefined {
  const pkg = readJson(join(packageDir, "package.json")) as
    | { blockml?: unknown }
    | undefined;
  const blockml = pkg?.blockml;
  if (!blockml || typeof blockml !== "object" || Array.isArray(blockml)) {
    return undefined;
  }
  return blockml as PackageBlockml;
}

/** True when package.json has a blockml key. That key marks a BlockML package. */
export function packageDeclaresBlockml(packageDir: string): boolean {
  return readPackageBlockml(packageDir) !== undefined;
}

/** Relative source folder: package.json blockml.srcDir, else "blocks". */
export function packageSrcDirName(packageDir: string): string {
  const srcDir = readPackageBlockml(packageDir)?.srcDir;
  if (typeof srcDir === "string" && srcDir.trim().length > 0) {
    return srcDir.trim();
  }
  return DEFAULT_SRC_DIR;
}

/** Absolute source root for a package. */
export function packageSrcDir(packageDir: string): string {
  return resolve(packageDir, packageSrcDirName(packageDir));
}

/** Extra Library.bml paths from package.json blockml.extraLibraries. */
export function packageExtraLibraries(packageDir: string): string[] {
  const value = readPackageBlockml(packageDir)?.extraLibraries;
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim());
}

export function packageDeclaresLibrary(packageDir: string): boolean {
  const library = readPackageBlockml(packageDir)?.library;
  return typeof library === "string" && library.length > 0;
}

/** Blocks/srcDir root when the package is a BlockML module; otherwise undefined. */
export function blockmlPackageBlocksRoot(packageDir: string): string | undefined {
  if (!packageDeclaresBlockml(packageDir)) {
    return undefined;
  }
  return packageSrcDir(packageDir);
}
