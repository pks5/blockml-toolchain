import type { Diagnostic, DiagnosticOrigin } from "@blockml/bom";
import { type CliOutputLine } from "./cli-style.js";
/** Usage and configuration errors raised by the CLI layer; they map to exit code 2. */
export type CliDiagnosticCode = "BML_CLI_USAGE" | "BML_CLI_MISSING_TARGET" | "BML_CLI_UNKNOWN_TARGET" | "BML_CLI_TARGET_BOOTSTRAP" | "BML_CLI_MISSING_HOST_FILE" | "BML_CLI_MISSING_SRC" | "BML_CLI_FILE_NOT_FOUND" | "BML_CLI_NO_PACKAGES" | "BML_CLI_INTERNAL_ERROR";
/** CLI codes after which blockml prints its short USAGE text. */
export declare const USAGE_CLI_CODES: ReadonlySet<string>;
interface PrintableDiagnostic {
    severity: string;
    code: string;
    message: string;
    source?: {
        file: string;
        line: number;
    };
}
export declare function formatDiagnostic(d: PrintableDiagnostic): string;
export declare function cliDiagnostic(code: CliDiagnosticCode, message: string, file: string): Diagnostic;
export declare function hasCliError(diagnostics: Diagnostic[]): boolean;
export declare function hasErrors(diagnostics: Diagnostic[]): boolean;
/**
 * Resolve relative source.file against rootDir and set a default origin.
 * Pseudo-files such as `<memory>` stay as they are.
 */
export declare function normalizeDiagnostics(diagnostics: Diagnostic[], rootDir: string, origin?: DiagnosticOrigin): Diagnostic[];
export declare function pushDiagnosticLines(lines: CliOutputLine[], diagnostics: Diagnostic[]): void;
export declare function errorCount(diagnostics: Diagnostic[]): number;
export declare function countBySeverity(diagnostics: Diagnostic[], severity: Diagnostic["severity"]): number;
/** Unique files with error diagnostics (parse + semantic). Unlocated errors count as one block. */
export declare function countBlocksWithErrors(diagnostics: Diagnostic[]): number;
export {};
//# sourceMappingURL=reports.d.ts.map