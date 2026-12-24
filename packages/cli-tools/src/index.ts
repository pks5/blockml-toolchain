export { loadConfig, type BomConfig } from "./load-config.js";
export {
  bootstrapTargets,
  getTargetCliHints,
  registerTargetFactory,
  resetBootstrapTargets,
  type TargetCliHints,
} from "./bootstrap-targets.js";
export { bootstrapProjectTypeRegistry } from "./bootstrap-type-registry.js";
export {
  writeOutputFiles,
  type OutputFileEntry,
  type WriteOutputOptions,
  type WriteOutputResult,
} from "./write-output.js";
export { parseArgs, runCli, formatDiagnostic, type ParsedArgs, type CliRunOptions } from "./cli.js";
export {
  appendReportDiagnostics,
  compileProject,
  compileProjectPackages,
  compileReportExitCode,
  formatCompileReport,
  formatPerPackageCompileReport,
  perPackageCompileReportExitCode,
  type CompileProjectOptions,
  type CompileReport,
  type PackageCompileReport,
  type PerPackageCompileReport,
} from "./compile-project.js";
export {
  formatValidateReport,
  validateProject,
  validateReportExitCode,
  type ValidateProjectOptions,
  type ValidateReport,
} from "./validate-project.js";
export {
  initProject,
  type InitProjectOptions,
  type InitProjectResult,
} from "./run-init.js";
export {
  updateProject,
  type UpdateProjectOptions,
  type UpdateProjectResult,
} from "./run-update.js";
export {
  generateAgentsMd,
  renderAgentsMarkdown,
  type AgentsSection,
  type GenerateAgentsMdOptions,
  type GenerateAgentsMdResult,
} from "./run-agents-md.js";
export {
  writeCliOutput,
  type CliOutputLine,
  type CliStreamKind,
} from "./cli-style.js";
export {
  collectRegistryFilePaths,
  parseCatalogUriEntries,
  resolveBmlSchemaPath,
  validateFilesAgainstXsd,
} from "./xsd-validate.js";
