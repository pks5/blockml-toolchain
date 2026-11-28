import { clearTargets, registerTarget } from "@blockml/compiler";
import { discoverTargets } from "@blockml/compiler/node";
import { packageTargetOverrides } from "@blockml/framework";
import { targetOptionsToCliHints } from "./load-target-plugin.js";
let bootstrapped = false;
const customHints = new Map();
const mergedOptions = new Map();
export function registerTargetFactory(name, factory, hints) {
    const target = factory();
    if (target.name !== name) {
        throw new Error(`registerTargetFactory name "${name}" does not match target.name "${target.name}"`);
    }
    registerTarget(target);
    if (hints) {
        customHints.set(name, hints);
    }
}
export function getTargetCliHints(name) {
    return customHints.get(name);
}
export function getMergedTargetOptions(name) {
    return mergedOptions.get(name);
}
export async function bootstrapTargets(rootDir = process.cwd()) {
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
export function resetBootstrapTargets() {
    bootstrapped = false;
    customHints.clear();
    mergedOptions.clear();
    clearTargets();
}
//# sourceMappingURL=bootstrap-targets.js.map