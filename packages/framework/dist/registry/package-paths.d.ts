export declare const CONFIG_FILE = "blockml.config.json";
export declare const DEFAULT_SRC_DIR = "blocks";
export declare function readJson(path: string): unknown | undefined;
/** True when a disk path is inside a node_modules tree (npm / dependency copy). */
export declare function isNodeModulesPath(filePath: string | undefined): boolean;
export declare function canonicalPath(path: string): string;
export interface PackageBlockml {
    library?: string;
    srcDir?: string;
    extraLibraries?: string[];
    targets?: Record<string, unknown>;
}
/** package.json blockml object, when it is an object. */
export declare function readPackageBlockml(packageDir: string): PackageBlockml | undefined;
/** True when package.json has a blockml key. That key marks a BlockML package. */
export declare function packageDeclaresBlockml(packageDir: string): boolean;
/** Relative source folder: package.json blockml.srcDir, else "blocks". */
export declare function packageSrcDirName(packageDir: string): string;
/** Absolute source root for a package. */
export declare function packageSrcDir(packageDir: string): string;
/** Extra Library.bml paths from package.json blockml.extraLibraries. */
export declare function packageExtraLibraries(packageDir: string): string[];
/** Partial per-target options from package.json blockml.targets. */
export declare function packageTargetOverrides(packageDir: string): Record<string, Record<string, unknown>>;
export declare function packageDeclaresLibrary(packageDir: string): boolean;
/** Blocks/srcDir root when the package is a BlockML module; otherwise undefined. */
export declare function blockmlPackageBlocksRoot(packageDir: string): string | undefined;
//# sourceMappingURL=package-paths.d.ts.map