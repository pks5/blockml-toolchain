import { packageExtraLibraries, packageSrcDirName } from "@blockml/framework";
export function loadConfig(cwd = process.cwd()) {
    return {
        srcDir: packageSrcDirName(cwd),
        libraries: packageExtraLibraries(cwd),
    };
}
//# sourceMappingURL=load-config.js.map