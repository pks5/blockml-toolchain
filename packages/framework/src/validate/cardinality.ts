import type {
  AggregationDefinition,
  AssociationDefinition,
  CompositionNode,
  MemberValue,
  Multiplicity,
  TypeExpression,
} from "@blockml/bom";

/** Inclusive [min, max] range of a statically counted occurrence. */
export type OccurrenceCount = { min: number; max: number };

/**
 * Outer multiplicity of an aggregation or association type. A type without brackets is
 * a single optional occurrence (0..1). Undefined when the type cannot carry multiplicity.
 */
export function typeMultiplicity(type: TypeExpression | undefined): Multiplicity | undefined {
  if (!type || (type.kind !== "named" && type.kind !== "grouped")) {
    return undefined;
  }
  if (type.multiplicity) {
    return type.multiplicity;
  }
  if (type.kind === "named" && type.fqn.endsWith("[]")) {
    return { min: 0, max: "*" };
  }
  return { min: 0, max: 1 };
}

export function formatMultiplicity({ min, max }: Multiplicity): string {
  return `${min}..${max === "*" ? "n" : max}`;
}

function formatCount({ min, max }: OccurrenceCount): string {
  if (min === max) {
    return String(min);
  }
  return max === Infinity ? `at least ${min}` : `${min} to ${max}`;
}

export function violatesMultiplicity(count: OccurrenceCount, multiplicity: Multiplicity): boolean {
  const max = multiplicity.max === "*" ? Infinity : multiplicity.max;
  return count.max < multiplicity.min || count.min > max;
}

/** Child Block instances in a composition; bml:each is unbounded, bml:if / bml:unless optional. */
export function countCompositionChildren(nodes: CompositionNode[]): OccurrenceCount {
  let min = 0;
  let max = 0;
  for (const node of nodes) {
    const inner =
      node.kind === "blockInstance" ? { min: 1, max: 1 } : countCompositionChildren(node.children);
    const directives = node.directives ?? [];
    if (directives.some((d) => d.type === "each")) {
      inner.min = 0;
      inner.max = inner.max > 0 ? Infinity : 0;
    } else if (directives.some((d) => d.type === "if" || d.type === "unless")) {
      inner.min = 0;
    }
    min += inner.min;
    max += inner.max;
  }
  return { min, max };
}

/** InstanceReference tokens in an association value; undefined for expressions. */
export function countAssociationTokens(value: MemberValue): OccurrenceCount | undefined {
  if (value.kind !== "literal") {
    return undefined;
  }
  let count = 1;
  if (Array.isArray(value.value)) {
    count = value.value.length;
  } else if (typeof value.value === "string" && value.value.trim() === "") {
    count = 0;
  }
  return { min: count, max: count };
}

/** BML_CARDINALITY_VIOLATION message, or undefined when the count fits the member type. */
export function cardinalityViolation(
  member: AggregationDefinition | AssociationDefinition,
  count: OccurrenceCount,
): string | undefined {
  const multiplicity = typeMultiplicity(member.type);
  if (!multiplicity || !violatesMultiplicity(count, multiplicity)) {
    return undefined;
  }
  const unit = member.kind === "aggregation" ? "child Block instance(s)" : "InstanceReference token(s)";
  return `${member.kind} ${member.name} has ${formatCount(count)} ${unit}; type multiplicity is ${formatMultiplicity(multiplicity)}`;
}
