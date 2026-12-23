import type {
  BinaryOperator,
  ExpressionNode,
  ParseExpressionOutcome,
  ParseExpressionResult,
} from "./types.js";

type Parsed = { node: ExpressionNode; next: number };

function skipWs(input: string, i: number): number {
  while (i < input.length && /\s/.test(input[i]!)) {
    i++;
  }
  return i;
}

function parseIdentifier(input: string, i: number): { id: string; next: number } | null {
  i = skipWs(input, i);
  const start = i;
  if (!/[@#A-Za-z_]/.test(input[i] ?? "")) {
    return null;
  }
  i++;
  while (i < input.length && /[@#A-Za-z0-9_.]/.test(input[i]!)) {
    i++;
  }
  return { id: input.slice(start, i), next: i };
}

function matchKeyword(input: string, i: number, keyword: string): boolean {
  return (
    input.startsWith(keyword, i) &&
    !/[@#A-Za-z0-9_.]/.test(input[i + keyword.length] ?? "")
  );
}

function parseDelimitedList(
  input: string,
  i: number,
  close: string,
  what: string,
): { items: ExpressionNode[]; next: number } {
  const items: ExpressionNode[] = [];
  i = skipWs(input, i);
  if (input[i] === close) {
    return { items, next: i + 1 };
  }
  while (i < input.length) {
    const item = parseExpressionInternal(input, i);
    items.push(item.node);
    i = skipWs(input, item.next);
    if (input[i] === close) {
      return { items, next: i + 1 };
    }
    if (input[i] !== ",") {
      throw new Error(`Expected ',' or '${close}' at ${i}`);
    }
    i++;
  }
  throw new Error(`Unclosed ${what}`);
}

function parsePrimary(input: string, i: number): Parsed {
  i = skipWs(input, i);

  if (i >= input.length) {
    throw new Error(`Unexpected end of expression at ${i}`);
  }

  if (input[i] === "[") {
    const list = parseDelimitedList(input, i + 1, "]", "array");
    return { node: { kind: "array", elements: list.items }, next: list.next };
  }

  if (input[i] === "{") {
    i++;
    const entries: Record<string, ExpressionNode> = {};
    i = skipWs(input, i);
    if (input[i] === "}") {
      return { node: { kind: "object", entries }, next: i + 1 };
    }
    while (i < input.length) {
      const keyMatch = parseIdentifier(input, i);
      if (!keyMatch) {
        throw new Error(`Expected object key at ${i}`);
      }
      i = skipWs(input, keyMatch.next);
      if (input[i] !== ":") {
        throw new Error(`Expected ':' at ${i}`);
      }
      i++;
      const val = parseExpressionInternal(input, i);
      entries[keyMatch.id] = val.node;
      i = skipWs(input, val.next);
      if (input[i] === "}") {
        return { node: { kind: "object", entries }, next: i + 1 };
      }
      if (input[i] !== ",") {
        throw new Error(`Expected ',' or '}' at ${i}`);
      }
      i++;
    }
    throw new Error("Unclosed object");
  }

  if (input[i] === "(") {
    i++;
    const inner = parseExpressionInternal(input, i);
    i = skipWs(input, inner.next);
    if (input[i] !== ")") {
      throw new Error(`Expected ')' at ${i}`);
    }
    return { node: inner.node, next: i + 1 };
  }

  if (input[i] === '"' || input[i] === "'") {
    const q = input[i]!;
    i++;
    let s = "";
    while (i < input.length && input[i] !== q) {
      s += input[i];
      i++;
    }
    if (input[i] !== q) {
      throw new Error("Unclosed string");
    }
    return { node: { kind: "literal", value: s }, next: i + 1 };
  }

  if (matchKeyword(input, i, "true")) {
    return { node: { kind: "literal", value: true }, next: i + 4 };
  }
  if (matchKeyword(input, i, "false")) {
    return { node: { kind: "literal", value: false }, next: i + 5 };
  }

  const numMatch = input.slice(i).match(/^\d+(?:\.\d+)?/);
  if (numMatch) {
    const raw = numMatch[0]!;
    const value = raw.includes(".") ? Number.parseFloat(raw) : Number.parseInt(raw, 10);
    return { node: { kind: "literal", value }, next: i + raw.length };
  }

  const id = parseIdentifier(input, i);
  if (!id) {
    throw new Error(`Unexpected token at ${i}`);
  }
  i = id.next;

  if (input[i] === "(") {
    const args = parseDelimitedList(input, i + 1, ")", "call");
    return { node: { kind: "call", callee: id.id, args: args.items }, next: args.next };
  }

  return { node: { kind: "property", path: [id.id] }, next: i };
}

function parsePostfix(input: string, i: number): Parsed {
  let { node, next } = parsePrimary(input, i);
  i = next;
  while (true) {
    const at = skipWs(input, i);
    if (input[at] === "[") {
      const index = parseExpressionInternal(input, at + 1);
      const close = skipWs(input, index.next);
      if (input[close] !== "]") {
        throw new Error(`Expected ']' at ${close}`);
      }
      node = { kind: "index", target: node, index: index.node };
      i = close + 1;
      continue;
    }
    if ((node.kind === "index" || node.kind === "call") && input[i] === ".") {
      throw new Error(`Member access after an index or call is not supported at ${i}`);
    }
    return { node, next: i };
  }
}

function parseUnary(input: string, i: number): Parsed {
  i = skipWs(input, i);
  const op = input[i];
  if (op === "!" || op === "-") {
    const operand = parseUnary(input, i + 1);
    const literal = operand.node.kind === "literal" ? operand.node.value : undefined;
    if (op === "-" && /\d/.test(input[i + 1] ?? "") && typeof literal === "number") {
      return { node: { kind: "literal", value: -literal }, next: operand.next };
    }
    return { node: { kind: "unary", operator: op, operand: operand.node }, next: operand.next };
  }
  return parsePostfix(input, i);
}

type BinaryLevel = {
  /** Longer operators first, so "<=" wins over "<". */
  operators: readonly BinaryOperator[];
  operand: (input: string, i: number) => Parsed;
};

function readOperator(
  input: string,
  i: number,
  operators: readonly BinaryOperator[],
): BinaryOperator | null {
  return operators.find((op) => input.startsWith(op, i)) ?? null;
}

function parseBinaryLevel(level: BinaryLevel, input: string, i: number): Parsed {
  let { node, next } = level.operand(input, i);
  i = skipWs(input, next);
  let op = readOperator(input, i, level.operators);
  while (op) {
    const right = level.operand(input, i + op.length);
    node = { kind: "binary", operator: op, left: node, right: right.node };
    i = skipWs(input, right.next);
    op = readOperator(input, i, level.operators);
  }
  return { node, next: i };
}

function binaryLevel(
  operators: readonly BinaryOperator[],
  operand: (input: string, i: number) => Parsed,
): (input: string, i: number) => Parsed {
  const level: BinaryLevel = { operators, operand };
  return (input, i) => parseBinaryLevel(level, input, i);
}

const parseMultiplicative = binaryLevel(["*", "/", "%"], parseUnary);
const parseAdditive = binaryLevel(["+", "-"], parseMultiplicative);
const parseRelational = binaryLevel(["<=", ">=", "<", ">"], parseAdditive);
const parseEquality = binaryLevel(["==", "!="], parseRelational);
const parseLogicalAnd = binaryLevel(["&&"], parseEquality);
const parseLogicalOr = binaryLevel(["||"], parseLogicalAnd);

function parseConditional(input: string, i: number): Parsed {
  const test = parseLogicalOr(input, i);
  i = skipWs(input, test.next);
  if (input[i] !== "?") {
    return test;
  }
  const consequent = parseConditional(input, i + 1);
  i = skipWs(input, consequent.next);
  if (input[i] !== ":") {
    throw new Error(`Expected ':' at ${i}`);
  }
  const alternate = parseConditional(input, i + 1);
  return {
    node: {
      kind: "conditional",
      test: test.node,
      consequent: consequent.node,
      alternate: alternate.node,
    },
    next: alternate.next,
  };
}

function parseExpressionInternal(input: string, i: number): Parsed {
  return parseConditional(input, i);
}

export function parseExpression(raw: string): ParseExpressionOutcome {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: { message: "Empty expression; write \\${ } for literal delimiters", offset: 0 },
    };
  }
  try {
    const { node, next } = parseExpressionInternal(trimmed, 0);
    const rest = trimmed.slice(skipWs(trimmed, next));
    if (rest.length > 0) {
      return { ok: false, error: { message: `Unexpected trailing input: ${rest}`, offset: next } };
    }
    const result: ParseExpressionResult = { ast: node };
    return { ok: true, result };
  } catch (e) {
    return {
      ok: false,
      error: { message: e instanceof Error ? e.message : String(e), offset: 0 },
    };
  }
}
