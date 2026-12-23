import { describe, expect, it } from "vitest";
import type { BomDocument, MemberDefinition } from "@blockml/bom";
import {
  evaluateExpression,
  ExpressionEvaluationError,
  parseExpression,
  parseInterpolatedText,
  TypeRegistry,
  validateTypes,
  type ExpressionNode,
} from "../src/index.js";

function parsed(raw: string): ExpressionNode {
  const result = parseExpression(raw);
  expect(result.ok, result.ok ? "" : JSON.stringify(result)).toBe(true);
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.result.ast;
}

function prop(name: string): ExpressionNode {
  return { kind: "property", path: [name] };
}

function lit(value: string | number | boolean): ExpressionNode {
  return { kind: "literal", value };
}

function evaluate(raw: string, scope: Record<string, unknown> = {}): unknown {
  return evaluateExpression(parsed(raw), scope);
}

function evaluationCode(raw: string, scope: Record<string, unknown> = {}): string | undefined {
  try {
    evaluate(raw, scope);
  } catch (e) {
    return e instanceof ExpressionEvaluationError ? e.code : String(e);
  }
  return undefined;
}

describe("parseExpression V1 operators", () => {
  it("parses (x + y) % 2 == 0 ? a : b with % above == and ?: lowest", () => {
    expect(parsed("(x + y) % 2 == 0 ? a : b")).toEqual({
      kind: "conditional",
      test: {
        kind: "binary",
        operator: "==",
        left: {
          kind: "binary",
          operator: "%",
          left: { kind: "binary", operator: "+", left: prop("x"), right: prop("y") },
          right: lit(2),
        },
        right: lit(0),
      },
      consequent: prop("a"),
      alternate: prop("b"),
    });
  });

  it("parses nested ?: right-associatively", () => {
    expect(parsed("a ? b : c ? d : e")).toEqual({
      kind: "conditional",
      test: prop("a"),
      consequent: prop("b"),
      alternate: {
        kind: "conditional",
        test: prop("c"),
        consequent: prop("d"),
        alternate: prop("e"),
      },
    });
  });

  it("binds ! above && above ||", () => {
    expect(parsed("!a && b || c")).toEqual({
      kind: "binary",
      operator: "||",
      left: {
        kind: "binary",
        operator: "&&",
        left: { kind: "unary", operator: "!", operand: prop("a") },
        right: prop("b"),
      },
      right: prop("c"),
    });
  });

  it("binds == != below relational operators", () => {
    expect(parsed("a < b == c > d")).toMatchObject({
      operator: "==",
      left: { operator: "<" },
      right: { operator: ">" },
    });
  });

  it("parses unary minus on properties and groups", () => {
    expect(parsed("-x")).toEqual({ kind: "unary", operator: "-", operand: prop("x") });
    expect(parsed("-(a + b)")).toEqual({
      kind: "unary",
      operator: "-",
      operand: { kind: "binary", operator: "+", left: prop("a"), right: prop("b") },
    });
    expect(parsed("-x * 2")).toMatchObject({
      operator: "*",
      left: { kind: "unary", operator: "-" },
    });
  });

  it("keeps -1 a literal and a-1 a subtraction", () => {
    expect(parsed("-1")).toEqual(lit(-1));
    expect(parsed("-2.5")).toEqual(lit(-2.5));
    expect(parsed("a - 1")).toEqual({
      kind: "binary",
      operator: "-",
      left: prop("a"),
      right: lit(1),
    });
    expect(parsed("a-1")).toEqual(parsed("a - 1"));
    expect(parsed("a - -1")).toEqual({
      kind: "binary",
      operator: "-",
      left: prop("a"),
      right: lit(-1),
    });
    expect(parsed("{x: -1, y: 0}")).toEqual({
      kind: "object",
      entries: { x: lit(-1), y: lit(0) },
    });
  });

  it("parses index and property access", () => {
    expect(parsed("xs[0]")).toEqual({ kind: "index", target: prop("xs"), index: lit(0) });
    expect(parsed("p.x")).toEqual(prop("p.x"));
    expect(parsed("m[i][j + 1]")).toEqual({
      kind: "index",
      target: { kind: "index", target: prop("m"), index: prop("i") },
      index: { kind: "binary", operator: "+", left: prop("j"), right: lit(1) },
    });
    expect(parsed("#lists.sequence(0, 3)[1]")).toMatchObject({
      kind: "index",
      target: { kind: "call", callee: "#lists.sequence" },
    });
    expect(parsed("-xs[0]")).toMatchObject({
      kind: "unary",
      operand: { kind: "index" },
    });
  });

  it("does not read identifiers that start with true/false as booleans", () => {
    expect(parsed("trueColor")).toEqual(prop("trueColor"));
    expect(parsed("falsey")).toEqual(prop("falsey"));
    expect(parsed("!true")).toEqual({ kind: "unary", operator: "!", operand: lit(true) });
  });

  it("parses conditionals inside calls, arrays, and objects", () => {
    expect(parsed("#lists.concat(c ? [1] : [], [2])")).toEqual({
      kind: "call",
      callee: "#lists.concat",
      args: [
        {
          kind: "conditional",
          test: prop("c"),
          consequent: { kind: "array", elements: [lit(1)] },
          alternate: { kind: "array", elements: [] },
        },
        { kind: "array", elements: [lit(2)] },
      ],
    });
    expect(parsed("{ face: x > 0 ? XNeg : XPos, gender: Male }")).toMatchObject({
      kind: "object",
      entries: {
        face: { kind: "conditional", consequent: prop("XNeg"), alternate: prop("XPos") },
        gender: prop("Male"),
      },
    });
  });

  it("parses the MachineBlocks checkerboard expressions", () => {
    expect(parseExpression("(x + y) % 2 == 0 ? colorA : colorB").ok).toBe(true);
    expect(
      parseExpression(`#lists.concat(
      x > 0 ? [{face: XNeg, axis: Z, gender: Female}] : [],
      x < columns - 1 ? [{face: XPos, axis: Z, gender: Male}] : [],
      y > 0 ? [{face: YNeg, axis: Z, gender: Female}] : [],
      y < rows - 1 ? [{face: YPos, axis: Z, gender: Male}] : [])`).ok,
    ).toBe(true);
    expect(parseExpression("i - #math.floor(i / rows) * rows").ok).toBe(true);
  });

  it.each([
    ["a ? b", /Expected ':'/],
    ["a %", /Unexpected end of expression/],
    ["&& b", /Unexpected token/],
    ["a & b", /trailing input/],
    ["a | b", /trailing input/],
    ["a = b", /trailing input/],
    ["xs[0", /Expected '\]'/],
    ["xs[0].x", /Member access after an index or call/],
    ["!", /Unexpected end of expression/],
  ])("rejects %s", (raw, message) => {
    const result = parseExpression(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toMatch(message);
    }
  });
});

describe("evaluateExpression V1 operators", () => {
  const scope = {
    x: 1,
    y: 2,
    a: true,
    b: false,
    c: true,
    xs: [10, 20, 30],
    p: { x: 4 },
    colorA: "red",
    colorB: "blue",
  };

  it("evaluates %, unary, and ?:", () => {
    expect(evaluate("(x + y) % 2 == 0 ? colorA : colorB", scope)).toBe("blue");
    expect(evaluate("(x + x) % 2 == 0 ? colorA : colorB", scope)).toBe("red");
    expect(evaluate("-7 % 3")).toBe(-1);
    expect(evaluate("-x", scope)).toBe(-1);
    expect(evaluate("-(x + y)", scope)).toBe(-3);
    expect(evaluate("y - 1", scope)).toBe(1);
    expect(evaluate("-1")).toBe(-1);
    expect(evaluate("b ? 1 : c ? 2 : 3", scope)).toBe(2);
  });

  it("evaluates && || ! on Booleans", () => {
    expect(evaluate("!a && b || c", scope)).toBe(true);
    expect(evaluate("!a && b || b", scope)).toBe(false);
    expect(evaluate("x > 0 && y > 1", scope)).toBe(true);
  });

  it("short-circuits && and || and evaluates only the chosen ?: branch", () => {
    expect(evaluate("b && missing", scope)).toBe(false);
    expect(evaluate("a || missing", scope)).toBe(true);
    expect(evaluate("a ? 1 : missing", scope)).toBe(1);
    expect(evaluate("b ? 1 / 0 : 2", scope)).toBe(2);
    expect(evaluationCode("a && missing", scope)).toBe("BML_EXPR_UNKNOWN_PROPERTY");
  });

  it("evaluates index and property access", () => {
    expect(evaluate("xs[0]", scope)).toBe(10);
    expect(evaluate("xs[x + 1]", scope)).toBe(30);
    expect(evaluate("xs[5]", scope)).toBeUndefined();
    expect(evaluate("p.x", scope)).toBe(4);
    expect(evaluationCode("p[0]", scope)).toBe("BML_EXPR_TYPE_MISMATCH");
    expect(evaluationCode("xs[0.5]", scope)).toBe("BML_EXPR_TYPE_MISMATCH");
  });

  it("reports non-Boolean logical operands and ?: tests", () => {
    expect(evaluationCode("x && a", scope)).toBe("BML_EXPR_TYPE_MISMATCH");
    expect(evaluationCode("!x", scope)).toBe("BML_EXPR_TYPE_MISMATCH");
    expect(evaluationCode("x ? 1 : 2", scope)).toBe("BML_EXPR_TYPE_MISMATCH");
  });

  it("reports division and remainder by zero", () => {
    expect(evaluationCode("x / 0", scope)).toBe("BML_EXPR_DIVISION_BY_ZERO");
    expect(evaluationCode("x % 0", scope)).toBe("BML_EXPR_DIVISION_BY_ZERO");
    expect(evaluationCode("x % (y - 2)", scope)).toBe("BML_EXPR_DIVISION_BY_ZERO");
  });

  it("evaluates #math built-ins like the Math service implementations", () => {
    expect(evaluate("#math.round_n(0.15, 1)")).toBe(0.2);
    expect(evaluate("#math.round_n(3.14159, 2)")).toBe(3.14);
    expect(evaluate("#math.round_n(0.1 + 0.2, 1)")).toBe(0.3);
    expect(evaluate("#math.clamp(5, 0, 3)")).toBe(3);
    expect(evaluate("#math.clamp(-1, 0, 1)")).toBe(0);
    expect(evaluate("#math.clamp(0.5, 0, 1)")).toBe(0.5);
    expect(evaluate("#math.pow(2, 10)")).toBe(1024);
    expect(evaluate("#math.sqrt(9)")).toBe(3);
  });

  it("evaluates #lists built-ins like the Lists service implementations", () => {
    expect(evaluate("#lists.concat(c ? [1] : [], [2])", scope)).toEqual([1, 2]);
    expect(evaluate("#lists.concat(b ? [1] : [], [2])", scope)).toEqual([2]);
    expect(evaluate('#lists.concat([1, 2], ["a"])')).toEqual([1, 2, "a"]);
    expect(evaluate("#lists.size([1, 2, 3])")).toBe(3);
    expect(evaluate("#lists.get([10, 20, 30], 1)")).toBe(20);
    expect(evaluate("#lists.first([10, 20, 30])")).toBe(10);
    expect(evaluate("#lists.last([10, 20, 30])")).toBe(30);
    expect(evaluate("#lists.sequence(1, 5)")).toEqual([1, 2, 3, 4, 5]);
    expect(evaluate("#lists.sequence(0, 10, 2)")).toEqual([0, 2, 4, 6, 8, 10]);
    expect(evaluate("#lists.sequence(5, 1)")).toEqual([5, 4, 3, 2, 1]);
    expect(evaluationCode("#lists.size(x)", scope)).toBe("BML_EXPR_TYPE_MISMATCH");
  });

  it("evaluates #numbers.formatDecimal like the Numbers service implementation", () => {
    expect(evaluate("#numbers.formatDecimal(0.1, 0, '.', 1)")).toBe(".1");
    expect(evaluate("#numbers.formatDecimal(3.14159, 1, '.', 2)")).toBe("3.14");
    expect(evaluate('#numbers.formatDecimal(3.14159, 1, ",", 2)')).toBe("3,14");
  });

  it("evaluates the MachineBlocks checkerboard connectors", () => {
    const connectors = `#lists.concat(
      x > 0 ? [{face: "XNeg"}] : [],
      x < columns - 1 ? [{face: "XPos"}] : [],
      y > 0 ? [{face: "YNeg"}] : [],
      y < rows - 1 ? [{face: "YPos"}] : [])`;
    expect(evaluate(connectors, { x: 0, y: 1, columns: 2, rows: 2 })).toEqual([
      { face: "XPos" },
      { face: "YNeg" },
    ]);
  });

  it("reports unknown built-ins", () => {
    expect(evaluationCode("#math.nope(1)")).toBe("BML_EXPR_UNKNOWN_BUILTIN");
  });
});

describe("interpolation profile", () => {
  it.each(["${ -x }", "${ !a }", "${ a ? b : c }", "${ xs[0] }", "${ a % 2 }", "${ a && b }"])(
    "rejects %s in interpolated text",
    (raw) => {
      const result = parseInterpolatedText(`Value ${raw}`);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.message).toBe("not allowed in interpolated text");
      }
    },
  );

  it("still rejects #lists in interpolated text", () => {
    expect(parseInterpolatedText("n = ${ #lists.size(xs) }").ok).toBe(false);
  });
});

describe("validateTypes static expression checks", () => {
  function diagnosticsFor(raw: string): { code: string; message: string }[] {
    const member: MemberDefinition = {
      kind: "property",
      name: "value",
      typeFqn: "org.blockml.bml.type.Float",
      type: { kind: "named", fqn: "org.blockml.bml.type.Float" },
      value: { kind: "expression", raw },
    };
    const document: BomDocument = {
      kind: "block",
      source: { format: "xml", filePath: "Sample.bml" },
      block: {
        name: "Sample",
        type: "com.blockml.test.expr.Sample",
        members: [member],
        subBlocks: [],
        embeddedBlocks: [],
        compositions: [],
      },
    };
    return validateTypes(document, new TypeRegistry())
      .filter((d) => d.code.startsWith("BML_EXPR"))
      .map(({ code, message }) => ({ code, message }));
  }

  it.each([
    "(x + y) % 2 == 0 ? colorA : colorB",
    "!a && b || c",
    "-(a + b)",
    "xs[0]",
    "#lists.concat(c ? [1] : [], [2])",
    "#math.round_n(0.15, 1)",
    "#math.clamp(5, 0, 3)",
    "c ? [{face: XNeg, axis: Z, gender: Female}] : []",
    "c ? 1 : x",
    "x / 0",
  ])("accepts %s", (raw) => {
    expect(diagnosticsFor(raw)).toEqual([]);
  });

  it.each([
    ["1 && a", "'&&' expects a Boolean, got number"],
    ["!\"text\"", "'!' expects a Boolean, got Text"],
    ["1 ? a : b", "'?:' condition expects a Boolean, got number"],
    ["\"a\" % 2", "'%' expects a number, got Text"],
    ["-[1]", "unary '-' expects a number, got number[]"],
    ["c ? 1 : \"a\"", "'?:' branches have incompatible types number and Text"],
    ["c ? [1] : 2", "'?:' branches have incompatible types number[] and number"],
    ["#lists.concat([1], 2)", "#lists.concat expects a list, got number"],
    ["{x: 1}[0]", "Index access expects a list, got Struct"],
    ["#lists.first(#lists.sequence(1, 3)) && a", "'&&' expects a Boolean, got number"],
    ["(c ? [1] : [])[0] && a", "'&&' expects a Boolean, got number"],
  ])("reports BML_EXPR_TYPE_MISMATCH for %s", (raw, message) => {
    expect(diagnosticsFor(raw)).toEqual([
      { code: "BML_EXPR_TYPE_MISMATCH", message: `value: ${message}` },
    ]);
  });

  it("reports literal division and remainder by zero", () => {
    expect(diagnosticsFor("1 / 0")).toEqual([
      { code: "BML_EXPR_DIVISION_BY_ZERO", message: "value: Division by zero in '/'" },
    ]);
    expect(diagnosticsFor("5 % 0")).toEqual([
      { code: "BML_EXPR_DIVISION_BY_ZERO", message: "value: Division by zero in '%'" },
    ]);
  });

  it("reports parse errors for incomplete operators", () => {
    for (const raw of ["a ? b", "a %", "&& b"]) {
      expect(diagnosticsFor(raw).map((d) => d.code)).toEqual(["BML_EXPRESSION_PARSE_ERROR"]);
    }
  });
});
