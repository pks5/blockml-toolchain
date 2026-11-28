import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { packageExtraLibraries, packageSrcDirName } from "@blockml/framework";
const DEFAULT_CONFIG = {
    srcDir: "blocks",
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
    const { outDir: _outDirFromFile, targetOptions: _targetOptionsFromFile, srcDir: _srcFromFile, libraries: _librariesFromFile, targets: _targetsFromFile, targetPackages: _packagesFromFile, defaultTarget: _defaultFromFile, ...rest } = parsed;
    return {
        ...DEFAULT_CONFIG,
        ...rest,
        srcDir,
        libraries,
    };
}
//# sourceMappingURL=load-config.js.map