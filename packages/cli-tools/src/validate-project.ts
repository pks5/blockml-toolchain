import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Diagnostic } from "@blockml/bom";
import { compileBmlToBom, validateRegistryDocuments } from "@blockml/compiler";
import {
  bootstrapFullProjectRegistry,
  rootFqnByFilePath,
  type BootstrapResult,
} from "@blockml/framework";
import { pushLines, type CliOutputLine } from "./cli-style.js";
import { loadConfig } from "./load-config.js";
import { projectSourceRoots, registryFilesUnderRoots } from "./project-sources.js";
import {
  cliDiagnostic,
  countBlocksWithErrors,
  countBySeverity,
  hasCliError,
  hasErrors,
  normalizeDiagnostics,
  pushDiagnosticLines,
} from "./reports.js";

export interface ValidateProjectOptions {
  rootDir: string;
  /** Validate only this file. */
  file?: string;
  /** Validate every registry document, npm libraries included. */
  all?: boolean;
  src?: string;
  libraries?: string[];
}

export interface ValidateReport {
  success: boolean;
  blocksTested: number;
  blocksWithErrors: number;
  diagnostics: Diagnostic[];
}

/** Registry inputs behind a validate run; blockml validate --verbose prints them. */
export interface ValidateTrace {
  srcDir: string;
  bootstrap: BootstrapResult;
  validateFiles: string[];
}

function buildReport(
  rootDir: string,
  blocksTested: number,
  bootstrapDiagnostics: Diagnostic[],
  validateDiagnostics: Diagnostic[],
): ValidateReport {
  const diagnostics = [
    ...normalizeDiagnostics(bootstrapDiagnostics, rootDir, "bootstrap"),
    ...normalizeDiagnostics(validateDiagnostics, rootDir, "validate"),
  ];
  return {
    success: !hasErrors(diagnostics),
    blocksTested,
    blocksWithErrors: countBlocksWithErrors(diagnostics),
    diagnostics,
  };
}

function usageReport(diagnostic: Diagnostic): ValidateReport {
  return { success: false, blocksTested: 0, blocksWithErrors: 0, diagnostics: [diagnostic] };
}

export function runValidateProject(options: ValidateProjectOptions): {
  report: ValidateReport;
  trace?: ValidateTrace;
} {
  const rootDir = resolve(options.rootDir);
  if (options.file && options.all) {
    return {
      report: usageReport(
        cliDiagnostic("BML_CLI_USAGE", "Specify either <file> or --all, not both.", rootDir),
      ),
    };
  }

  const config = loadConfig(rootDir);
  const srcDir = options.src ?? config.srcDir ?? "blocks";
  const bootstrap = bootstrapFullProjectRegistry({
    rootDir,
    srcDir,
    libraries: options.libraries ?? config.libraries ?? [],
  });

  let validateFiles: string[];
  if (options.file) {
    validateFiles = [resolve(rootDir, options.file)];
  } else if (options.all) {
    validateFiles = [...rootFqnByFilePath(bootstrap.registry).keys()].sort();
  } else {
    validateFiles = registryFilesUnderRoots(
      bootstrap.registry,
      projectSourceRoots(rootDir, srcDir),
    );
  }
  const trace: ValidateTrace = { srcDir: resolve(rootDir, srcDir), bootstrap, validateFiles };

  if (options.file) {
    const filePath = resolve(rootDir, options.file);
    if (!existsSync(filePath)) {
      return {
        report: usageReport(
          cliDiagnostic("BML_CLI_FILE_NOT_FOUND", `File not found: ${options.file}`, filePath),
        ),
        trace,
      };
    }
    const result = compileBmlToBom(
      { source: readFileSync(filePath, "utf8"), filePath },
      { typeRegistry: bootstrap.registry, rootDir },
    );
    return { report: buildReport(rootDir, 1, bootstrap.diagnostics, result.diagnostics), trace };
  }

  const validated = options.all
    ? validateRegistryDocuments(bootstrap.registry)
    : validateRegistryDocuments(bootstrap.registry, validateFiles);
  return {
    report: buildReport(
      rootDir,
      validated.blocksTested,
      bootstrap.diagnostics,
      validated.diagnostics,
    ),
    trace,
  };
}

/**
 * Validate a project like blockml validate and return a ValidateReport.
 * Usage errors become BML_CLI_* diagnostics (origin cli) with blocksTested 0.
 */
export function validateProject(options: ValidateProjectOptions): ValidateReport {
  return runValidateProject(options).report;
}

export function validateReportExitCode(report: ValidateReport): 0 | 1 | 2 {
  if (hasCliError(report.diagnostics)) {
    return 2;
  }
  return report.success ? 0 : 1;
}

/** The text blockml validate prints for a report (without --json and --verbose). */
export function formatValidateReport(report: ValidateReport): CliOutputLine[] {
  const lines: CliOutputLine[] = [];
  pushDiagnosticLines(lines, report.diagnostics);
  if (hasCliError(report.diagnostics)) {
    return lines;
  }
  const { blocksTested, blocksWithErrors, diagnostics } = report;
  const word = blocksTested === 1 ? "block" : "blocks";
  const status = report.success ? "succeeded" : "failed";
  const warnings = countBySeverity(diagnostics, "warning");
  const recommendations = countBySeverity(diagnostics, "recommendation");
  const warningWord = warnings === 1 ? "warning" : "warnings";
  const recWord = recommendations === 1 ? "recommendation" : "recommendations";
  pushLines(
    lines,
    `Validation ${status}. Tested ${blocksTested} ${word}, ${blocksWithErrors} with errors, ${warnings} ${warningWord}, ${recommendations} ${recWord}.`,
    report.success ? "success" : "error",
  );
  return lines;
}
