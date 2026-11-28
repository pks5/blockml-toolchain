import { clearTargets, registerTarget, type RenderTarget } from "@blockml/compiler";
import { discoverTargets } from "@blockml/compiler/node";
import { packageTargetOverrides } from "@blockml/framework";
import { targetOptionsToCliHints, type TargetCliHints } from "./load-target-plugin.js";

let bootstrapped = false;

const customHints = new Map<string, TargetCliHints>();
const mergedOptions = new Map<string, Record<string, unknown>>();

export type { TargetCliHints } from "./load-target-plugin.js";

export function registerTargetFactory(
  name: string,
  factory: () => RenderTarget,
  hints?: TargetCliHints,
): void {
  const target = factory();
  if (target.name !== name) {
    throw new Error(
      `registerTargetFactory name "${name}" does not match target.name "${target.name}"`,
    );
  }
  registerTarget(target);
  if (hints) {
    customHints.set(name, hints);
  }
}

export function getTargetCliHints(name: string): TargetCliHints | undefined {
  return customHints.get(name);
}

export function getMergedTargetOptions(name: string): Record<string, unknown> | undefined {
  return mergedOptions.get(name);
}

export async function bootstrapTargets(rootDir = process.cwd()): Promise<void> {
  if (bootstrapped) {
    return;
  }

  const found = await discoverTargets(rootDir);
  const overrides = packageTargetOverrides(rootDir);
  for (const item of found) {
    const merged = { ...item.options, ...overrides[item.name] };
    mergedOptions.set(item.name, merged);
    if (customHints.has(item.name)) {
      continue;
    }
    const hints = targetOptionsToCliHints(merged);
    if (Object.keys(hints).length > 0) {
      customHints.set(item.name, hints);
    }
  }
  for (const [name, override] of Object.entries(overrides)) {
    if (!mergedOptions.has(name)) {
      mergedOptions.set(name, { ...override });
    }
  }

  bootstrapped = true;
}

export function resetBootstrapTargets(): void {
  bootstrapped = false;
  customHints.clear();
  mergedOptions.clear();
  clearTargets();
}
