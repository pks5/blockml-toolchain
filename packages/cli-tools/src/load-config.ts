import { packageExtraLibraries, packageSrcDirName } from "@blockml/framework";

export interface BomConfig {
  srcDir?: string;
  libraries?: string[];
}

export function loadConfig(cwd = process.cwd()): BomConfig {
  return {
    srcDir: packageSrcDirName(cwd),
    libraries: packageExtraLibraries(cwd),
  };
}
