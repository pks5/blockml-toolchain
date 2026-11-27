import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { registerTarget, registeredTargetNames } from "./target-registry.js";
import type { RenderTarget } from "./types.js";

export interface DiscoveredTarget {
  name: string;
  packageName: string;
  options: Record<string, unknown>;
}

interface BlockmlTargetDefinition {
  name: string;
  entry: string;
  options: Record<string, unknown>;
}

const TARGET_KEYS = new Set(["name", "entry", "options"]);

function readTargetDefinition(value: unknown, packageName: string): BlockmlTargetDefinition {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(
      `blockml.target in ${packageName} must be an object with name, entry, and options`,
    );
  }
  const target = value as Record<string, unknown>;
  for (const key of Object.keys(target)) {
    if (!TARGET_KEYS.has(key)) {
      throw new Error(`blockml.target in ${packageName} has unknown property "${key}"`);
    }
  }
  if (typeof target.name !== "string" || target.name.trim().length === 0) {
    throw new Error(`blockml.target.name in ${packageName} must be a non-empty string`);
  }
  if (typeof target.entry !== "string" || target.entry.trim().length === 0) {
    throw new Error(`blockml.target.entry in ${packageName} must be a non-empty string`);
  }
  if (!target.options || typeof target.options !== "object" || Array.isArray(target.options)) {
    throw new Error(`blockml.target.options in ${packageName} must be an object`);
  }
  return {
    name: target.name.trim(),
    entry: target.entry,
    options: target.options as Record<string, unknown>,
  };
}

function resolveInstalledPackageJson(packageName: string, fromFile: string): string | undefined {
  const start = dirname(fromFile);
  const relative = join("node_modules", ...packageName.split("/"), "package.json");
  let dir = start;
  while (true) {
    const candidate = join(dir, relative);
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      return undefined;
    }
    dir = parent;
  }
}

function instantiateDefault(mod: Record<string, unknown>, packageName: string): RenderTarget {
  const Default = mod.default;
  if (typeof Default !== "function") {
    throw new Error(`${packageName} must export a default class or factory`);
  }
  if ((Default as { prototype?: { render?: unknown } }).prototype?.render) {
    const Klass = Default as new () => RenderTarget;
    return new Klass();
  }
  return (Default as () => RenderTarget)();
}

export async function discoverTargets(packageDir: string): Promise<DiscoveredTarget[]> {
  const pkgPath = join(packageDir, "package.json");
  if (!existsSync(pkgPath)) {
    return [];
  }
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
  };
  const declared = [
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
    ...Object.keys(pkg.optionalDependencies ?? {}),
  ];
  const packageNames: string[] = [];
  const seenPackages = new Set<string>();
  for (const name of declared) {
    if (seenPackages.has(name)) {
      continue;
    }
    seenPackages.add(name);
    packageNames.push(name);
  }

  const found: Array<{
    packageName: string;
    definition: BlockmlTargetDefinition;
    packageRoot: string;
  }> = [];
  for (const packageName of packageNames) {
    const installed = resolveInstalledPackageJson(packageName, pkgPath);
    if (!installed) {
      continue;
    }
    const installedPkg = JSON.parse(readFileSync(installed, "utf8")) as {
      blockml?: { target?: unknown };
    };
    if (installedPkg.blockml?.target === undefined) {
      continue;
    }
    found.push({
      packageName,
      definition: readTargetDefinition(installedPkg.blockml.target, packageName),
      packageRoot: dirname(installed),
    });
  }

  const byName = new Map<string, string[]>();
  for (const item of found) {
    const packages = byName.get(item.definition.name) ?? [];
    packages.push(item.packageName);
    byName.set(item.definition.name, packages);
  }
  for (const [name, packages] of byName) {
    if (packages.length > 1) {
      throw new Error(
        `Target name "${name}" is declared by ${packages.join(" and ")}`,
      );
    }
  }

  const already = new Set(registeredTargetNames());
  const result: DiscoveredTarget[] = [];
  for (const item of found) {
    result.push({
      name: item.definition.name,
      packageName: item.packageName,
      options: item.definition.options,
    });
    if (already.has(item.definition.name)) {
      continue;
    }
    const modulePath = resolve(item.packageRoot, item.definition.entry);
    const mod = (await import(pathToFileURL(modulePath).href)) as Record<string, unknown>;
    const target = instantiateDefault(mod, item.packageName);
    if (target.name !== item.definition.name) {
      throw new Error(
        `${item.packageName} instance name "${target.name}" does not match blockml.target.name "${item.definition.name}"`,
      );
    }
    registerTarget(target);
  }
  return result;
}
