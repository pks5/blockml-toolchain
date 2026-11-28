import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
export const CONFIG_FILE = "blockml.config.json";
export const DEFAULT_SRC_DIR = "blocks";
export function readJson(path) {
    try {
        return JSON.parse(readFileSync(path, "utf8"));
    }
    catch {
        return undefined;
    }
}
/** True when a disk path is inside a node_modules tree (npm / dependency copy). */
export function isNodeModulesPath(filePath) {
    if (!filePath) {
        return false;
    }
    return filePath.replaceAll("\\", "/").split("/").includes("node_modules");
}
export function canonicalPath(path) {
    const abs = resolve(path);
    try {
        return realpathSync(abs);
    }
    catch {
        return abs;
    }
}
/** package.json blockml object, when it is an object. */
export function readPackageBlockml(packageDir) {
    const pkg = readJson(join(packageDir, "package.json"));
    const blockml = pkg?.blockml;
    if (!blockml || typeof blockml !== "object" || Array.isArray(blockml)) {
        return undefined;
    }
    return blockml;
}
/** True when package.json has a blockml key. That key marks a BlockML package. */
export function packageDeclaresBlockml(packageDir) {
    return readPackageBlockml(packageDir) !== undefined;
}
/** Relative source folder: package.json blockml.srcDir, else "blocks". */
export function packageSrcDirName(packageDir) {
    const srcDir = readPackageBlockml(packageDir)?.srcDir;
    if (typeof srcDir === "string" && srcDir.trim().length > 0) {
        return srcDir.trim();
    }
    return DEFAULT_SRC_DIR;
}
/** Absolute source root for a package. */
export function packageSrcDir(packageDir) {
    return resolve(packageDir, packageSrcDirName(packageDir));
}
/** Extra Library.bml paths from package.json blockml.extraLibraries. */
export function packageExtraLibraries(packageDir) {
    const value = readPackageBlockml(packageDir)?.extraLibraries;
    if (!Array.isArray(value)) {
        return [];
    }
    return value
        .filter((item) => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim());
}
/** Partial per-target options from package.json blockml.targets. */
export function packageTargetOverrides(packageDir) {
    const value = readPackageBlockml(packageDir)?.targets;
    if (value === undefined) {
        return {};
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("blockml.targets must be an object keyed by target name");
    }
    const overrides = {};
    for (const [name, entry] of Object.entries(value)) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
            throw new Error(`blockml.targets.${name} must be an object`);
        }
        overrides[name] = entry;
    }
    return overrides;
}
export function packageDeclaresLibrary(packageDir) {
    const library = readPackageBlockml(packageDir)?.library;
    return typeof library === "string" && library.length > 0;
}
/** Blocks/srcDir root when the package is a BlockML module; otherwise undefined. */
export function blockmlPackageBlocksRoot(packageDir) {
    if (!packageDeclaresBlockml(packageDir)) {
        return undefined;
    }
    return packageSrcDir(packageDir);
}
//# sourceMappingURL=package-paths.js.map