import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { packageExtraLibraries, packageSrcDirName } from "@blockml/framework";
const DEFAULT_CONFIG = {
    outDir: "blockdoc",
    srcDir: "blocks",
    targets: ["blockdoc"],
    defaultTarget: "blockdoc",
};
export function loadConfig(cwd = process.cwd()) {
    const srcDir = packageSrcDirName(cwd);
    const libraries = packageExtraLibraries(cwd);
    const configPath = resolve(cwd, "blockml.config.json");
    if (!existsSync(configPath)) {
        return { ...DEFAULT_CONFIG, srcDir, libraries };
    }
    const raw = readFileSync(configPath, "utf8");
    const parsed = JSON.parse(raw);
    const { srcDir: _srcFromFile, libraries: _librariesFromFile, ...rest } = parsed;
    return {
        ...DEFAULT_CONFIG,
        ...rest,
        srcDir,
        libraries,
        targets: parsed.targets?.length ? parsed.targets : DEFAULT_CONFIG.targets,
        defaultTarget: parsed.defaultTarget ?? DEFAULT_CONFIG.defaultTarget,
    };
}
//# sourceMappingURL=load-config.js.map