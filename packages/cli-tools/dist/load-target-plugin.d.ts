export interface TargetCliHints {
    outputDir?: string;
    requiresHostFile?: boolean;
    requiresSrcDir?: boolean;
    documentBootstrap?: "project" | "workspace-core";
    /** When file is omitted, use package.json blockml.library as the host. */
    defaultHostFromPackageLibrary?: boolean;
    /** When --src is omitted, use the host file's directory as the candidate pool. */
    defaultSrcFromHostDir?: boolean;
    /** Without --src/--libraries, scan project packages that declare blockml.library. */
    projectLibraryScan?: boolean;
}
export declare function targetOptionsToCliHints(options: Record<string, unknown>): TargetCliHints;
//# sourceMappingURL=load-target-plugin.d.ts.map