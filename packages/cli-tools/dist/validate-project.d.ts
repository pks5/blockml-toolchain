import type { Diagnostic } from "@blockml/bom";
import { type BootstrapResult } from "@blockml/framework";
import { type CliOutputLine } from "./cli-style.js";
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
export declare function runValidateProject(options: ValidateProjectOptions): {
    report: ValidateReport;
    trace?: ValidateTrace;
};
/**
 * Validate a project like blockml validate and return a ValidateReport.
 * Usage errors become BML_CLI_* diagnostics (origin cli) with blocksTested 0.
 */
export declare function validateProject(options: ValidateProjectOptions): ValidateReport;
export declare function validateReportExitCode(report: ValidateReport): 0 | 1 | 2;
/** The text blockml validate prints for a report (without --json and --verbose). */
export declare function formatValidateReport(report: ValidateReport): CliOutputLine[];
//# sourceMappingURL=validate-project.d.ts.map