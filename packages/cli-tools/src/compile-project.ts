import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { Diagnostic } from "@blockml/bom";
import type { BootstrapResult } from "@blockml/framework";
import {
  compileToOutput,
  getTarget,
  registeredTargetNames,
  type CompileScopeKind,
  type RenderOutput,
  type RenderTarget,
} from "@blockml/compiler";
import {
  bootstrapTargets,
  getMergedTargetOptions,
  getTargetCliHints,
} from "./bootstrap-targets.js";
import {
  bootstrapProjectTypeRegistry,
  projectIdentityLibraryPath,
  projectLibrarySeeds,
  shouldSeedWorkspaceCore,
  workspaceCoreLibraryPath,
} from "./bootstrap-type-registry.js";
import { pushLines, type CliOutputLine } from "./cli-style.js";
import { loadConfig, type BomConfig } from "./load-config.js";
import { projectLibraryPackageDirs, projectLibraryPackageRoots } from "./project-sources.js";
import {
  cliDiagnostic,
  errorCount,
  hasCliError,
  hasErrors,
  normalizeDiagnostics,
  pushDiagnosticLines,
} from "./reports.js";
import { plannedOutputFiles, writeOutputFiles, type OutputFileEntry } from "./write-output.js";

export interface CompileProjectOptions {
  /** Project root; relative paths below resolve against it. */
  rootDir: string;
  /** Registered render target name. */
  target: string;
  /** Host document for document-only targets. */
  file?: string;
  outDir?: string;
  src?: string;
  libraries?: string[];
  /** Merged over package.json target options and CLI defaults; host keys win. */
  targetOptions?: Record<string, unknown>;
  /** Write files to disk. Default false: nothing is written and files[] carry content. */
  write?: boolean;
}

export interface CompileReport {
  success: boolean;
  target: string;
  rootDir: string;
  outDir?: string;
  written: boolean;
  diagnostics: Diagnostic[];
  files: OutputFileEntry[];
}

export interface PackageCompileReport {
  /** Package directory relative to the invocation rootDir ("." for the root package). */
  package: string;
  packageDir: string;
  report: CompileReport;
}

export interface PerPackageCompileReport {
  success: boolean;
  target: string;
  diagnostics: Diagnostic[];
  packages: PackageCompileReport[];
}

function workspaceRoot(from: string): string {
  let dir = resolve(from);
  for (;;) {
    if (existsSync(join(dir, "node_modules/@blockml/core"))) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      return from;
    }
    dir = parent;
  }
}

function isDocumentOnlyTarget(target: RenderTarget): boolean {
  return (
    target.accepts.includes("document") &&
    !target.accepts.some((kind: CompileScopeKind) =>
      kind === "library" || kind === "corpus" || kind === "auto",
    )
  );
}

function formatDiscoveredTargets(): string {
  const names = registeredTargetNames().slice().sort();
  if (names.length === 0) {
    return "No render targets are installed.";
  }
  return `Discovered targets: ${names.join(", ")}`;
}

function failedReport(target: string, rootDir: string, diagnostic: Diagnostic): CompileReport {
  return {
    success: false,
    target,
    rootDir,
    written: false,
    diagnostics: [diagnostic],
    files: [],
  };
}

async function resolveRegisteredTarget(
  target: string,
  rootDir: string,
): Promise<{ registered: RenderTarget } | { error: Diagnostic }> {
  try {
    await bootstrapTargets(rootDir);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { error: cliDiagnostic("BML_CLI_TARGET_BOOTSTRAP", message, rootDir) };
  }
  if (!target) {
    return {
      error: cliDiagnostic(
        "BML_CLI_MISSING_TARGET",
        `Compile requires a target name. ${formatDiscoveredTargets()}`,
        rootDir,
      ),
    };
  }
  const registered = getTarget(target);
  if (!registered) {
    return {
      error: cliDiagnostic(
        "BML_CLI_UNKNOWN_TARGET",
        `Unknown target: ${target}. ${formatDiscoveredTargets()}`,
        rootDir,
      ),
    };
  }
  return { registered };
}

function finishReport(
  options: CompileProjectOptions,
  rootDir: string,
  outDir: string,
  output: RenderOutput | null | undefined,
  diagnostics: Diagnostic[],
  failed: boolean,
  cleanOutDir: boolean,
): CompileReport {
  const write = options.write === true;
  let files: OutputFileEntry[];
  let written = false;
  if (output && !failed && write) {
    files = writeOutputFiles(output, outDir, rootDir, { cleanOutDir }).files;
    written = true;
  } else {
    const planned = output ? plannedOutputFiles(output, outDir, rootDir) : [];
    files = write ? planned.map(({ content: _content, ...entry }) => entry) : planned;
  }
  return {
    success: !failed,
    target: options.target,
    rootDir,
    outDir: resolve(rootDir, outDir),
    written,
    diagnostics: normalizeDiagnostics(diagnostics, rootDir),
    files,
  };
}

function bootstrapDocumentTypeRegistry(
  documentBootstrap: "project" | "workspace-core" | undefined,
  src: string | undefined,
  libraries: string[] | undefined,
  config: BomConfig,
  rootDir: string,
  wsRoot: string,
): BootstrapResult {
  const extras =
    documentBootstrap === "workspace-core"
      ? [...(libraries ?? config.libraries ?? [])]
      : libraries;
  if (documentBootstrap === "workspace-core" && extras) {
    const coreLibrary = workspaceCoreLibraryPath(wsRoot);
    if (coreLibrary && shouldSeedWorkspaceCore(projectIdentityLibraryPath(rootDir), coreLibrary)) {
      extras.push(coreLibrary);
    }
  }
  return bootstrapProjectTypeRegistry({
    config,
    rootDir,
    ...(src !== undefined ? { srcDirOverride: src } : {}),
    ...(extras !== undefined ? { librariesOverride: extras } : {}),
  });
}

function compileDocument(options: CompileProjectOptions, rootDir: string): CompileReport {
  const target = options.target;
  const hints = getTargetCliHints(target);
  let file = options.file;
  let src = options.src;
  if (!file && hints?.defaultHostFromPackageLibrary) {
    file = projectIdentityLibraryPath(rootDir);
  }
  if (!src && file && hints?.defaultSrcFromHostDir) {
    const rel = relative(rootDir, dirname(resolve(rootDir, file)));
    src = rel === "" ? "." : rel;
  }

  if (hints?.requiresHostFile && !file) {
    return failedReport(
      target,
      rootDir,
      cliDiagnostic(
        "BML_CLI_MISSING_HOST_FILE",
        hints.defaultHostFromPackageLibrary
          ? `${target} requires a host <file> argument or package.json blockml.library.`
          : `${target} requires a host <file> argument.`,
        rootDir,
      ),
    );
  }
  if (hints?.requiresSrcDir && !src) {
    return failedReport(
      target,
      rootDir,
      cliDiagnostic(
        "BML_CLI_MISSING_SRC",
        `${target} requires --src <dir> for the embed candidate pool.`,
        rootDir,
      ),
    );
  }

  const hostPath = resolve(rootDir, file ?? "");
  if (!file || !existsSync(hostPath)) {
    return failedReport(
      target,
      rootDir,
      cliDiagnostic("BML_CLI_FILE_NOT_FOUND", `File not found: ${file ?? ""}`, hostPath),
    );
  }

  const config = loadConfig(rootDir);
  const wsRoot = workspaceRoot(rootDir);
  const absSrc = src ? resolve(rootDir, src) : undefined;
  const bootstrap = bootstrapDocumentTypeRegistry(
    hints?.documentBootstrap,
    src,
    options.libraries,
    config,
    rootDir,
    wsRoot,
  );

  const outDir =
    options.outDir ?? hints?.outputDir ?? (relative(rootDir, dirname(hostPath)) || ".");
  const targetOptions: Record<string, unknown> = { ...(getMergedTargetOptions(target) ?? {}) };
  if (absSrc) {
    targetOptions.srcDir = absSrc;
    targetOptions.rootDir = wsRoot;
  }
  Object.assign(targetOptions, options.targetOptions);

  const result = compileToOutput(
    {
      scope: {
        kind: "document",
        document: { source: readFileSync(hostPath, "utf8"), filePath: hostPath },
      },
      targetOptions,
    },
    target,
    {
      typeRegistry: bootstrap.registry,
      rootDir,
      outputBasePath: resolve(rootDir, outDir),
    },
  );

  const diagnostics = [
    ...normalizeDiagnostics(bootstrap.diagnostics, rootDir, "bootstrap"),
    ...result.diagnostics,
  ];
  const output = result.output;
  const failed = !result.success || hasErrors(diagnostics) || !output?.files.length;
  return finishReport(options, rootDir, outDir, output, diagnostics, failed, false);
}

function compileCorpus(options: CompileProjectOptions, rootDir: string): CompileReport {
  const target = options.target;
  const config = loadConfig(rootDir);
  const srcDir = options.src ?? config.srcDir ?? "blocks";
  const libraries = projectLibrarySeeds({
    config,
    rootDir,
    ...(options.libraries !== undefined ? { librariesOverride: options.libraries } : {}),
  });
  const projectLibraryScan =
    getTargetCliHints(target)?.projectLibraryScan === true &&
    options.src === undefined &&
    options.libraries === undefined &&
    !(config.libraries && config.libraries.length > 0);
  const projectRoots = projectLibraryScan ? projectLibraryPackageRoots(rootDir) : undefined;

  const bootstrap = bootstrapProjectTypeRegistry({
    config,
    rootDir,
    ...(options.src !== undefined ? { srcDirOverride: options.src } : {}),
    ...(options.libraries !== undefined ? { librariesOverride: options.libraries } : {}),
    ...(projectRoots && projectRoots.length > 0 ? { corpusPaths: projectRoots } : {}),
  });

  const outDir = options.outDir ?? getTargetCliHints(target)?.outputDir ?? ".";

  const scope: { kind: "auto"; libraries?: string[]; roots?: string[] } = { kind: "auto" };
  const configHints: { libraries?: string[]; roots?: string[]; rootDir: string } = { rootDir };
  if (projectRoots && projectRoots.length > 0) {
    scope.roots = projectRoots;
    configHints.roots = projectRoots;
  } else if (libraries.length > 0) {
    scope.libraries = libraries;
    configHints.libraries = libraries;
  } else {
    scope.roots = [srcDir];
    configHints.roots = [srcDir];
  }

  const merged = getMergedTargetOptions(target);
  const targetOptions = options.targetOptions
    ? { ...(merged ?? {}), ...options.targetOptions }
    : merged;

  const result = compileToOutput(
    { scope, targetOptions },
    target,
    {
      typeRegistry: bootstrap.registry,
      outputBasePath: resolve(rootDir, outDir),
      rootDir,
    },
    configHints,
  );

  const diagnostics = [
    ...normalizeDiagnostics(bootstrap.diagnostics, rootDir, "bootstrap"),
    ...result.diagnostics,
  ];
  const output = result.output;
  const noOutput = !output || (output.files.length === 0 && !output.rootFiles?.length);
  const failed = !result.success || hasErrors(diagnostics) || noOutput;
  return finishReport(options, rootDir, outDir, output, diagnostics, failed, true);
}

/**
 * Compile one project with a render target and return a CompileReport.
 * Usage and configuration errors become BML_CLI_* diagnostics (origin cli); nothing throws for them.
 */
export async function compileProject(options: CompileProjectOptions): Promise<CompileReport> {
  const rootDir = resolve(options.rootDir);
  const resolved = await resolveRegisteredTarget(options.target, rootDir);
  if ("error" in resolved) {
    return failedReport(options.target, rootDir, resolved.error);
  }
  return isDocumentOnlyTarget(resolved.registered)
    ? compileDocument(options, rootDir)
    : compileCorpus(options, rootDir);
}

function perPackageFailure(
  options: CompileProjectOptions,
  diagnostic: Diagnostic,
): PerPackageCompileReport {
  return { success: false, target: options.target, diagnostics: [diagnostic], packages: [] };
}

/**
 * Compile every local package with package.json blockml.library (fatblock per package).
 * Each package gets its own CompileReport; top-level diagnostics carry only CLI errors.
 */
export async function compileProjectPackages(
  options: CompileProjectOptions,
): Promise<PerPackageCompileReport> {
  const rootDir = resolve(options.rootDir);
  const resolved = await resolveRegisteredTarget(options.target, rootDir);
  if ("error" in resolved) {
    return perPackageFailure(options, resolved.error);
  }
  const hints = getTargetCliHints(options.target);
  if (!isDocumentOnlyTarget(resolved.registered) || !hints?.defaultHostFromPackageLibrary) {
    return perPackageFailure(
      options,
      cliDiagnostic("BML_CLI_USAGE", "--per-package is only valid for fatblock.", rootDir),
    );
  }
  if (options.file) {
    return perPackageFailure(
      options,
      cliDiagnostic(
        "BML_CLI_USAGE",
        "--per-package cannot be combined with a host <file> argument.",
        rootDir,
      ),
    );
  }
  if (options.src) {
    return perPackageFailure(
      options,
      cliDiagnostic("BML_CLI_USAGE", "--per-package cannot be combined with --src.", rootDir),
    );
  }

  const packageDirs = projectLibraryPackageDirs(rootDir);
  if (packageDirs.length === 0) {
    return perPackageFailure(
      options,
      cliDiagnostic(
        "BML_CLI_NO_PACKAGES",
        "No packages with package.json blockml.library found.",
        rootDir,
      ),
    );
  }

  const outDir = resolve(rootDir, options.outDir ?? ".");
  const packages: PackageCompileReport[] = [];
  for (const pkgDir of packageDirs) {
    const pkgOptions: CompileProjectOptions = { ...options, rootDir: pkgDir, outDir };
    delete pkgOptions.file;
    delete pkgOptions.src;
    packages.push({
      package: relative(rootDir, pkgDir) || ".",
      packageDir: pkgDir,
      report: compileDocument(pkgOptions, pkgDir),
    });
  }
  const report: PerPackageCompileReport = {
    success: false,
    target: options.target,
    diagnostics: [],
    packages,
  };
  report.success = perPackageCompileReportExitCode(report) === 0;
  return report;
}

export function compileReportExitCode(report: CompileReport): 0 | 1 | 2 {
  if (hasCliError(report.diagnostics)) {
    return 2;
  }
  return report.success ? 0 : 1;
}

export function perPackageCompileReportExitCode(report: PerPackageCompileReport): 0 | 1 | 2 {
  if (hasCliError(report.diagnostics)) {
    return 2;
  }
  let worst: 0 | 1 | 2 = 0;
  for (const pkg of report.packages) {
    const code = compileReportExitCode(pkg.report);
    if (code > worst) {
      worst = code;
    }
  }
  if (worst === 0 && !report.packages.some((p) => p.report.files.length > 0)) {
    return 1;
  }
  return worst;
}

/** Add host diagnostics to a report; relative paths resolve against report.rootDir. */
export function appendReportDiagnostics(
  report: CompileReport,
  diagnostics: Diagnostic[],
): CompileReport {
  const merged = [...report.diagnostics, ...normalizeDiagnostics(diagnostics, report.rootDir)];
  return { ...report, diagnostics: merged, success: report.success && !hasErrors(diagnostics) };
}

function pushCompileFailure(lines: CliOutputLine[], report: CompileReport): void {
  const errors = errorCount(report.diagnostics);
  if (report.files.length === 0 && errors === 0) {
    pushLines(lines, "Compilation failed: no output files produced.", "error");
    return;
  }
  pushLines(lines, `Compilation failed with ${errors} error(s).`, "error");
}

function describeFiles(report: CompileReport): string {
  const verb = report.written ? "Wrote" : "Planned";
  const [only] = report.files;
  if (report.files.length === 1 && only) {
    return `${verb} ${only.absolutePath}`;
  }
  const outputFiles = report.files.filter((f) => !f.rootFile);
  const rootFiles = report.files.filter((f) => f.rootFile).map((f) => f.path);
  const outDir = report.outDir ? relative(report.rootDir, report.outDir) || "." : ".";
  const rootNote = rootFiles.length > 0 ? ` and ${rootFiles.join(", ")}` : "";
  return `${verb} ${outputFiles.length} file(s) to ${outDir}/${rootNote}`;
}

function formatCompileReportLines(
  report: CompileReport,
  successLine: boolean,
): CliOutputLine[] {
  const lines: CliOutputLine[] = [];
  pushDiagnosticLines(lines, report.diagnostics);
  if (hasCliError(report.diagnostics)) {
    return lines;
  }
  if (!report.success) {
    pushCompileFailure(lines, report);
  } else if (successLine) {
    pushLines(lines, `Compilation succeeded. ${describeFiles(report)}`, "success");
  }
  return lines;
}

/** The text blockml compile prints for a report (without --json). */
export function formatCompileReport(report: CompileReport): CliOutputLine[] {
  return formatCompileReportLines(report, true);
}

/** The text blockml compile --per-package prints for a report (without --json). */
export function formatPerPackageCompileReport(report: PerPackageCompileReport): CliOutputLine[] {
  const lines: CliOutputLine[] = [];
  pushDiagnosticLines(lines, report.diagnostics);
  if (hasCliError(report.diagnostics)) {
    return lines;
  }
  for (const pkg of report.packages) {
    const pkgLines = formatCompileReportLines(pkg.report, false);
    if (pkgLines.length > 0) {
      pushLines(lines, `${report.target} ${pkg.package}:`, "info");
      lines.push(...pkgLines);
    }
  }
  const produced = report.packages.filter((p) => p.report.success);
  const wrote = produced
    .filter((p) => p.report.written)
    .flatMap((p) => p.report.files.map((f) => f.absolutePath));
  const code = perPackageCompileReportExitCode(report);
  if (code === 0) {
    const verb = produced.every((p) => p.report.written) ? "Wrote" : "Planned";
    const paths = produced.flatMap((p) => p.report.files.map((f) => f.absolutePath));
    const summary =
      paths.length === 1
        ? `${verb} ${paths[0]}`
        : `${verb} ${paths.length} file(s):\n${paths.map((p) => `  ${p}`).join("\n")}`;
    pushLines(lines, `Compilation succeeded. ${summary}`, "success");
  } else if (wrote.length === 0 && report.packages.every((p) => p.report.success)) {
    pushLines(lines, "Compilation failed: no output files produced.", "error");
  } else if (wrote.length > 0) {
    pushLines(lines, `Wrote ${wrote.length} file(s) before failure.`, "info");
  }
  return lines;
}
