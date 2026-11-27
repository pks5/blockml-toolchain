import { clearTargets, registerTarget } from "@blockml/compiler";
import { discoverTargets } from "@blockml/compiler/node";
import { targetOptionsToCliHints } from "./load-target-plugin.js";
let bootstrapped = false;
const customHints = new Map();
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
export async function bootstrapTargets(rootDir = process.cwd()) {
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
export function resetBootstrapTargets() {
    bootstrapped = false;
    customHints.clear();
    clearTargets();
}
//# sourceMappingURL=bootstrap-targets.js.map