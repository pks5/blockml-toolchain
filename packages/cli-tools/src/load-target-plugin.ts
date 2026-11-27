import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { RenderTarget } from "@blockml/compiler";
import type { BomConfig } from "./load-config.js";

export interface TargetCliHints {
  outputDir?: string;
  requiresHostFile?: boolean;
  requiresSrcDir?: boolean;
  documentBootstrap?: "project" | "workspace-core";
  /** When file is omitted, use package.json blockml.library as the host. */
  defaultHostFromPackageLibrary?: boolean;
  /** When --src is omitted, use the host file's directory as the candidate pool. */
  defaultSrcFromHostDir?: boolean;
  /** Without --src/--libraries, scan project packages that declare blockml.library. */
  projectLibraryScan?: boolean;
}

export interface BlockmlTargetDefinition {
  name: string;
  entry: string;
  options: Record<string, unknown>;
}

const BUILTIN_TARGETS = new Set(["blockdoc", "xsd", "fatblock"]);

export function isBuiltinTarget(name: string): boolean {
  return BUILTIN_TARGETS.has(name);
}

export function resolveTargetPackage(config: BomConfig, name: string): string | undefined {
  if (isBuiltinTarget(name)) {
    return undefined;
  }
  if (config.targetPackages?.[name]) {
    return config.targetPackages[name];
  }
  if (name.startsWith("@") || name.includes("/")) {
    return name;
  }
  return undefined;
}

interface BlockmlPackageMeta {
  target?: unknown;
}

const TARGET_KEYS = new Set(["name", "entry", "options"]);

export function readTargetDefinition(value: unknown): BlockmlTargetDefinition {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("blockml.target must be an object with name, entry, and options");
  }
  const target = value as Record<string, unknown>;
  for (const key of Object.keys(target)) {
    if (!TARGET_KEYS.has(key)) {
      throw new Error(`blockml.target has unknown property "${key}"`);
    }
  }
  if (typeof target.name !== "string" || target.name.trim().length === 0) {
    throw new Error("blockml.target.name must be a non-empty string");
  }
  if (typeof target.entry !== "string" || target.entry.trim().length === 0) {
    throw new Error("blockml.target.entry must be a non-empty string");
  }
  if (!target.options || typeof target.options !== "object" || Array.isArray(target.options)) {
    throw new Error("blockml.target.options must be an object");
  }
  return {
    name: target.name.trim(),
    entry: target.entry,
    options: target.options as Record<string, unknown>,
  };
}

export function targetOptionsToCliHints(options: Record<string, unknown>): TargetCliHints {
  const hints: TargetCliHints = {};
  if (typeof options.outputDir === "string" && options.outputDir.trim().length > 0) {
    hints.outputDir = options.outputDir;
  }
  if (options.requiresHostFile === true) {
    hints.requiresHostFile = true;
  }
  if (options.requiresSrcDir === true) {
    hints.requiresSrcDir = true;
  }
  if (options.documentBootstrap === "project" || options.documentBootstrap === "workspace-core") {
    hints.documentBootstrap = options.documentBootstrap;
  }
  if (options.defaultHostFromPackageLibrary === true) {
    hints.defaultHostFromPackageLibrary = true;
  }
  if (options.defaultSrcFromHostDir === true) {
    hints.defaultSrcFromHostDir = true;
  }
  if (options.projectLibraryScan === true) {
    hints.projectLibraryScan = true;
  }
  return hints;
}

export function resolveInstalledPackageJson(packageName: string, from: string): string {
  const start = from.startsWith("file:") ? dirname(fileURLToPath(from)) : dirname(from);
  const relative = join("node_modules", ...packageName.split("/"), "package.json");
  let dir = start;
  while (true) {
    const candidate = join(dir, relative);
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  throw new Error(`Cannot resolve package.json for ${packageName}`);
}

function readBlockmlPackageMeta(packageName: string, rootDir: string): BlockmlPackageMeta {
  try {
    const pkgPath = resolveInstalledPackageJson(packageName, join(rootDir, "package.json"));
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
      blockml?: BlockmlPackageMeta;
    };
    return pkg.blockml ?? {};
  } catch {
    if (packageName.startsWith(".") || isAbsolute(packageName)) {
      const pkgPath = resolve(rootDir, packageName, "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
        blockml?: BlockmlPackageMeta;
      };
      return pkg.blockml ?? {};
    }
    return {};
  }
}

async function importPackageModule(
  packageName: string,
  rootDir: string,
  entry?: string,
): Promise<Record<string, unknown>> {
  if (packageName.startsWith(".") || isAbsolute(packageName)) {
    const base = resolve(rootDir, packageName);
    const modulePath = entry
      ? resolve(base, entry)
      : resolve(base, "index.js");
    return (await import(pathToFileURL(modulePath).href)) as Record<string, unknown>;
  }

  if (entry && entry.startsWith(".")) {
    const pkgPath = resolveInstalledPackageJson(packageName, join(rootDir, "package.json"));
    const modulePath = resolve(dirname(pkgPath), entry);
    return (await import(pathToFileURL(modulePath).href)) as Record<string, unknown>;
  }

  return (await import(packageName)) as Record<string, unknown>;
}

function resolveTargetFactory(
  mod: Record<string, unknown>,
  registryName: string,
): () => RenderTarget {
  const named = mod[registryName];
  if (typeof named === "function") {
    if ((named as { prototype?: { render?: unknown } }).prototype?.render) {
      const Klass = named as new () => RenderTarget;
      return () => new Klass();
    }
    return named as () => RenderTarget;
  }

  const Default = mod.default;
  if (typeof Default === "function") {
    if ((Default as { prototype?: { render?: unknown } }).prototype?.render) {
      const Klass = Default as new () => RenderTarget;
      return () => new Klass();
    }
    return Default as () => RenderTarget;
  }

  throw new Error(
    `Target package for "${registryName}" must export default class, factory, or named "${registryName}" export`,
  );
}

export async function loadTargetFromPackage(
  packageName: string,
  registryName: string,
  rootDir: string,
): Promise<{
  factory: () => RenderTarget;
  registryName: string;
  hints?: TargetCliHints;
}> {
  const meta = readBlockmlPackageMeta(packageName, rootDir);
  const target = readTargetDefinition(meta.target);
  if (target.name !== registryName) {
    throw new Error(
      `Target package name "${target.name}" does not match requested target "${registryName}"`,
    );
  }
  const mod = await importPackageModule(packageName, rootDir, target.entry);
  const loaded: {
    factory: () => RenderTarget;
    registryName: string;
    hints?: TargetCliHints;
  } = {
    factory: resolveTargetFactory(mod, target.name),
    registryName: target.name,
  };
  const hints = targetOptionsToCliHints(target.options);
  if (Object.keys(hints).length > 0) {
    loaded.hints = hints;
  }
  return loaded;
}
