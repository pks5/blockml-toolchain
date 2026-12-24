import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
/** Files of `output` with their absolute target paths, in write order (files, then rootFiles). */
export function plannedOutputFiles(output, outDir, rootDir = process.cwd(), options = {}) {
    const root = resolve(rootDir);
    const base = resolve(root, outDir);
    const rootFiles = options.rootFiles ?? output.rootFiles ?? [];
    return [
        ...output.files.map((file) => ({
            path: file.path,
            absolutePath: join(base, file.path),
            rootFile: false,
            content: file.content,
        })),
        ...rootFiles.map((file) => ({
            path: file.path,
            absolutePath: join(root, file.path),
            rootFile: true,
            content: file.content,
        })),
    ];
}
export function writeOutputFiles(output, outDir, rootDir = process.cwd(), options = {}) {
    if (options.cleanOutDir) {
        rmSync(resolve(rootDir, outDir), { recursive: true, force: true });
    }
    const files = [];
    for (const { content, ...entry } of plannedOutputFiles(output, outDir, rootDir, options)) {
        mkdirSync(dirname(entry.absolutePath), { recursive: true });
        writeFileSync(entry.absolutePath, content, "utf8");
        files.push(entry);
    }
    return {
        filesWritten: output.files.length,
        rootFilesWritten: files.filter((f) => f.rootFile).map((f) => f.path),
        files,
    };
}
//# sourceMappingURL=write-output.js.map