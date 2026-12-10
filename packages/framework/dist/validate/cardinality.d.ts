import type { AggregationDefinition, AssociationDefinition, CompositionNode, MemberValue, Multiplicity, TypeExpression } from "@blockml/bom";
/** Inclusive [min, max] range of a statically counted occurrence. */
export type OccurrenceCount = {
    min: number;
    max: number;
};
/**
 * Outer multiplicity of an aggregation or association type. A type without brackets is
 * a single optional occurrence (0..1). Undefined when the type cannot carry multiplicity.
 */
export declare function typeMultiplicity(type: TypeExpression | undefined): Multiplicity | undefined;
export declare function formatMultiplicity({ min, max }: Multiplicity): string;
export declare function violatesMultiplicity(count: OccurrenceCount, multiplicity: Multiplicity): boolean;
/** Child Block instances in a composition; bml:each is unbounded, bml:if / bml:unless optional. */
export declare function countCompositionChildren(nodes: CompositionNode[]): OccurrenceCount;
/** InstanceReference tokens in an association value; undefined for expressions. */
export declare function countAssociationTokens(value: MemberValue): OccurrenceCount | undefined;
/** BML_CARDINALITY_VIOLATION message, or undefined when the count fits the member type. */
export declare function cardinalityViolation(member: AggregationDefinition | AssociationDefinition, count: OccurrenceCount): string | undefined;
//# sourceMappingURL=cardinality.d.ts.map