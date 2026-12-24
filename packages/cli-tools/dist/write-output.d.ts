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
export declare function plannedOutputFiles(output: RenderOutput, outDir: string, rootDir?: string, options?: Pick<WriteOutputOptions, "rootFiles">): Array<OutputFileEntry & {
    content: string;
}>;
export declare function writeOutputFiles(output: RenderOutput, outDir: string, rootDir?: string, options?: WriteOutputOptions): WriteOutputResult;
//# sourceMappingURL=write-output.d.ts.map