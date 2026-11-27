import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { packageSrcDirName } from "@blockml/framework";
const DEFAULT_CONFIG = {
    outDir: "blockdoc",
    srcDir: "blocks",
    targets: ["blockdoc"],
    defaultTarget: "blockdoc",
};
export function loadConfig(cwd = process.cwd()) {
    const srcDir = packageSrcDirName(cwd);
    const configPath = resolve(cwd, "blockml.config.json");
    if (!existsSync(configPath)) {
        return { ...DEFAULT_CONFIG, srcDir };
    }
    const raw = readFileSync(configPath, "utf8");
    const parsed = JSON.parse(raw);
    const { srcDir: _fromFile, ...rest } = parsed;
    return {
        ...DEFAULT_CONFIG,
        ...rest,
        srcDir,
        targets: parsed.targets?.length ? parsed.targets : DEFAULT_CONFIG.targets,
        defaultTarget: parsed.defaultTarget ?? DEFAULT_CONFIG.defaultTarget,
    };
}
//# sourceMappingURL=load-config.js.map