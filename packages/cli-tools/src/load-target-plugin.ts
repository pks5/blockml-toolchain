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

export function targetOptionsToCliHints(options: Record<string, unknown>): TargetCliHints {
  const hints: TargetCliHints = {};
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
