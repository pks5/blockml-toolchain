export type {
  SourceLocation,
  SourceInfo,
  XmlTrivia,
  UnknownXmlNode,
  MemberSectionName,
  MetadataElementTrivia,
  XmlNodeKind,
  CharacterDataForm,
  EmptyElementForm,
  XmlRenderingBlock,
  XmlRenderingMember,
  DiagnosticSeverity,
  DiagnosticOrigin,
  Diagnostic,
} from "./types/common.js";

export type { BomDocument } from "./types/document.js";

export type {
  TypeReferenceEntityInstance,
  GenericType,
  BlockDefinition,
  KeywordEntry,
  DocumentationProseEntry,
  AliasEntry,
  ChangelogEntry,
  DocumentationExample,
  DocumentationReference,
} from "./types/block-definition.js";

export type {
  TypeExpression,
  TypeDescriptor,
  Multiplicity,
  InstanceConfiguration,
  NamedTypeReference,
  UnionTypeExpression,
  GroupedTypeExpression,
  GenericParameterReference,
  SelfTypeReference,
  AnonymousStructType,
  StructField,
} from "./types/type-expression.js";

export type {
  MemberDefinition,
  ConstrainableDefinition,
  MemberDefinitionBase,
  PropertyDefinition,
  PropertyValueEntry,
  AggregationDefinition,
  AssociationDefinition,
  CapabilityDefinition,
  ImplementationBlock,
  EmbeddedExpression,
} from "./types/member-definition.js";

export type {
  CompositionTemplate,
  InstanceAggregationComposition,
  CompositionNode,
  BlockInstanceNode,
  VirtualContainerNode,
  BlockInstance,
  GenericsBinding,
  DirectiveAttribute,
  EachDirective,
  IfDirective,
  UnlessDirective,
  WithDirective,
  WithBinding,
} from "./types/composition.js";

export type {
  MemberValue,
  LiteralValue,
  ExpressionValue,
  InterpolatedTextValue,
  AddressValue,
  Address,
} from "./types/values.js";

export type {
  ParseResult,
  SerializeResult,
  ParseOptions,
  ParseValueResult,
  ParseValueHook,
  ResolveMemberTypeHook,
  SerializeOptions,
  ValidateResult,
  ValidateOptions,
  TypeRegistryReader,
} from "./types/api.js";

export { bomEquals, stripProvenance } from "./equals.js";
