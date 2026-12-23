import type { ExpressionNode } from "./types.js";
export interface ExpressionIssue {
    code: "BML_EXPR_TYPE_MISMATCH" | "BML_EXPR_DIVISION_BY_ZERO";
    message: string;
}
type ScalarType = "unknown" | "number" | "boolean" | "text" | "object";
/** `element: null` is the empty list `[]`, which fits any `T[]`. */
type ListType = {
    list: StaticType | null;
};
export type StaticType = ScalarType | ListType;
/**
 * Static operand checks on a parsed `${ }` value. Only types that follow from literals,
 * operators, and built-in output types are checked; property references stay unknown.
 */
export declare function checkExpression(node: ExpressionNode): {
    type: StaticType;
    issues: ExpressionIssue[];
};
export {};
//# sourceMappingURL=check-expression.d.ts.map