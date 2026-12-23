import type { ExpressionNode } from "./types.js";

export const INTERPOLATION_NOT_ALLOWED =
  "not allowed in interpolated text";

const INTERPOLATION_CALL = /^#(math|strings)\./;

const EXPRESSION_CALL = /^#/;

const EXPRESSION_BINARY = new Set<string>([
  "+",
  "-",
  "*",
  "/",
  "%",
  "<",
  ">",
  "<=",
  ">=",
  "==",
  "!=",
  "&&",
  "||",
]);

export type ExpressionProfile = "interpolation" | "expression";

function binaryAllowed(operator: string, profile: ExpressionProfile): boolean {
  if (profile === "expression") {
    return EXPRESSION_BINARY.has(operator);
  }
  return operator === "+";
}

function callAllowed(callee: string, profile: ExpressionProfile): boolean {
  return (profile === "expression" ? EXPRESSION_CALL : INTERPOLATION_CALL).test(callee);
}

function firstError(
  nodes: ExpressionNode[],
  profile: ExpressionProfile,
): string | undefined {
  for (const node of nodes) {
    const err = restrictedExpressionError(node, profile);
    if (err) {
      return err;
    }
  }
  return undefined;
}

export function restrictedExpressionError(
  node: ExpressionNode,
  profile: ExpressionProfile = "interpolation",
): string | undefined {
  switch (node.kind) {
    case "literal":
      return undefined;
    case "binary":
      if (!binaryAllowed(node.operator, profile)) {
        return INTERPOLATION_NOT_ALLOWED;
      }
      return firstError([node.left, node.right], profile);
    case "unary":
      if (profile !== "expression") {
        return INTERPOLATION_NOT_ALLOWED;
      }
      return firstError([node.operand], profile);
    case "conditional":
      if (profile !== "expression") {
        return INTERPOLATION_NOT_ALLOWED;
      }
      return firstError([node.test, node.consequent, node.alternate], profile);
    case "index":
      if (profile !== "expression") {
        return INTERPOLATION_NOT_ALLOWED;
      }
      return firstError([node.target, node.index], profile);
    case "property": {
      const head = propertyPathHead(node.path);
      if (head.startsWith("@")) {
        return INTERPOLATION_NOT_ALLOWED;
      }
      return undefined;
    }
    case "call":
      if (!callAllowed(node.callee, profile)) {
        return INTERPOLATION_NOT_ALLOWED;
      }
      return firstError(node.args, profile);
    case "array":
      return firstError(node.elements, profile);
    case "object":
      return firstError(Object.values(node.entries), profile);
    case "interpolated":
      return firstError(node.parts, profile);
    default:
      return INTERPOLATION_NOT_ALLOWED;
  }
}

export function holeLooksLikeModelBinding(raw: string): boolean {
  return /@[A-Za-z_]\w*\s*:/.test(raw);
}

function propertyPathHead(path: string[]): string {
  return path.flatMap((seg) => seg.split(".")).filter(Boolean)[0] ?? "";
}
