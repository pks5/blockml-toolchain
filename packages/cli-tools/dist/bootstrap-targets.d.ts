import { type RenderTarget } from "@blockml/compiler";
import { type TargetCliHints } from "./load-target-plugin.js";
export type { TargetCliHints } from "./load-target-plugin.js";
export declare function registerTargetFactory(name: string, factory: () => RenderTarget, hints?: TargetCliHints): void;
export declare function getTargetCliHints(name: string): TargetCliHints | undefined;
export declare function getMergedTargetOptions(name: string): Record<string, unknown> | undefined;
export declare function bootstrapTargets(rootDir?: string): Promise<void>;
export declare function resetBootstrapTargets(): void;
//# sourceMappingURL=bootstrap-targets.d.ts.map