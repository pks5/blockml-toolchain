import { describe, expect, it } from "vitest";
import { parse } from "../src/parse.js";

function members(body: string) {
  const source = [
    '<block xmlns="http://blockml.org/bml"',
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
  expect(result.document).not.toBeNull();
  return result.document!.block.members;
}

describe("association cardinality", () => {
  it.each([
    ["", "0..1"],
    ["[]", "0..n"],
    ["[0..1]", "0..1"],
    ["[0..n]", "0..n"],
    ["[1]", "1..1"],
    ["[1..1]", "1..1"],
    ["[1..n]", "1..n"],
  ])("infers %s as %s like an aggregation", (multiplicity, cardinality) => {
    const parsed = members(
      [
        "  <aggregations>",
        `    <parts type="core:Block${multiplicity}" />`,
        "  </aggregations>",
        "  <associations>",
        `    <linked type="type:InstanceReference(core:Block)${multiplicity}" />`,
        "  </associations>",
      ].join("\n"),
    );
    const association = parsed.find((m) => m.name === "linked");
    const aggregation = parsed.find((m) => m.name === "parts");
    expect(association).toMatchObject({ kind: "association", cardinality });
    if (multiplicity !== "") {
      expect(aggregation).toMatchObject({ kind: "aggregation", cardinality });
    }
  });
});
