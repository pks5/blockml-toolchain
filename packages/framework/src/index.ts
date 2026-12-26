export { TypeRegistry } from "./registry/type-registry.js";
export {
  bootstrapTypeRegistry,
  bootstrapFullProjectRegistry,
  defaultBootstrapPaths,
  resolveLibrarySeeds,
  type BootstrapResult,
  type BootstrapOptions,
  type BootstrapTrace,
} from "./registry/bootstrap.js";
export {
  projectSourceRoots,
  projectLibraryPackageRoots,
  projectLibraryPackageDirs,
  registryFilesUnderRoots,
} from "./registry/project-sources.js";
export {
  packageDeclaresBlockml,
  packageExtraLibraries,
  packageSrcDir,
  packageSrcDirName,
  packageTargetOverrides,
} from "./registry/package-paths.js";
export { rootFqnByFilePath, rootFqns } from "./registry/root-fqn.js";
export { getExportedFqns } from "./registry/library-exports.js";
export { peekLibraryTypeFqn } from "./registry/library-bootstrap.js";
export { locateOwningLibrary } from "./registry/library-membership.js";
export { forkBom } from "./fork/fork-bom.js";
export {
  resolveEffectiveMembers,
  resolveContracts,
  collectBaseTypeChain,
  memberIdentityKey,
  findLocalMember,
} from "./resolve/resolve-effective-members.js";
export {
  collectNamedTypeFqns,
  classifyValueTypeKind,
  collectEnumValues,
  collectStructFields,
  collectTypeDescriptions,
  TYPE_DESCRIPTION_DOC_TRUNCATE,
  DEFAULT_MAX_TYPE_DESCRIPTIONS,
} from "./resolve/collect-type-descriptions.js";
export { resolvePresets } from "./resolve/resolve-presets.js";
export type {
  ResolvedPreset,
  ResolvePresetsOptions,
  ResolvePresetsResult,
  UnresolvedPresetProperty,
} from "./resolve/resolve-presets.js";
export type {
  CollectTypeDescriptionsOptions,
  TypeDescription,
  TypeDescriptionEnumValue,
  TypeDescriptionResult,
  TypeDescriptionStructField,
  ValueTypeKind,
} from "./resolve/collect-type-descriptions.js";
export { parseExpression } from "./expression/parse-expression.js";
export { parseInterpolatedText } from "./expression/parse-interpolated-text.js";
export {
  evaluateExpression,
  evaluateInterpolatedText,
  ExpressionEvaluationError,
} from "./expression/evaluate-expression.js";
export type { ExpressionScope } from "./expression/evaluate-expression.js";
export type {
  BinaryExpressionNode,
  BinaryOperator,
  ConditionalExpressionNode,
  ExpressionNode,
  IndexExpressionNode,
  InterpolatedStringNode,
  ParseExpressionResult,
  ParseExpressionOutcome,
  UnaryExpressionNode,
  UnaryOperator,
} from "./expression/types.js";
export {
  validateTypes,
  getPropertyNumericValue,
  isLiteralValue,
} from "./validate/validate-types.js";
export { evaluateCapability, evaluateParseValue } from "./validate/evaluate-parse-value.js";
export type {
  EvaluateCapabilityResult,
  EvaluateParseValueResult,
} from "./validate/evaluate-parse-value.js";
export {
  normalizeParsedMemberValues,
  resolveInstanceMemberType,
} from "./validate/member-literals.js";
export { scanPackages, scanTypes } from "./scan.js";
export type { ScanResult } from "./scan.js";
export { validateVersions } from "./validate/validate-versions.js";
export { validateConstraints } from "./validate/validate-constraints.js";
export { validateEmbeddedBlocks } from "./validate/validate-embedded-blocks.js";
export { validateInstances } from "./validate/validate-instances.js";
export { validateGenerics } from "./validate/validate-generics.js";
export { validatePresets } from "./validate/validate-presets.js";
export { validateVisibility } from "./validate/validate-visibility.js";
export { validateReadOnly } from "./validate/validate-readonly.js";
