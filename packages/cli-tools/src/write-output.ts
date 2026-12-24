import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { RenderOutput, RenderOutputFile } from "@blockml/compiler";

export interface WriteOutputOptions {
  cleanOutDir?: boolean;
  /** Legacy override; prefer output.rootFiles from RenderOutput. */
  rootFiles?: RenderOutputFile[];
}

/** A written or planned output file. `path` is relative to outDir, or to rootDir when rootFile. */
export interface OutputFileEntry {
  path: string;
  absolutePath: string;
  rootFile: boolean;
  content?: string;
}

export interface WriteOutputResult {
  filesWritten: number;
  rootFilesWritten: string[];
  files: OutputFileEntry[];
}

/** Files of `output` with their absolute target paths, in write order (files, then rootFiles). */
export function plannedOutputFiles(
  output: RenderOutput,
  outDir: string,
  rootDir = process.cwd(),
  options: Pick<WriteOutputOptions, "rootFiles"> = {},
): Array<OutputFileEntry & { content: string }> {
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

export function writeOutputFiles(
  output: RenderOutput,
  outDir: string,
  rootDir = process.cwd(),
  options: WriteOutputOptions = {},
): WriteOutputResult {
  if (options.cleanOutDir) {
    rmSync(resolve(rootDir, outDir), { recursive: true, force: true });
  }

  const files: OutputFileEntry[] = [];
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
