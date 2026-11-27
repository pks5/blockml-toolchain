export function targetOptionsToCliHints(options) {
    const hints = {};
    if (typeof options.outputDir === "string" && options.outputDir.trim().length > 0) {
        hints.outputDir = options.outputDir;
    }
    if (options.requiresHostFile === true) {
        hints.requiresHostFile = true;
    }
    if (options.requiresSrcDir === true) {
        hints.requiresSrcDir = true;
    }
    if (options.documentBootstrap === "project" || options.documentBootstrap === "workspace-core") {
        hints.documentBootstrap = options.documentBootstrap;
    }
    if (options.defaultHostFromPackageLibrary === true) {
        hints.defaultHostFromPackageLibrary = true;
    }
    if (options.defaultSrcFromHostDir === true) {
        hints.defaultSrcFromHostDir = true;
    }
    if (options.projectLibraryScan === true) {
        hints.projectLibraryScan = true;
    }
    return hints;
}
//# sourceMappingURL=load-target-plugin.js.map