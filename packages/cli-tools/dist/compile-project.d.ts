import type { Diagnostic } from "@blockml/bom";
import { type CliOutputLine } from "./cli-style.js";
import { type OutputFileEntry } from "./write-output.js";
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
/**
 * Compile one project with a render target and return a CompileReport.
 * Usage and configuration errors become BML_CLI_* diagnostics (origin cli); nothing throws for them.
 */
export declare function compileProject(options: CompileProjectOptions): Promise<CompileReport>;
/**
 * Compile every local package with package.json blockml.library (fatblock per package).
 * Each package gets its own CompileReport; top-level diagnostics carry only CLI errors.
 */
export declare function compileProjectPackages(options: CompileProjectOptions): Promise<PerPackageCompileReport>;
export declare function compileReportExitCode(report: CompileReport): 0 | 1 | 2;
export declare function perPackageCompileReportExitCode(report: PerPackageCompileReport): 0 | 1 | 2;
/** Add host diagnostics to a report; relative paths resolve against report.rootDir. */
export declare function appendReportDiagnostics(report: CompileReport, diagnostics: Diagnostic[]): CompileReport;
/** The text blockml compile prints for a report (without --json). */
export declare function formatCompileReport(report: CompileReport): CliOutputLine[];
/** The text blockml compile --per-package prints for a report (without --json). */
export declare function formatPerPackageCompileReport(report: PerPackageCompileReport): CliOutputLine[];
//# sourceMappingURL=compile-project.d.ts.map