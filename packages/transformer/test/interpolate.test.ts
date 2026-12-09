import { describe, expect, it } from "vitest";
import type { BlockDefinition } from "@blockml/bom";
import {
  buildBlockEvaluationScope,
  closeMemberValue,
  containsUnescapedInterpolation,
  resolveMemberStringList,
  resolveMemberText,
} from "../src/execution/interpolate.js";

function blockWithParameters(mode: string): BlockDefinition {
  return {
    name: "T",
    type: "org.blockml.bml.transformer.workflow.ModelTransformation",
    members: [
      {
        kind: "property",
        name: "parameters",
        typeFqn: "org.blockml.bml.type.Text",
        value: {
          kind: "literal",
          value: { mode },
          typeFqn: "org.blockml.bml.type.Text",
        },
      },
    ],
  };
}

describe("transformer interpolation", () => {
  it("resolves ${} holes inside Text[] string leaves", () => {
    const scope = buildBlockEvaluationScope(blockWithParameters("validate"));
    const args = resolveMemberStringList(
      {
        kind: "literal",
        value: ["${ #this.parameters.mode }"],
        typeFqn: "org.blockml.bml.type.Text",
      },
      scope,
    );
    expect(args).toEqual(["validate"]);
  });

  it("resolves a bare expression MemberValue to text", () => {
    const scope = buildBlockEvaluationScope(blockWithParameters("oak"));
    expect(
      resolveMemberText({ kind: "expression", raw: "#this.parameters.mode" }, scope),
    ).toBe("oak");
  });

  it("closes a ResultMapping source expression against #this.parameters", () => {
    const block: BlockDefinition = {
      name: "T",
      type: "org.blockml.bml.transformer.workflow.ModelTransformation",
      members: [
        {
          kind: "property",
          name: "parameters",
          typeFqn: "org.blockml.bml.type.Text",
          value: {
            kind: "literal",
            value: { targetBlock: "com.example.model.Poem" },
            typeFqn: "org.blockml.bml.type.Text",
          },
        },
      ],
    };
    const closed = closeMemberValue(
      {
        kind: "expression",
        raw: "#strings.concat(#this.parameters.targetBlock, '.properties.title')",
      },
      buildBlockEvaluationScope(block),
    );
    expect(closed).toMatchObject({
      kind: "literal",
      value: "com.example.model.Poem.properties.title",
    });
  });

  it("closes interpolated text to a literal without leftover ${}", () => {
    const scope = buildBlockEvaluationScope(blockWithParameters("oak"));
    const closed = closeMemberValue(
      { kind: "interpolated", raw: "Write about ${ #this.parameters.mode }" },
      scope,
    );
    expect(closed).toMatchObject({
      kind: "literal",
      value: "Write about oak",
    });
    expect(String(closed.kind === "literal" ? closed.value : "")).not.toContain("${");
  });
});

describe("containsUnescapedInterpolation", () => {
  it.each([
    ["${ x }", true],
    ["prefix ${ x }", true],
    ["\\${ x }", false],
    ["$ {x}", false],
    ["plain", false],
  ])("%s → %s", (raw, expected) => {
    expect(containsUnescapedInterpolation(raw)).toBe(expected);
  });
});

describe("resolveMemberText edge cases", () => {
  const scope = buildBlockEvaluationScope(blockWithParameters("oak"));

  it("returns undefined for a missing or non-text value", () => {
    expect(resolveMemberText(undefined, scope)).toBeUndefined();
    expect(
      resolveMemberText({ kind: "literal", value: 3, typeFqn: "org.blockml.bml.type.Integer" }, scope),
    ).toBeUndefined();
  });

  it("renders an undefined expression result as empty text", () => {
    expect(
      resolveMemberText(
        { kind: "expression", raw: "#this.parameters.gone" },
        { parameters: { gone: null } },
      ),
    ).toBe("");
  });

  it("closes interpolation inside a string literal", () => {
    expect(
      resolveMemberText(
        { kind: "literal", value: "mode=${ #this.parameters.mode }", typeFqn: "org.blockml.bml.type.Text" },
        scope,
      ),
    ).toBe("mode=oak");
  });

  it("reports an unparsable expression as BML_EXPRESSION_PARSE_ERROR", () => {
    expect(() => resolveMemberText({ kind: "expression", raw: "1 +" }, scope)).toThrow(
      expect.objectContaining({ code: "BML_EXPRESSION_PARSE_ERROR" }),
    );
  });
});

describe("resolveMemberStringList edge cases", () => {
  const scope = buildBlockEvaluationScope(blockWithParameters("oak"));

  it("returns undefined for missing, address and non-string literal values", () => {
    expect(resolveMemberStringList(undefined, scope)).toBeUndefined();
    expect(
      resolveMemberStringList(
        {
          kind: "address",
          address: { raw: "./a", scheme: null, path: "./a", isAbsolute: false, isRelative: true, isExpression: false },
        },
        scope,
      ),
    ).toBeUndefined();
    expect(
      resolveMemberStringList({ kind: "literal", value: [1, 2], typeFqn: "org.blockml.bml.type.Integer" }, scope),
    ).toBeUndefined();
  });

  it("wraps interpolated text and drops empty results", () => {
    expect(
      resolveMemberStringList({ kind: "interpolated", raw: "${ #this.parameters.mode }" }, scope),
    ).toEqual(["oak"]);
    expect(resolveMemberStringList({ kind: "interpolated", raw: "" }, scope)).toEqual([]);
  });

  it("keeps string arrays from expressions and wraps scalar results", () => {
    expect(resolveMemberStringList({ kind: "expression", raw: "['a', 'b']" }, scope)).toEqual([
      "a",
      "b",
    ]);
    expect(resolveMemberStringList({ kind: "expression", raw: "#this.parameters.mode" }, scope)).toEqual([
      "oak",
    ]);
    expect(
      resolveMemberStringList(
        { kind: "expression", raw: "#this.parameters.gone" },
        { parameters: { gone: null } },
      ),
    ).toEqual([]);
  });

  it("wraps a single string literal and drops an empty one", () => {
    const text = (value: string) =>
      resolveMemberStringList({ kind: "literal", value, typeFqn: "org.blockml.bml.type.Text" }, scope);
    expect(text("one")).toEqual(["one"]);
    expect(text("")).toEqual([]);
  });
});

describe("closeMemberValue edge cases", () => {
  const scope = buildBlockEvaluationScope(blockWithParameters("oak"));
  const address = (raw: string, isExpression: boolean) => ({
    kind: "address" as const,
    address: { raw, scheme: null, path: raw, isAbsolute: false, isRelative: true, isExpression },
  });

  it("passes a static address through and rejects an expression address", () => {
    expect(closeMemberValue(address("./docs", false), scope)).toEqual(address("./docs", false));
    expect(() => closeMemberValue(address("${ x }", true), scope)).toThrow(
      expect.objectContaining({ code: "BML_EXPR_UNCLOSED" }),
    );
  });

  it.each([
    ["true", true, "org.blockml.bml.type.Boolean"],
    ["40 + 2", 42, "org.blockml.bml.type.Integer"],
    ["'text'", "text", "org.blockml.bml.type.Text"],
  ])("types the result of expression %s", (raw, value, typeFqn) => {
    expect(closeMemberValue({ kind: "expression", raw }, scope)).toEqual({
      kind: "literal",
      value,
      typeFqn,
    });
  });

  it("keeps the authored placement of the source value", () => {
    expect(
      closeMemberValue(
        { kind: "interpolated", raw: "${ #this.parameters.mode }", authoredPlacement: "element" },
        scope,
      ),
    ).toMatchObject({ value: "oak", authoredPlacement: "element" });
  });

  it("rejects interpolation that survives inside a struct literal", () => {
    expect(() =>
      closeMemberValue(
        { kind: "literal", value: { nested: ["${ x }"] }, typeFqn: "org.blockml.bml.type.Text" },
        scope,
      ),
    ).toThrow(expect.objectContaining({ code: "BML_EXPR_UNCLOSED" }));
  });
});
