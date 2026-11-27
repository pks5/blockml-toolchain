import { clearTargets, registerTarget, type RenderTarget } from "@blockml/compiler";
import { discoverTargets } from "@blockml/compiler/node";
import { targetOptionsToCliHints, type TargetCliHints } from "./load-target-plugin.js";

let bootstrapped = false;

const customHints = new Map<string, TargetCliHints>();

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

export async function bootstrapTargets(rootDir = process.cwd()): Promise<void> {
  if (bootstrapped) {
    return;
  }

  const found = await discoverTargets(rootDir);
  for (const item of found) {
    if (customHints.has(item.name)) {
      continue;
    }
    const hints = targetOptionsToCliHints(item.options);
    if (Object.keys(hints).length > 0) {
      customHints.set(item.name, hints);
    }
  }

  bootstrapped = true;
}

export function resetBootstrapTargets(): void {
  bootstrapped = false;
  customHints.clear();
  clearTargets();
}
