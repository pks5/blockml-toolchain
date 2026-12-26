import type { BlockInstance, MemberDefinition, TypeExpression } from "@blockml/bom";
import type { TypeRegistry } from "../registry/type-registry.js";
export declare const TYPE_DESCRIPTION_DOC_TRUNCATE = 400;
export declare const DEFAULT_MAX_TYPE_DESCRIPTIONS = 256;
export type ValueTypeKind = "primitive" | "enum" | "struct" | "constant" | "valueType" | "block" | "unresolved";
export interface TypeDescriptionEnumValue {
    id: string;
    label?: string;
    documentation?: string;
    documentationTruncated?: boolean;
}
export interface TypeDescriptionStructField {
    name: string;
    typeFqn?: string;
    type?: TypeExpression;
    documentation?: string;
    documentationTruncated?: boolean;
}
export interface TypeDescription {
    fqn: string;
    kind: ValueTypeKind;
    baseTypeChain: string[];
    primitiveType?: string;
    summary?: string;
    documentation?: string;
    documentationTruncated?: boolean;
    typeArguments?: TypeExpression[];
    enumValues?: TypeDescriptionEnumValue[];
    fields?: TypeDescriptionStructField[];
    constantValue?: unknown;
    constraints?: BlockInstance[];
}
export interface TypeDescriptionResult {
    types: Record<string, TypeDescription>;
    unresolvedTypes: string[];
    truncated: boolean;
}
export interface CollectTypeDescriptionsOptions {
    maxTypes?: number;
}
export declare function collectNamedTypeFqns(expr: TypeExpression | undefined, typeFqn?: string): string[];
export declare function classifyValueTypeKind(typeFqn: string, registry: TypeRegistry): ValueTypeKind;
export declare function collectEnumValues(typeFqn: string, registry: TypeRegistry): TypeDescriptionEnumValue[] | undefined;
export declare function collectStructFields(typeFqn: string, registry: TypeRegistry, typeArguments?: TypeExpression[]): TypeDescriptionStructField[] | undefined;
export declare function collectTypeDescriptions(members: MemberDefinition[], registry: TypeRegistry, options?: CollectTypeDescriptionsOptions): TypeDescriptionResult;
export declare function substituteTypeExpression(expr: TypeExpression, bindings: Map<string, TypeExpression>): TypeExpression;
//# sourceMappingURL=collect-type-descriptions.d.ts.map