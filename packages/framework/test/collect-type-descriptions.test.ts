import { beforeAll, describe, expect, it } from "vitest";
import { join } from "node:path";
import type { BomDocument } from "@blockml/bom";
import { parse } from "@blockml/parser";
import {
  bootstrapTypeRegistry,
  classifyValueTypeKind,
  collectEnumValues,
  collectStructFields,
  collectTypeDescriptions,
  defaultBootstrapPaths,
  resolveEffectiveMembers,
  TypeRegistry,
} from "../src/index.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");

function parseDoc(source: string, filePath: string): BomDocument {
  const parsed = parse(source, { filePath, continueOnError: true });
  expect(parsed.document, parsed.diagnostics.map((d) => d.message).join("\n")).not.toBeNull();
  return parsed.document!;
}

describe("collectTypeDescriptions", () => {
  let registry: TypeRegistry;

  beforeAll(() => {
    registry = bootstrapTypeRegistry(defaultBootstrapPaths(ROOT), ROOT).registry;
  });

  it("classifies language ValueType branches", () => {
    expect(classifyValueTypeKind("org.blockml.bml.type.Integer", registry)).toBe("primitive");
    expect(classifyValueTypeKind("org.blockml.bml.type.Boolean.False", registry)).toBe("constant");
    expect(classifyValueTypeKind("org.blockml.bml.core.Block", registry)).toBe("block");
    expect(classifyValueTypeKind("org.example.Missing", registry)).toBe("unresolved");
  });

  it("returns Decimal as the primitive ground type of Decimal", () => {
    const sample = parseDoc(
      [
        '<block xmlns="http://blockml.org/bml"',
        ' xmlns:core="org.blockml.bml.core"',
        ' xmlns:type="org.blockml.bml.type"',
        ' xmlns:test="com.blockml.test.typedesc">',
        "  <type>test:FwSample</type>",
        "  <baseType>core:Block</baseType>",
        "  <is>sample</is>",
        "  <properties>",
        '    <n type="type:Decimal" />',
        "  </properties>",
        "</block>",
      ].join("\n"),
      "FwSample.bml",
    );
    registry.register(sample);
    const members = resolveEffectiveMembers(sample.block, registry);
    const hull = collectTypeDescriptions(members, registry);
    expect(hull.types["org.blockml.bml.type.Decimal"]?.primitiveType).toBe(
      "org.blockml.bml.type.Decimal",
    );
    expect(hull.truncated).toBe(false);
  });

  it("marks truncation when the type cap is hit", () => {
    const sample = parseDoc(
      [
        '<block xmlns="http://blockml.org/bml"',
        ' xmlns:core="org.blockml.bml.core"',
        ' xmlns:type="org.blockml.bml.type"',
        ' xmlns:test="com.blockml.test.typedesc">',
        "  <type>test:FwCap</type>",
        "  <baseType>core:Block</baseType>",
        "  <is>sample</is>",
        "  <properties>",
        '    <a type="type:Integer" />',
        '    <b type="type:Decimal" />',
        "  </properties>",
        "</block>",
      ].join("\n"),
      "FwCap.bml",
    );
    registry.register(sample);
    const hull = collectTypeDescriptions(resolveEffectiveMembers(sample.block, registry), registry, {
      maxTypes: 1,
    });
    expect(hull.truncated).toBe(true);
    expect(Object.keys(hull.types)).toHaveLength(1);
  });

  it("collects enum values and struct fields", () => {
    expect(collectEnumValues("org.blockml.bml.type.Integer", registry)).toBeUndefined();
    expect(collectStructFields("org.blockml.bml.type.Integer", registry)).toBeUndefined();
  });
});
