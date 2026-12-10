import { describe, expect, it } from "vitest";
import type { BlockDefinition, BomDocument, Diagnostic } from "@blockml/bom";
import { parse } from "@blockml/parser";
import { TypeRegistry, validateInstances } from "../src/index.js";

function typeDoc(name: string, type: string): BomDocument {
  const block: BlockDefinition = {
    name,
    type,
    members: [],
    subBlocks: [],
    embeddedBlocks: [],
    compositions: [],
  };
  return { kind: "block", source: { format: "xml", filePath: `${name}.bml` }, block };
}

function parseSample(body: string): BomDocument {
  const source = [
    '<block xmlns="http://blockml.org/bml"',
    ' xmlns:bml="org.blockml.bml.annotation.BmlAnnotation"',
    ' xmlns:core="org.blockml.bml.core"',
    ' xmlns:type="org.blockml.bml.type"',
    ' xmlns:test="com.blockml.test.cardinality">',
    "  <name>Sample</name>",
    "  <type>test:Sample</type>",
    "  <baseType>core:Block</baseType>",
    "  <is>sample</is>",
    body,
    "</block>",
  ].join("\n");
  const result = parse(source, { filePath: "cardinality.bml", continueOnError: true });
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return result.document!;
}

function cardinalityDiags(document: BomDocument): Diagnostic[] {
  const registry = new TypeRegistry();
  registry.register(typeDoc("Block", "org.blockml.bml.core.Block"));
  registry.register(typeDoc("InstanceReference", "org.blockml.bml.type.InstanceReference"));
  registry.register(document);
  return validateInstances(document, registry).filter(
    (d) => d.code === "BML_CARDINALITY_VIOLATION",
  );
}

/** Sample declaring `linked` and `parts` with the same multiplicity, plus a `host` instance. */
function sampleWithHost(multiplicity: string, hostAttributes: string, hostBody: string[] = []) {
  return parseSample(
    [
      "  <associations>",
      `    <linked type="type:InstanceReference(core:Block)${multiplicity}" />`,
      "  </associations>",
      "  <aggregations>",
      `    <parts type="core:Block${multiplicity}" />`,
      '    <children type="core:Block[]">',
      "      <composition>",
      '        <core:Block bml:id="a" />',
      '        <core:Block bml:id="b" />',
      '        <core:Block bml:id="c" />',
      '        <core:Block bml:id="d" />',
      ...(hostBody.length > 0
        ? [
            `        <test:Sample bml:id="host" ${hostAttributes}>`,
            ...hostBody.map((line) => `          ${line}`),
            "        </test:Sample>",
          ]
        : [`        <test:Sample bml:id="host" ${hostAttributes} />`]),
      "      </composition>",
      "    </children>",
      "  </aggregations>",
    ].join("\n"),
  );
}

const IDS = ["a", "b", "c", "d"];

function associationSample(multiplicity: string, count: number): BomDocument {
  const tokens = IDS.slice(0, count).map((id) => `'${id}'`).join(", ");
  return sampleWithHost(multiplicity, `linked="[${tokens}]"`);
}

function aggregationSample(multiplicity: string, count: number): BomDocument {
  return sampleWithHost(multiplicity, "", [
    "<parts>",
    ...Array.from({ length: count }, () => "  <core:Block />"),
    "</parts>",
  ]);
}

const MULTIPLICITIES: [string, number, number][] = [
  ["", 0, 1],
  ["[]", 0, Infinity],
  ["[0..1]", 0, 1],
  ["[1]", 1, 1],
  ["[1..1]", 1, 1],
  ["[1..n]", 1, Infinity],
  ["[2..3]", 2, 3],
];

describe("BML_CARDINALITY_VIOLATION — associations and aggregations share one rule", () => {
  const cases = MULTIPLICITIES.flatMap(([multiplicity, min, max]) =>
    [1, 2, 3, 4].map((count) => [multiplicity, count, count < min || count > max] as const),
  );

  it.each(cases)("type%s with %i occurrence(s) → violation=%s", (multiplicity, count, violates) => {
    const association = cardinalityDiags(associationSample(multiplicity, count));
    const aggregation = cardinalityDiags(aggregationSample(multiplicity, count));
    expect(association.length > 0).toBe(violates);
    expect(aggregation.length > 0).toBe(violates);
  });

  it.each([
    ["[1..1]", true],
    ["[1..n]", true],
    ["[]", false],
    ["", false],
  ])("counts an empty association list against type%s (violation=%s)", (multiplicity, violates) => {
    expect(cardinalityDiags(associationSample(multiplicity, 0)).length > 0).toBe(violates);
  });

  it.each([
    ["[1]", 1],
    ["[1..1]", 1],
    ["[1..n]", 2],
    ["[2..3]", 2],
  ])("accepts required association multiplicity type%s with %i token(s)", (multiplicity, count) => {
    expect(cardinalityDiags(associationSample(multiplicity, count))).toEqual([]);
  });
});

describe("BML_CARDINALITY_VIOLATION — associations", () => {
  it("names the member, token count, and multiplicity", () => {
    const diags = cardinalityDiags(associationSample("[1..1]", 2));
    expect(diags).toHaveLength(1);
    expect(diags[0]!.message).toBe(
      "association linked has 2 InstanceReference token(s); type multiplicity is 1..1",
    );
    expect(diags[0]!.severity).toBe("error");
  });

  it("treats a single token as one occurrence", () => {
    expect(cardinalityDiags(sampleWithHost("[1..1]", 'linked="a"'))).toEqual([]);
    expect(cardinalityDiags(sampleWithHost("[2..3]", 'linked="a"'))).toHaveLength(1);
  });

  it("counts repeated association tags item-wise", () => {
    const diags = cardinalityDiags(
      sampleWithHost("[1..1]", "", ["<linked>a</linked>", "<linked>b</linked>"]),
    );
    expect(diags.map((d) => d.message)).toEqual([
      "association linked has 2 InstanceReference token(s); type multiplicity is 1..1",
    ]);
  });

  it("does not count expression values", () => {
    expect(cardinalityDiags(sampleWithHost("[2..3]", 'linked="${ @model.links }"'))).toEqual([]);
  });

  it("does not count an association that is not authored", () => {
    expect(cardinalityDiags(sampleWithHost("[1..1]", ""))).toEqual([]);
  });
});

describe("BML_CARDINALITY_VIOLATION — aggregations", () => {
  it("names the member, child count, and multiplicity", () => {
    const diags = cardinalityDiags(aggregationSample("[1..1]", 2));
    expect(diags.map((d) => d.message)).toEqual([
      "aggregation parts has 2 child Block instance(s); type multiplicity is 1..1",
    ]);
  });

  it("counts children inside bml:container", () => {
    const diags = cardinalityDiags(
      sampleWithHost("[0..1]", "", [
        "<parts>",
        "  <bml:container>",
        "    <core:Block />",
        "    <core:Block />",
        "  </bml:container>",
        "</parts>",
      ]),
    );
    expect(diags).toHaveLength(1);
  });

  it("treats bml:each children as unbounded", () => {
    const each = (multiplicity: string) =>
      cardinalityDiags(
        sampleWithHost(multiplicity, "", [
          "<parts>",
          '  <core:Block bml:id="row" bml:each="item : items" />',
          "</parts>",
        ]),
      );
    expect(each("[1..1]")).toEqual([]);
    expect(each("[2..3]")).toEqual([]);
  });

  it("treats bml:if children as optional", () => {
    const parts = (multiplicity: string, children: string[]) =>
      cardinalityDiags(sampleWithHost(multiplicity, "", ["<parts>", ...children, "</parts>"]));
    const conditional = ['  <core:Block bml:if="${ flag }" />', "  <core:Block />"];
    expect(parts("[1..1]", conditional)).toEqual([]);
    expect(parts("[2..3]", conditional)).toEqual([]);
    expect(parts("[1..1]", ["  <core:Block />", "  <core:Block />"])).toHaveLength(1);
    expect(
      parts("[2..3]", ['  <core:Block bml:if="${ flag }" />', '  <core:Block bml:unless="${ flag }" />']),
    ).toEqual([]);
    expect(
      parts("[2..3]", [
        "  <core:Block />",
        "  <core:Block />",
        "  <core:Block />",
        '  <core:Block bml:if="${ flag }" />',
      ]),
    ).toEqual([]);
  });

  it("checks aggregation fills on the Block definition", () => {
    const document = parseSample(
      [
        "  <aggregations>",
        '    <parts type="core:Block[1..1]">',
        "      <composition>",
        "        <core:Block />",
        "        <core:Block />",
        "      </composition>",
        "    </parts>",
        "  </aggregations>",
      ].join("\n"),
    );
    expect(cardinalityDiags(document).map((d) => d.message)).toEqual([
      "aggregation parts has 2 child Block instance(s); type multiplicity is 1..1",
    ]);
  });

  it("does not count an aggregation that is not authored", () => {
    expect(cardinalityDiags(sampleWithHost("[1..1]", ""))).toEqual([]);
  });
});
