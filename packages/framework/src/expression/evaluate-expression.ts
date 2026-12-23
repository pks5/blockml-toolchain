import { parseInterpolatedText } from "./parse-interpolated-text.js";
import {
  INTERPOLATION_NOT_ALLOWED,
  restrictedExpressionError,
} from "./restricted.js";
import type { BinaryOperator, ExpressionNode, UnaryOperator } from "./types.js";

export type ExpressionScope = Record<string, unknown>;

export class ExpressionEvaluationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ExpressionEvaluationError";
    this.code = code;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function lookupPath(scope: ExpressionScope, path: string[]): unknown {
  const segments = path.flatMap((seg) => seg.split(".")).filter(Boolean);
  let i = 0;
  if (segments[0] === "#this") {
    i = 1;
  }
  let current: unknown = scope;
  for (; i < segments.length; i++) {
    const key = segments[i]!;
    const record = asRecord(current);
    if (!record || !(key in record)) {
      throw new ExpressionEvaluationError(
        "BML_EXPR_UNKNOWN_PROPERTY",
        `Unknown property ${segments.join(".")}`,
      );
    }
    current = record[key];
  }
  return current;
}

function stringifyValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

function asNumber(value: unknown): number {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  return Number(value);
}

function typeMismatch(message: string): ExpressionEvaluationError {
  return new ExpressionEvaluationError("BML_EXPR_TYPE_MISMATCH", message);
}

function asBoolean(value: unknown, context: string): boolean {
  if (typeof value !== "boolean") {
    throw typeMismatch(`${context} expects a Boolean, got ${stringifyValue(value)}`);
  }
  return value;
}

function asList(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) {
    throw typeMismatch(`${context} expects a list, got ${stringifyValue(value)}`);
  }
  return value;
}

function divisor(value: unknown, operator: "/" | "%"): number {
  const n = asNumber(value);
  if (n === 0) {
    throw new ExpressionEvaluationError(
      "BML_EXPR_DIVISION_BY_ZERO",
      `Division by zero in '${operator}'`,
    );
  }
  return n;
}

function relational(left: unknown, right: unknown): number {
  if (typeof left === "number" && typeof right === "number") {
    if (Number.isNaN(left) || Number.isNaN(right)) {
      return Number.NaN;
    }
    return left < right ? -1 : left > right ? 1 : 0;
  }
  if (typeof left === "string" && typeof right === "string") {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  const ln = asNumber(left);
  const rn = asNumber(right);
  if (!Number.isNaN(ln) && !Number.isNaN(rn)) {
    return ln < rn ? -1 : ln > rn ? 1 : 0;
  }
  const ls = stringifyValue(left);
  const rs = stringifyValue(right);
  return ls < rs ? -1 : ls > rs ? 1 : 0;
}

function applyBinary(
  operator: Exclude<BinaryOperator, "&&" | "||">,
  left: unknown,
  right: unknown,
): unknown {
  switch (operator) {
    case "+":
      if (typeof left === "number" && typeof right === "number") {
        return left + right;
      }
      return stringifyValue(left) + stringifyValue(right);
    case "-":
      return asNumber(left) - asNumber(right);
    case "*":
      return asNumber(left) * asNumber(right);
    case "/":
      return asNumber(left) / divisor(right, "/");
    case "%":
      return asNumber(left) % divisor(right, "%");
    case "<":
      return relational(left, right) < 0;
    case ">":
      return relational(left, right) > 0;
    case "<=":
      return relational(left, right) <= 0;
    case ">=":
      return relational(left, right) >= 0;
    case "==":
      return left === right;
    case "!=":
      return left !== right;
    default: {
      const unreachable: never = operator;
      throw new ExpressionEvaluationError(
        "BML_EXPR_NOT_ALLOWED_IN_INTERPOLATION",
        `${INTERPOLATION_NOT_ALLOWED}: ${String(unreachable)}`,
      );
    }
  }
}

function applyUnary(operator: UnaryOperator, operand: unknown): unknown {
  return operator === "!" ? !asBoolean(operand, "'!'") : -asNumber(operand);
}

function applyIndex(target: unknown, index: unknown): unknown {
  const list = asList(target, "Index access");
  if (typeof index !== "number" || !Number.isInteger(index)) {
    throw typeMismatch(`Index must be an Integer, got ${stringifyValue(index)}`);
  }
  return list[index];
}

function formatDecimal(x: number, minInt: number, decPoint: string, minFrac: number): string {
  const rounded = Math.round(x * Math.pow(10, minFrac)) / Math.pow(10, minFrac);
  let s = rounded.toFixed(minFrac);
  if (minInt === 0 && s.startsWith("0.")) s = s.slice(1);
  if (minInt === 0 && s.startsWith("-0.")) s = "-" + s.slice(2);
  return decPoint === "." ? s : s.replace(".", decPoint);
}

function sequence(start: number, end: number, step?: number): number[] {
  const s = step ?? (start <= end ? 1 : -1);
  const result: number[] = [];
  if (s > 0) {
    for (let i = start; i <= end; i += s) result.push(i);
  } else if (s < 0) {
    for (let i = start; i >= end; i += s) result.push(i);
  }
  return result;
}

function evalBuiltin(callee: string, args: unknown[]): unknown {
  const num = (i: number) => Number(args[i]);
  const list = (i: number) => asList(args[i], callee);
  switch (callee) {
    case "#strings.concat":
      return args.map(stringifyValue).join("");
    case "#strings.trim":
      return stringifyValue(args[0]).trim();
    case "#strings.length":
      return stringifyValue(args[0]).length;
    case "#strings.toUpperCase":
      return stringifyValue(args[0]).toUpperCase();
    case "#strings.toLowerCase":
      return stringifyValue(args[0]).toLowerCase();
    case "#math.min":
      return Math.min(num(0), num(1));
    case "#math.max":
      return Math.max(num(0), num(1));
    case "#math.abs":
      return Math.abs(num(0));
    case "#math.floor":
      return Math.floor(num(0));
    case "#math.ceil":
      return Math.ceil(num(0));
    case "#math.round":
      return Math.round(num(0));
    case "#math.round_n":
      return Math.round(num(0) * Math.pow(10, num(1))) / Math.pow(10, num(1));
    case "#math.pow":
      return Math.pow(num(0), num(1));
    case "#math.sqrt":
      return Math.sqrt(num(0));
    case "#math.clamp":
      return Math.min(Math.max(num(0), num(1)), num(2));
    case "#numbers.formatDecimal":
      return formatDecimal(num(0), num(1), stringifyValue(args[2]), num(3));
    case "#lists.size":
      return list(0).length;
    case "#lists.get":
      return list(0)[num(1)];
    case "#lists.first":
      return list(0)[0];
    case "#lists.last": {
      const items = list(0);
      return items[items.length - 1];
    }
    case "#lists.sequence":
      return sequence(num(0), num(1), args.length > 2 ? num(2) : undefined);
    case "#lists.concat":
      return args.map((_, i) => list(i)).flat();
    default:
      if (callee.startsWith("#")) {
        throw new ExpressionEvaluationError(
          "BML_EXPR_UNKNOWN_BUILTIN",
          `Unknown built-in ${callee}`,
        );
      }
      throw new ExpressionEvaluationError(
        "BML_EXPR_NOT_ALLOWED_IN_INTERPOLATION",
        INTERPOLATION_NOT_ALLOWED,
      );
  }
}

function evaluate(node: ExpressionNode, scope: ExpressionScope): unknown {
  switch (node.kind) {
    case "literal":
      return node.value;
    case "property":
      return lookupPath(scope, node.path);
    case "binary":
      if (node.operator === "&&") {
        return asBoolean(evaluate(node.left, scope), "'&&'") &&
          asBoolean(evaluate(node.right, scope), "'&&'");
      }
      if (node.operator === "||") {
        return asBoolean(evaluate(node.left, scope), "'||'") ||
          asBoolean(evaluate(node.right, scope), "'||'");
      }
      return applyBinary(
        node.operator,
        evaluate(node.left, scope),
        evaluate(node.right, scope),
      );
    case "unary":
      return applyUnary(node.operator, evaluate(node.operand, scope));
    case "conditional":
      return asBoolean(evaluate(node.test, scope), "'?:' condition")
        ? evaluate(node.consequent, scope)
        : evaluate(node.alternate, scope);
    case "index":
      return applyIndex(evaluate(node.target, scope), evaluate(node.index, scope));
    case "call":
      return evalBuiltin(
        node.callee,
        node.args.map((arg) => evaluate(arg, scope)),
      );
    case "array":
      return node.elements.map((el) => evaluate(el, scope));
    case "object": {
      const out: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(node.entries)) {
        out[key] = evaluate(value, scope);
      }
      return out;
    }
    case "interpolated":
      return node.parts.map((part) => stringifyValue(evaluate(part, scope))).join("");
    default:
      throw new ExpressionEvaluationError(
        "BML_EXPR_NOT_ALLOWED_IN_INTERPOLATION",
        INTERPOLATION_NOT_ALLOWED,
      );
  }
}

export function evaluateExpression(
  node: ExpressionNode,
  scope: ExpressionScope,
): unknown {
  const restricted = restrictedExpressionError(node, "expression");
  if (restricted) {
    throw new ExpressionEvaluationError(
      "BML_EXPR_NOT_ALLOWED_IN_INTERPOLATION",
      restricted,
    );
  }
  return evaluate(node, scope);
}

export function evaluateInterpolatedText(
  raw: string,
  scope: ExpressionScope,
): string {
  const parsed = parseInterpolatedText(raw);
  if (!parsed.ok) {
    const code = parsed.error.message === INTERPOLATION_NOT_ALLOWED
      ? "BML_EXPR_NOT_ALLOWED_IN_INTERPOLATION"
      : parsed.error.message === "Unclosed interpolation"
        ? "BML_EXPR_SYNTAX_ERROR"
        : "BML_EXPRESSION_PARSE_ERROR";
    throw new ExpressionEvaluationError(code, parsed.error.message);
  }
  return stringifyValue(evaluate(parsed.result.ast, scope));
}
