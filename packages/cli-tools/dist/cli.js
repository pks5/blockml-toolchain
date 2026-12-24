#!/usr/bin/env node
import { rootFqnByFilePath } from "@blockml/framework";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatCliOutput, pushLines, writeCliOutput } from "./cli-style.js";
import { compileProject, compileProjectPackages, compileReportExitCode, formatCompileReport, formatPerPackageCompileReport, perPackageCompileReportExitCode, } from "./compile-project.js";
import { loadConfig } from "./load-config.js";
import { cliDiagnostic, formatDiagnostic, USAGE_CLI_CODES } from "./reports.js";
import { runSearch } from "./run-search.js";
import { runScan } from "./run-scan.js";
import { runGraph } from "./run-graph.js";
import { runInspect } from "./run-inspect.js";
import { runNew } from "./run-new.js";
import { initProject } from "./run-init.js";
import { updateProject } from "./run-update.js";
import { generateAgentsMd } from "./run-agents-md.js";
import { defaultTransformAgent, runTransform } from "./run-transform.js";
import { formatValidateReport, runValidateProject, validateReportExitCode, } from "./validate-project.js";
import { AGENTS_MD_USAGE, GRAPH_USAGE, INSPECT_USAGE, SCAN_USAGE, SEARCH_USAGE, USAGE, helpFor, } from "./help.js";
export function parseArgs(argv) {
    const args = [...argv];
    const result = {};
    const first = args[0];
    if (first !== undefined && !first.startsWith("-")) {
        result.command = first;
        args.shift();
    }
    while (args.length > 0) {
        const flag = args.shift();
        if (flag === "--out") {
            const value = args.shift();
            if (value) {
                result.outDir = value;
            }
        }
        else if (flag === "--src") {
            const value = args.shift();
            if (value) {
                result.srcDir = value;
            }
        }
        else if (flag === "--libraries") {
            const value = args.shift();
            if (value) {
                result.libraries = value.split(",").map((s) => s.trim()).filter(Boolean);
            }
        }
        else if (flag === "--library") {
            const value = args.shift();
            if (value) {
                result.library = value;
            }
        }
        else if (flag === "--include") {
            const value = args.shift();
            if (value) {
                result.include = value.split(",").map((s) => s.trim()).filter(Boolean);
            }
        }
        else if (flag === "--all") {
            result.all = true;
        }
        else if (flag === "--per-package") {
            result.perPackage = true;
        }
        else if (flag === "--verbose") {
            result.verbose = true;
        }
        else if (flag === "--json") {
            result.json = true;
        }
        else if (flag === "--force") {
            result.force = true;
        }
        else if (flag === "--limit") {
            const value = args.shift();
            if (value) {
                const n = Number(value);
                if (Number.isFinite(n) && n > 0) {
                    result.limit = Math.floor(n);
                }
            }
        }
        else if (flag === "--depth") {
            const value = args.shift();
            if (value) {
                const n = Number(value);
                if (Number.isFinite(n) && n >= 0) {
                    result.depth = Math.floor(n);
                }
            }
        }
        else if (flag === "--parameters") {
            const value = args.shift();
            result.parametersJson = value ?? "";
        }
        else if (flag === "--parameter-mappings") {
            const value = args.shift();
            result.parameterMappingsJson = value ?? "";
        }
        else if (flag === "--baseType") {
            const value = args.shift();
            if (value) {
                result.newBaseType = value;
            }
        }
        else if (flag === "--is") {
            const value = args.shift();
            if (value) {
                result.newIs = value;
            }
        }
        else if (flag === "--no-install") {
            result.noInstall = true;
        }
        else if (flag === "--help" || flag === "-h") {
            result.help = true;
        }
        else if (flag === "--origin") {
            const value = args.shift();
            if (value) {
                result.origin = value;
            }
        }
        else if (flag === "--relation") {
            const value = args.shift();
            if (value) {
                result.relation = value;
            }
        }
        else if (flag && !flag.startsWith("-")) {
            if (result.command === "validate") {
                if (!result.file) {
                    result.file = flag;
                }
            }
            else if (result.command === "compile") {
                if (flag.endsWith(".bml") && !result.file) {
                    result.file = flag;
                }
                else if (!result.target) {
                    result.target = flag;
                }
            }
            else if (result.command === "search") {
                if (flag === "index" && result.query === undefined && result.index !== true) {
                    result.index = true;
                }
                else if (result.index) {
                    result.index = false;
                    result.query = result.query ? `${result.query} ${flag}` : `index ${flag}`;
                }
                else {
                    result.query = result.query ? `${result.query} ${flag}` : flag;
                }
            }
            else if (result.command === "graph") {
                if (!result.subcommand) {
                    result.subcommand = flag;
                }
                else if (result.subcommand === "path") {
                    if (!result.graphFqn) {
                        result.graphFqn = flag;
                    }
                    else if (!result.graphTo) {
                        result.graphTo = flag;
                    }
                }
                else if (result.subcommand === "query") {
                    result.query = result.query ? `${result.query} ${flag}` : flag;
                }
                else if (result.subcommand === "neighbors" ||
                    result.subcommand === "uses" ||
                    result.subcommand === "used-by" ||
                    result.subcommand === "ancestors" ||
                    result.subcommand === "descendants" ||
                    result.subcommand === "members") {
                    if (!result.graphFqn) {
                        result.graphFqn = flag;
                    }
                }
            }
            else if (result.command === "transform") {
                if (!result.subcommand) {
                    result.subcommand = flag;
                }
                else if (result.subcommand === "apply" && !result.executionFqn) {
                    result.executionFqn = flag;
                }
            }
            else if (result.command === "scan") {
                if (!result.subcommand) {
                    result.subcommand = flag;
                }
                else {
                    result.selectors = result.selectors ? [...result.selectors, flag] : [flag];
                }
            }
            else if (result.command === "inspect") {
                if (!result.inspectFqn) {
                    result.inspectFqn = flag;
                }
            }
            else if (result.command === "new") {
                if (!result.newFqn) {
                    result.newFqn = flag;
                }
            }
            else if (result.command === "init") {
                if (!result.initFqn) {
                    result.initFqn = flag;
                }
            }
            else if (result.command === "agents-md") {
                if (!result.subcommand) {
                    result.subcommand = flag;
                }
            }
            else if (!result.target) {
                result.target = flag;
            }
        }
    }
    return result;
}
export { formatDiagnostic };
function printNamedList(lines, title, items) {
    pushLines(lines, `${title}:`, "info");
    if (items.length === 0) {
        pushLines(lines, "  (none)", "info");
        return;
    }
    for (const item of items) {
        pushLines(lines, `  ${item}`, "info");
    }
}
function printValidateSources(lines, trace) {
    const { bootstrap, validateFiles } = trace;
    const bootstrapTrace = bootstrap.trace;
    const registryFiles = [...rootFqnByFilePath(bootstrap.registry).keys()].sort();
    pushLines(lines, `srcDir: ${trace.srcDir}`, "info");
    printNamedList(lines, "seeds", bootstrapTrace?.seeds ?? []);
    printNamedList(lines, "index (search only)", bootstrapTrace?.searchRoots ?? []);
    printNamedList(lines, "graph", bootstrapTrace?.librariesVisited ?? []);
    printNamedList(lines, `validate (${validateFiles.length})`, validateFiles);
    printNamedList(lines, `registry (${registryFiles.length})`, registryFiles);
    if (bootstrapTrace?.skippedCoveredRoots.length) {
        printNamedList(lines, "skipped (covered by srcDir)", bootstrapTrace.skippedCoveredRoots);
    }
}
function pushJson(lines, value) {
    pushLines(lines, JSON.stringify(value, null, 2), "info");
}
function pushUsageIfNeeded(lines, diagnostics) {
    if (diagnostics.some((d) => d.severity === "error" && USAGE_CLI_CODES.has(d.code))) {
        pushLines(lines, USAGE, "info");
    }
}
function runValidate(parsed, rootDir, lines) {
    const { report, trace } = runValidateProject({
        rootDir,
        ...(parsed.file !== undefined ? { file: parsed.file } : {}),
        ...(parsed.all ? { all: true } : {}),
        ...(parsed.srcDir !== undefined ? { src: parsed.srcDir } : {}),
        ...(parsed.libraries !== undefined ? { libraries: parsed.libraries } : {}),
    });
    if (parsed.json) {
        pushJson(lines, report);
        return validateReportExitCode(report);
    }
    if (parsed.verbose && trace) {
        printValidateSources(lines, trace);
    }
    lines.push(...formatValidateReport(report));
    pushUsageIfNeeded(lines, report.diagnostics);
    return validateReportExitCode(report);
}
function compileOptionsFromParsed(parsed, rootDir) {
    return {
        rootDir,
        target: parsed.target ?? "",
        write: true,
        ...(parsed.file !== undefined ? { file: parsed.file } : {}),
        ...(parsed.outDir !== undefined ? { outDir: parsed.outDir } : {}),
        ...(parsed.srcDir !== undefined ? { src: parsed.srcDir } : {}),
        ...(parsed.libraries !== undefined ? { libraries: parsed.libraries } : {}),
        ...(parsed.include !== undefined ? { targetOptions: { include: parsed.include } } : {}),
    };
}
async function runCompile(parsed, rootDir, lines) {
    const options = compileOptionsFromParsed(parsed, rootDir);
    if (parsed.perPackage) {
        const report = await compileProjectPackages(options);
        if (parsed.json) {
            pushJson(lines, report);
        }
        else {
            lines.push(...formatPerPackageCompileReport(report));
            pushUsageIfNeeded(lines, report.diagnostics);
        }
        return perPackageCompileReportExitCode(report);
    }
    const report = await compileProject(options);
    if (parsed.json) {
        pushJson(lines, report);
    }
    else {
        lines.push(...formatCompileReport(report));
        pushUsageIfNeeded(lines, report.diagnostics);
    }
    return compileReportExitCode(report);
}
function internalErrorReport(parsed, rootDir, message) {
    const diagnostic = cliDiagnostic("BML_CLI_INTERNAL_ERROR", message, resolve(rootDir));
    if (parsed.command === "validate") {
        return { success: false, blocksTested: 0, blocksWithErrors: 0, diagnostics: [diagnostic] };
    }
    if (parsed.command !== "compile") {
        return undefined;
    }
    const target = parsed.target ?? "";
    if (parsed.perPackage) {
        return { success: false, target, diagnostics: [diagnostic], packages: [] };
    }
    return {
        success: false,
        target,
        rootDir: resolve(rootDir),
        written: false,
        diagnostics: [diagnostic],
        files: [],
    };
}
async function executeCli(argv, cwd, options = {}) {
    const lines = [];
    let parsed;
    try {
        parsed = parseArgs(argv);
        if (parsed.help || parsed.command === "help" || parsed.subcommand === "help") {
            const command = parsed.command === "help" ? undefined : parsed.command;
            pushLines(lines, helpFor(command), "info");
            return { code: 0, lines };
        }
        if (parsed.command === "validate") {
            const code = runValidate(parsed, cwd, lines);
            return { code, lines };
        }
        if (parsed.command === "search") {
            const config = loadConfig(cwd);
            const code = await runSearch(parsed, cwd, config, lines, formatDiagnostic, SEARCH_USAGE);
            return { code, lines };
        }
        if (parsed.command === "graph") {
            const config = loadConfig(cwd);
            const code = await runGraph(parsed, cwd, config, lines, formatDiagnostic, GRAPH_USAGE);
            return { code, lines };
        }
        if (parsed.command === "scan") {
            const config = loadConfig(cwd);
            const code = runScan(parsed, cwd, config, lines, SCAN_USAGE);
            return { code, lines };
        }
        if (parsed.command === "inspect") {
            const config = loadConfig(cwd);
            const code = await runInspect(parsed, cwd, config, lines, INSPECT_USAGE);
            return { code, lines };
        }
        if (parsed.command === "transform") {
            if (parsed.subcommand !== "apply") {
                if (!parsed.subcommand) {
                    pushLines(lines, "Specify a transform subcommand.", "error");
                }
                else {
                    pushLines(lines, `Unknown transform subcommand: ${parsed.subcommand}.`, "error");
                }
                pushLines(lines, USAGE, "info");
                return { code: 2, lines };
            }
            const verbose = parsed.verbose === true;
            const agent = options.transformAgent ?? defaultTransformAgent(verbose);
            const code = await runTransform(parsed.executionFqn, cwd, lines, USAGE, agent, options.reflectAgent, options.onOutputLine, parsed.parametersJson, parsed.parameterMappingsJson, parsed.library);
            return { code, lines };
        }
        if (parsed.command === "new") {
            const config = loadConfig(cwd);
            const code = runNew(parsed, cwd, config, lines, USAGE);
            return { code, lines };
        }
        if (parsed.command === "init") {
            const result = initProject({
                packageFqn: parsed.initFqn ?? "",
                rootDir: cwd,
                ...(parsed.srcDir !== undefined ? { srcDir: parsed.srcDir } : {}),
                noInstall: parsed.noInstall === true,
            });
            lines.push(...result.lines);
            if (!parsed.initFqn?.trim()) {
                pushLines(lines, USAGE, "info");
            }
            return { code: result.code, lines };
        }
        if (parsed.command === "update") {
            if (parsed.target) {
                pushLines(lines, `Unexpected argument: ${parsed.target}`, "error");
                pushLines(lines, USAGE, "info");
                return { code: 2, lines };
            }
            const result = updateProject({
                rootDir: cwd,
                noInstall: parsed.noInstall === true,
            });
            lines.push(...result.lines);
            return { code: result.code, lines };
        }
        if (parsed.command === "agents-md") {
            if (parsed.subcommand !== "generate") {
                pushLines(lines, AGENTS_MD_USAGE, "info");
                return { code: 2, lines };
            }
            const srcDir = parsed.srcDir ?? loadConfig(cwd).srcDir;
            const result = generateAgentsMd({
                rootDir: cwd,
                ...(srcDir !== undefined ? { srcDir } : {}),
            });
            lines.push(...result.lines);
            return { code: result.code, lines };
        }
        if (parsed.command !== "compile") {
            pushLines(lines, USAGE, "info");
            return { code: 2, lines };
        }
        const code = await runCompile(parsed, cwd, lines);
        return { code, lines };
    }
    catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        const report = parsed?.json ? internalErrorReport(parsed, cwd, message) : undefined;
        if (report) {
            lines.length = 0;
            pushJson(lines, report);
            return { code: 2, lines };
        }
        pushLines(lines, `Internal CLI error: ${message}`, "error");
        return { code: 2, lines };
    }
}
export async function runCli(argv, cwd = process.cwd(), options = {}) {
    const { code, lines } = await executeCli(argv, cwd, options);
    return { code, stderr: formatCliOutput(lines) };
}
/** True when argv[1] is this CLI module, including an npm `.bin` symlink to it. */
export function isCliEntry(argv1, modulePath) {
    if (!argv1) {
        return false;
    }
    try {
        return realpathSync(argv1) === realpathSync(modulePath);
    }
    catch {
        return resolve(argv1) === resolve(modulePath);
    }
}
if (isCliEntry(process.argv[1], fileURLToPath(import.meta.url))) {
    let streamed = false;
    const { code, lines } = await executeCli(process.argv.slice(2), process.cwd(), {
        onOutputLine: (line) => {
            streamed = true;
            writeCliOutput([line]);
        },
    });
    if (!streamed) {
        writeCliOutput(lines);
    }
    process.exitCode = code;
}
//# sourceMappingURL=cli.js.map