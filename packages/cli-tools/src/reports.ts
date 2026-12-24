import { isAbsolute, resolve } from "node:path";
import type { Diagnostic, DiagnosticOrigin } from "@blockml/bom";
import { diagnosticKind, pushLines, type CliOutputLine } from "./cli-style.js";

/** Usage and configuration errors raised by the CLI layer; they map to exit code 2. */
export type CliDiagnosticCode =
  | "BML_CLI_USAGE"
  | "BML_CLI_MISSING_TARGET"
  | "BML_CLI_UNKNOWN_TARGET"
  | "BML_CLI_TARGET_BOOTSTRAP"
  | "BML_CLI_MISSING_HOST_FILE"
  | "BML_CLI_MISSING_SRC"
  | "BML_CLI_FILE_NOT_FOUND"
  | "BML_CLI_NO_PACKAGES"
  | "BML_CLI_INTERNAL_ERROR";

/** CLI codes after which blockml prints its short USAGE text. */
export const USAGE_CLI_CODES: ReadonlySet<string> = new Set<CliDiagnosticCode>([
  "BML_CLI_USAGE",
  "BML_CLI_MISSING_HOST_FILE",
  "BML_CLI_MISSING_SRC",
]);

interface PrintableDiagnostic {
  severity: string;
  code: string;
  message: string;
  source?: { file: string; line: number };
}

export function formatDiagnostic(d: PrintableDiagnostic): string {
  const loc = d.source ? `${d.source.file}:${d.source.line}` : "";
  return `${d.severity} ${d.code} ${loc} — ${d.message}`;
}

export function cliDiagnostic(code: CliDiagnosticCode, message: string, file: string): Diagnostic {
  return {
    severity: "error",
    code,
    message,
    source: { file, line: 1, column: 1 },
    origin: "cli",
  };
}

function isCliDiagnostic(d: Diagnostic): boolean {
  return d.code.startsWith("BML_CLI_");
}

export function hasCliError(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === "error" && isCliDiagnostic(d));
}

export function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === "error");
}

/**
 * Resolve relative source.file against rootDir and set a default origin.
 * Pseudo-files such as `<memory>` stay as they are.
 */
export function normalizeDiagnostics(
  diagnostics: Diagnostic[],
  rootDir: string,
  origin?: DiagnosticOrigin,
): Diagnostic[] {
  return diagnostics.map((d) => {
    const next: Diagnostic = { ...d };
    const file = d.source?.file;
    if (file && !isAbsolute(file) && !file.startsWith("<")) {
      next.source = { ...d.source, file: resolve(rootDir, file) };
    }
    if (origin && !d.origin) {
      next.origin = origin;
    }
    return next;
  });
}

export function pushDiagnosticLines(lines: CliOutputLine[], diagnostics: Diagnostic[]): void {
  for (const d of diagnostics) {
    const text = isCliDiagnostic(d) ? d.message : formatDiagnostic(d);
    pushLines(lines, text, diagnosticKind(d.severity));
  }
}

export function errorCount(diagnostics: Diagnostic[]): number {
  return diagnostics.filter((d) => d.severity === "error").length;
}

export function countBySeverity(
  diagnostics: Diagnostic[],
  severity: Diagnostic["severity"],
): number {
  return diagnostics.filter((d) => d.severity === severity).length;
}

/** Unique files with error diagnostics (parse + semantic). Unlocated errors count as one block. */
export function countBlocksWithErrors(diagnostics: Diagnostic[]): number {
  const files = new Set<string>();
  let unlocated = 0;
  for (const d of diagnostics) {
    if (d.severity !== "error") {
      continue;
    }
    const file = d.source?.file;
    if (file) {
      files.add(file);
    } else {
      unlocated += 1;
    }
  }
  if (files.size > 0) {
    return files.size;
  }
  return unlocated > 0 ? 1 : 0;
}
