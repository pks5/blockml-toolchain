import { isAbsolute, resolve } from "node:path";
import { diagnosticKind, pushLines } from "./cli-style.js";
/** CLI codes after which blockml prints its short USAGE text. */
export const USAGE_CLI_CODES = new Set([
    "BML_CLI_USAGE",
    "BML_CLI_MISSING_HOST_FILE",
    "BML_CLI_MISSING_SRC",
]);
export function formatDiagnostic(d) {
    const loc = d.source ? `${d.source.file}:${d.source.line}` : "";
    return `${d.severity} ${d.code} ${loc} — ${d.message}`;
}
export function cliDiagnostic(code, message, file) {
    return {
        severity: "error",
        code,
        message,
        source: { file, line: 1, column: 1 },
        origin: "cli",
    };
}
function isCliDiagnostic(d) {
    return d.code.startsWith("BML_CLI_");
}
export function hasCliError(diagnostics) {
    return diagnostics.some((d) => d.severity === "error" && isCliDiagnostic(d));
}
export function hasErrors(diagnostics) {
    return diagnostics.some((d) => d.severity === "error");
}
/**
 * Resolve relative source.file against rootDir and set a default origin.
 * Pseudo-files such as `<memory>` stay as they are.
 */
export function normalizeDiagnostics(diagnostics, rootDir, origin) {
    return diagnostics.map((d) => {
        const next = { ...d };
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
export function pushDiagnosticLines(lines, diagnostics) {
    for (const d of diagnostics) {
        const text = isCliDiagnostic(d) ? d.message : formatDiagnostic(d);
        pushLines(lines, text, diagnosticKind(d.severity));
    }
}
export function errorCount(diagnostics) {
    return diagnostics.filter((d) => d.severity === "error").length;
}
export function countBySeverity(diagnostics, severity) {
    return diagnostics.filter((d) => d.severity === severity).length;
}
/** Unique files with error diagnostics (parse + semantic). Unlocated errors count as one block. */
export function countBlocksWithErrors(diagnostics) {
    const files = new Set();
    let unlocated = 0;
    for (const d of diagnostics) {
        if (d.severity !== "error") {
            continue;
        }
        const file = d.source?.file;
        if (file) {
            files.add(file);
        }
        else {
            unlocated += 1;
        }
    }
    if (files.size > 0) {
        return files.size;
    }
    return unlocated > 0 ? 1 : 0;
}
//# sourceMappingURL=reports.js.map