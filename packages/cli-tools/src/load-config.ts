import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { packageSrcDirName } from "@blockml/framework";

export interface BomConfig {
  outDir?: string;
  srcDir?: string;
  libraries?: string[];
  targets?: string[];
  /** Registry name → npm package for dynamic target plugin loading. */
  targetPackages?: Record<string, string>;
  targetOptions?: Record<string, unknown>;
  /** Default compile target when omitted on CLI. Default "blockdoc". */
  defaultTarget?: string;
}

const DEFAULT_CONFIG: Required<Pick<BomConfig, "outDir" | "srcDir" | "targets" | "defaultTarget">> = {
  outDir: "blockdoc",
  srcDir: "blocks",
  targets: ["blockdoc"],
  defaultTarget: "blockdoc",
};

export function loadConfig(cwd = process.cwd()): BomConfig {
  const srcDir = packageSrcDirName(cwd);
  const configPath = resolve(cwd, "blockml.config.json");
  if (!existsSync(configPath)) {
    return { ...DEFAULT_CONFIG, srcDir };
  }
  const raw = readFileSync(configPath, "utf8");
  const parsed = JSON.parse(raw) as BomConfig;
  const { srcDir: _fromFile, ...rest } = parsed;
  return {
    ...DEFAULT_CONFIG,
    ...rest,
    srcDir,
    targets: parsed.targets?.length ? parsed.targets : DEFAULT_CONFIG.targets,
    defaultTarget: parsed.defaultTarget ?? DEFAULT_CONFIG.defaultTarget,
  };
}
