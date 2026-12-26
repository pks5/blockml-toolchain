import type { MemberValue, ExpressionValue } from "./values.js";
import type { SourceLocation, XmlTrivia } from "./common.js";
import type { TypeExpression } from "./type-expression.js";
/** Authored `bml:generics` — legal on BlockInstance, preserved on illegal hosts for validate(). */
export interface GenericsBinding {
    raw: string;
    /** Present only when the parenthesized TypeExpression list parsed successfully. */
    arguments?: TypeExpression[];
    authoredPlacement: "attribute" | "element";
    source?: SourceLocation;
}
/** Target aggregation name — e.g. "_parts", "blocks", "_presets". */
export interface CompositionTemplate {
    aggregationName: string;
    directives?: DirectiveAttribute[];
    /** Misplaced `bml:generics` on a composition wrapper. */
    generics?: GenericsBinding;
    children: CompositionNode[];
    source?: SourceLocation;
}
/** Aggregation opened inline on a Block instance. */
export interface InstanceAggregationComposition {
    aggregationName: string;
    composition: CompositionTemplate;
}
export type CompositionNode = BlockInstanceNode | VirtualContainerNode;
export interface BlockInstanceNode {
    kind: "blockInstance";
    instance: BlockInstance;
    /** bml:each, bml:if, bml:unless, bml:with on this block instance element. */
    directives?: DirectiveAttribute[];
    source?: SourceLocation;
}
export interface VirtualContainerNode {
    kind: "virtualContainer";
    /** bml:each, bml:if, bml:unless, bml:with on `<bml:container>`. */
    directives?: DirectiveAttribute[];
    /** Misplaced `bml:generics` on `<bml:container>`. */
    generics?: GenericsBinding;
    children: CompositionNode[];
    source?: SourceLocation;
}
/** Represents a concrete child block in a composition. */
export interface BlockInstance {
    /** Resolved FQN of the referenced block type. */
    typeFqn: string;
    /** Composition instance identity — from bml:id (literal or ExpressionValue). */
    id?: MemberValue;
    /** From bml:version — optional exact-version assert on external block references. */
    version?: MemberValue;
    /** From bml:bean — registers this instance as a named service bean. */
    bean?: MemberValue;
    /** From bml:scope — bean visibility: "local" (default) or "context". */
    scope?: "local" | "context";
    /** From bml:generics — binds genericTypes on this instance (overrides defaultType). */
    generics?: GenericsBinding;
    /**
     * Leftover Urmodell slot. Historically documented as
     * `{PresetsDocumentFQN}::{preset-id}`. The current parser does not populate
     * this field; authored basePresets live on memberValues.basePresets.
     */
    basePresets?: string;
    renderGroup?: string;
    namespace?: string;
    /** Member values set on this instance (properties + capabilities). */
    memberValues: Record<string, MemberValue>;
    /** Nested aggregation compositions on this instance. */
    aggregationCompositions?: InstanceAggregationComposition[];
    /** XML comments bound to this composition instance element (B11). */
    xmlTrivia?: XmlTrivia;
    source?: SourceLocation;
    /** Unknown bml:* attributes preserved for roundtrip. */
    unknownAttributes?: Record<string, string>;
}
export type DirectiveAttribute = EachDirective | IfDirective | UnlessDirective | WithDirective;
export interface EachDirective {
    type: "each";
    variables: string[];
    statVariable?: string;
    collection: ExpressionValue;
}
export interface IfDirective {
    type: "if";
    condition: ExpressionValue;
}
export interface UnlessDirective {
    type: "unless";
    condition: ExpressionValue;
}
export interface WithDirective {
    type: "with";
    bindings: WithBinding[];
}
export interface WithBinding {
    name: string;
    value: ExpressionValue;
}
//# sourceMappingURL=composition.d.ts.map