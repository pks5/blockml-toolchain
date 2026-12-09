import { describe, expect, it } from "vitest";
import type { Diagnostic } from "@blockml/bom";
import { parse } from "@blockml/parser";
import { validateConstraints } from "../src/index.js";
import { TypeRegistry } from "../src/registry/type-registry.js";

const FILE = "/virtual/com/blockml/test/constraints/RuleFixture.bml";

function fixture(body: string): string {
  return `<test:RuleFixture xmlns="http://blockml.org/bml"
  xmlns:cap="org.blockml.bml.capability"
  xmlns:constraint="org.blockml.bml.constraint"
  xmlns:core="org.blockml.bml.core"
  xmlns:lang="org.blockml.bml.language"
  xmlns:type="org.blockml.bml.type"
  xmlns:validation="org.blockml.bml.validation"
  xmlns:test="com.blockml.test.constraints">

  <baseType>
    core:Block
  </baseType>
  <is>
    A constraint rule fixture
  </is>
  <version>
    1.0.0
  </version>
${body}
</test:RuleFixture>
`;
}

function property(type: string, constraint: string, value?: string, attrs = ""): string {
  return `  <properties>
    <field type="${type}"${attrs}>
      <constraints>
        ${constraint}
      </constraints>${value === undefined ? "" : `\n      <value>${value}</value>`}
    </field>
  </properties>`;
}

function check(body: string): Diagnostic[] {
  const parsed = parse(fixture(body), { filePath: FILE });
  expect(parsed.success, JSON.stringify(parsed.diagnostics)).toBe(true);
  const registry = new TypeRegistry();
  registry.register(parsed.document!);
  return validateConstraints(parsed.document!, registry);
}

function codes(diagnostics: Diagnostic[]): string[] {
  return diagnostics.map((d) => d.code);
}

describe("validateConstraints — value constraint rules", () => {
  it.each([
    {
      rule: "Max",
      body: property("type:Integer", `<constraint:Max value="10" validation="validation:Error" />`, "11"),
      message: "Value 11 is greater than maximum 10",
    },
    {
      rule: "MinLength",
      body: property("type:Text", `<constraint:MinLength value="5" validation="validation:Error" />`, "abc"),
      message: "String length 3 is less than minimum 5",
    },
    {
      rule: "MaxLength",
      body: property("type:Text", `<constraint:MaxLength value="2" validation="validation:Error" />`, "abc"),
      message: "String length 3 is greater than maximum 2",
    },
    {
      rule: "Pattern",
      body: property("type:Text", `<constraint:Pattern value="^[a-z]+$" validation="validation:Error" />`, "Abc1"),
      message: "Value does not match pattern ^[a-z]+$",
    },
  ])("reports a $rule violation", ({ body, message }) => {
    const diagnostics = check(body);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      severity: "error",
      code: "BML_CONSTRAINT_VIOLATION",
      message,
      source: { file: FILE },
    });
  });

  it.each([
    {
      rule: "Max",
      body: property("type:Integer", `<constraint:Max value="10" validation="validation:Error" />`, "10"),
    },
    {
      rule: "MinLength",
      body: property("type:Text", `<constraint:MinLength value="3" validation="validation:Error" />`, "abc"),
    },
    {
      rule: "MaxLength",
      body: property("type:Text", `<constraint:MaxLength value="3" validation="validation:Error" />`, "abc"),
    },
    {
      rule: "Pattern",
      body: property("type:Text", `<constraint:Pattern value="^[a-z]+$" validation="validation:Error" />`, "abc"),
    },
  ])("accepts a value that satisfies $rule at the boundary", ({ body }) => {
    expect(check(body)).toEqual([]);
  });

  it("skips Pattern evaluation when the regex is invalid", () => {
    const body = property(
      "type:Text",
      `<constraint:Pattern value="([a-z" validation="validation:Error" />`,
      "abc",
    );
    expect(check(body)).toEqual([]);
  });

  it("does not enforce a violated rule without validation metadata", () => {
    const body = property("type:Integer", `<constraint:Max value="10" />`, "11");
    expect(check(body)).toEqual([]);
  });
});

describe("validateConstraints — validation severity", () => {
  it.each([
    { validation: "validation:Error", severity: "error", code: "BML_CONSTRAINT_VIOLATION" },
    { validation: "validation:Warning", severity: "warning", code: "BML_CONSTRAINT_WARNING" },
    { validation: "validation:Information", severity: "info", code: "BML_CONSTRAINT_INFORMATION" },
  ])("maps $validation to $code", ({ validation, severity, code }) => {
    const body = property("type:Integer", `<constraint:Max value="1" validation="${validation}" />`, "2");
    const diagnostics = check(body);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ severity, code });
  });
});

describe("validateConstraints — member and block rules", () => {
  it("reports MustBeReadOnly on a writable property", () => {
    const body = property("type:Text", `<constraint:MustBeReadOnly validation="validation:Error" />`, "x");
    const diagnostics = check(body);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "BML_CONSTRAINT_VIOLATION",
      message: "Property field must be readOnly",
    });
  });

  it("reports RequiresMember when the block lacks the member", () => {
    const diagnostics = check(`  <constraints>
    <constraint:RequiresMember name="height" validation="validation:Error" />
  </constraints>
  <properties>
    <width type="type:Integer">
      <value>10</value>
    </width>
  </properties>`);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "BML_CONSTRAINT_VIOLATION",
      message: "RequiresMember: missing member height",
    });
  });

  it("reports RequiresImplementation on a capability without implementation", () => {
    const diagnostics = check(`  <capabilities>
    <render type="cap:Transformation">
      <constraints>
        <constraint:RequiresImplementation validation="validation:Error" />
      </constraints>
    </render>
  </capabilities>`);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "BML_CONSTRAINT_VIOLATION",
      message: "Capability render requires implementation",
    });
  });

  it("reports AllowedChildType for a child of another type", () => {
    const diagnostics = check(`  <aggregations>
    <children type="core:Block[]">
      <constraints>
        <constraint:AllowedChildType type="type:Text" validation="validation:Error" />
      </constraints>
      <composition>
        <core:Block />
      </composition>
    </children>
  </aggregations>`);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ code: "BML_CONSTRAINT_VIOLATION" });
    expect(diagnostics[0]?.message).toMatch(
      /^Child type org\.blockml\.bml\.core\.Block is not allowed/,
    );
  });

  // Known bug: the type argument stays a QName ("core:Block") and is compared to the child FQN.
  it.fails("accepts AllowedChildType when the child matches", () => {
    const diagnostics = check(`  <aggregations>
    <children type="core:Block[]">
      <constraints>
        <constraint:AllowedChildType type="core:Block" validation="validation:Error" />
      </constraints>
      <composition>
        <core:Block />
      </composition>
    </children>
  </aggregations>`);
    expect(diagnostics).toEqual([]);
  });
});

describe("validateConstraints — placement diagnostics", () => {
  it("reports an unknown constraint type on a block", () => {
    const diagnostics = check(`  <constraints>
    <core:Block />
  </constraints>`);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "BML_CONSTRAINT_UNKNOWN",
      message: "Unknown constraint type: org.blockml.bml.core.Block",
    });
  });

  it("reports an unknown constraint type on a member", () => {
    const diagnostics = check(property("type:Integer", `<core:Block />`, "1"));
    expect(codes(diagnostics)).toEqual(["BML_CONSTRAINT_UNKNOWN"]);
  });

  // Known bug: core models MinItems/MaxItems as ValueConstraints on collection properties,
  // the validator classifies them as AggregationConstraints.
  it.fails.each(["MinItems", "MaxItems"])("accepts %s on a collection property", (rule) => {
    const body = property(
      "type:Text[]",
      `<constraint:${rule} value="1" validation="validation:Error" />`,
    );
    expect(codes(check(body))).not.toContain("BML_CONSTRAINT_TARGET_MISMATCH");
  });

  it("reports a value constraint placed on a block", () => {
    const diagnostics = check(`  <constraints>
    <constraint:Min value="1" validation="validation:Error" />
  </constraints>`);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: "BML_CONSTRAINT_TARGET_MISMATCH",
      message: "ValueConstraint not allowed on block",
    });
  });
});
