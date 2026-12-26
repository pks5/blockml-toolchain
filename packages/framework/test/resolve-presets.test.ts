import { describe, expect, it } from "vitest";
import type { BlockInstance, CompositionNode, LiteralValue, MemberValue } from "@blockml/bom";
import { parse } from "@blockml/parser";
import { resolvePresets } from "../src/index.js";

function literal(value: unknown): LiteralValue {
  return { kind: "literal", value, typeFqn: "org.blockml.bml.type.Text" };
}

function instance(
  id: string,
  members: Record<string, MemberValue>,
): BlockInstance {
  return { typeFqn: "test:Brick", id: literal(id), memberValues: members };
}

function compositionInstances(children: CompositionNode[]): BlockInstance[] {
  return children.flatMap((node) =>
    node.kind === "blockInstance" ? [node.instance] : compositionInstances(node.children),
  );
}

describe("resolvePresets", () => {
  it("merges basePresets in order, later base wins, own literals win last", () => {
    const result = resolvePresets([
      instance("brick_1x1", {
        name: literal("Brick 1x1"),
        size: literal({ x: 1, y: 1, z: 3 }),
      }),
      instance("color_red", {
        name: literal("Red"),
        baseColor: literal("#D65745"),
      }),
      instance("brick_1x1_red", {
        name: literal("Brick 1x1 Red"),
        basePresets: literal(["brick_1x1", "color_red"]),
      }),
    ]);

    expect(result.diagnostics).toEqual([]);
    const merged = result.presets.find((preset) => preset.id === "brick_1x1_red");
    expect(merged).toEqual({
      id: "brick_1x1_red",
      name: "Brick 1x1 Red",
      values: {
        name: "Brick 1x1 Red",
        size: { x: 1, y: 1, z: 3 },
        baseColor: "#D65745",
      },
    });
    expect(merged?.values).not.toHaveProperty("basePresets");
  });

  it("lets a later base override an earlier one on the same property", () => {
    const result = resolvePresets([
      instance("first", { baseColor: literal("#111111"), size: literal({ x: 1, y: 1, z: 1 }) }),
      instance("second", { baseColor: literal("#222222") }),
      instance("child", { basePresets: literal(["first", "second"]) }),
    ]);
    expect(result.presets.find((preset) => preset.id === "child")?.values).toEqual({
      size: { x: 1, y: 1, z: 1 },
      baseColor: "#222222",
    });
  });

  it("records expressions as unresolved and keeps authored JSON literals", () => {
    const result = resolvePresets([
      instance("base", { size: literal({ x: 2, y: 4, z: 3 }) }),
      instance("derived", {
        basePresets: literal("base"),
        size: { kind: "expression", raw: "size" },
        text: literal("MB"),
      }),
    ]);
    const derived = result.presets.find((preset) => preset.id === "derived");
    expect(derived?.values).toEqual({ text: "MB" });
    expect(derived?.unresolved).toEqual([{ property: "size", reason: "expression ${size}" }]);
  });

  it("emits BML_PRESET_CYCLE when basePresets form a cycle", () => {
    const result = resolvePresets(
      [
        instance("a", { basePresets: literal("b"), name: literal("A") }),
        instance("b", { basePresets: literal("a"), name: literal("B") }),
      ],
      { file: "/tmp/Cycle.bml" },
    );
    expect(result.diagnostics.map((d) => d.code)).toContain("BML_PRESET_CYCLE");
    expect(result.diagnostics[0]?.source.file).toBe("/tmp/Cycle.bml");
    expect(result.presets).toHaveLength(2);
  });

  it("reads authored repeated basePresets tags from memberValues, not BlockInstance.basePresets", () => {
    const source = [
      '<block xmlns="http://blockml.org/bml"',
      ' xmlns:bml="org.blockml.bml.annotation.BmlAnnotation"',
      ' xmlns:core="org.blockml.bml.core"',
      ' xmlns:test="com.blockml.test.presets">',
      "  <type>test:Catalog</type>",
      "  <baseType>core:Block</baseType>",
      "  <is>catalog fixture</is>",
      "  <aggregations>",
      "    <presets>",
      "      <composition>",
      '        <core:Block bml:id="brick_1x1" name="Brick 1x1" size="{x:1,y:1,z:3}" />',
      '        <core:Block bml:id="color_red" name="Red" baseColor="#D65745" />',
      '        <core:Block bml:id="brick_1x1_red" name="Brick 1x1 Red">',
      "          <basePresets>brick_1x1</basePresets>",
      "          <basePresets>color_red</basePresets>",
      "        </core:Block>",
      '        <core:Block bml:id="brick_1x1_red_text" name="Brick 1x1 Red MB" basePresets="brick_1x1_red" text="MB" />',
      "      </composition>",
      "    </presets>",
      "  </aggregations>",
      "</block>",
    ].join("\n");
    const parsed = parse(source, { filePath: "/tmp/Catalog.bml", continueOnError: true });
    expect(parsed.document).not.toBeNull();
    const presetsMember = parsed.document!.block.members.find((member) => member.name === "presets");
    expect(presetsMember?.kind).toBe("aggregation");
    const instances = compositionInstances(
      presetsMember && presetsMember.kind === "aggregation"
        ? (presetsMember.composition?.children ?? [])
        : [],
    );
    const red = instances.find(
      (entry) => entry.id?.kind === "literal" && entry.id.value === "brick_1x1_red",
    );
    expect(red?.basePresets).toBeUndefined();
    expect(red?.memberValues.basePresets).toMatchObject({
      kind: "literal",
      value: ["brick_1x1", "color_red"],
    });

    const result = resolvePresets(instances, { file: "/tmp/Catalog.bml" });
    expect(result.diagnostics).toEqual([]);
    expect(result.presets.find((preset) => preset.id === "brick_1x1_red")).toEqual({
      id: "brick_1x1_red",
      name: "Brick 1x1 Red",
      values: {
        name: "Brick 1x1 Red",
        size: { x: 1, y: 1, z: 3 },
        baseColor: "#D65745",
      },
    });
    expect(result.presets.find((preset) => preset.id === "brick_1x1_red_text")?.values).toMatchObject({
      name: "Brick 1x1 Red MB",
      size: { x: 1, y: 1, z: 3 },
      baseColor: "#D65745",
      text: "MB",
    });
  });
});
