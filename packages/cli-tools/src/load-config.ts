import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { packageExtraLibraries, packageSrcDirName } from "@blockml/framework";

export interface BomConfig {
  outDir?: string;
  srcDir?: string;
  libraries?: string[];
  targetOptions?: Record<string, unknown>;
}

const DEFAULT_CONFIG: Required<Pick<BomConfig, "outDir" | "srcDir">> = {
  outDir: "blockdoc",
  srcDir: "blocks",
};

export function loadConfig(cwd = process.cwd()): BomConfig {
  const srcDir = packageSrcDirName(cwd);
  const libraries = packageExtraLibraries(cwd);
  const configPath = resolve(cwd, "blockml.config.json");
  if (!existsSync(configPath)) {
    return { ...DEFAULT_CONFIG, srcDir, libraries };
  }
  const raw = readFileSync(configPath, "utf8");
  const parsed = JSON.parse(raw) as BomConfig & {
    targets?: unknown;
    targetPackages?: unknown;
    defaultTarget?: unknown;
  };
  const {
    srcDir: _srcFromFile,
    libraries: _librariesFromFile,
    targets: _targetsFromFile,
    targetPackages: _packagesFromFile,
    defaultTarget: _defaultFromFile,
    ...rest
  } = parsed;
  return {
    ...DEFAULT_CONFIG,
    ...rest,
    srcDir,
    libraries,
  };
}
