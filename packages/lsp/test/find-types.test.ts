import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "@blockml/parser";
import { blockModelFor, createWorkspace, findTypesFor } from "../src/index.js";
import { workspaceWithOpenDocument, type WorkspaceState } from "../src/workspace.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const NS = "com.blockml.test.findtypes";

function blockSource(
  name: string,
  options: { baseType?: string; abstract?: boolean } = {},
): string {
  const lines = [
    '<block xmlns="http://blockml.org/bml"',
    ' xmlns:core="org.blockml.bml.core"',
    ` xmlns:test="${NS}">`,
    `  <type>test:${name}</type>`,
  ];
  if (options.baseType) {
    lines.push(`  <baseType>${options.baseType}</baseType>`);
  }
  lines.push(`  <is>${name} fixture</is>`);
  if (options.abstract) {
    lines.push("  <abstract>true</abstract>");
  }
  lines.push("</block>");
  return lines.join("\n");
}

function catalogSource(name: string, target: string, abstract = false): string {
  return [
    '<block xmlns="http://blockml.org/bml"',
    ` xmlns:test="${NS}">`,
    `  <type>test:${name}</type>`,
    `  <baseType>test:CatalogBase(test:${target})</baseType>`,
    `  <is>${name} fixture</is>`,
    ...(abstract ? ["  <abstract>true</abstract>"] : []),
    "</block>",
  ].join("\n");
}

function withBlocks(workspace: WorkspaceState, sources: Record<string, string>): WorkspaceState {
  let scoped = workspace;
  for (const [name, source] of Object.entries(sources)) {
    const parsed = parse(source, { filePath: `/tmp/${name}.bml`, continueOnError: true });
    expect(parsed.document, `${name} parses`).not.toBeNull();
    scoped = workspaceWithOpenDocument(scoped, parsed.document!);
  }
  return scoped;
}

function catalogWorkspace(): WorkspaceState {
  return withBlocks(createWorkspace(ROOT), {
    Brick: blockSource("Brick", { baseType: "core:Block" }),
    Other: blockSource("Other", { baseType: "core:Block" }),
    CatalogBase: [
      '<block xmlns="http://blockml.org/bml"',
      ' xmlns:core="org.blockml.bml.core"',
      ` xmlns:test="${NS}">`,
      "  <type>test:CatalogBase</type>",
      "  <baseType>core:Block</baseType>",
      "  <is>catalog base</is>",
      "  <abstract>true</abstract>",
      "  <genericTypes>",
      '    <T baseType="core:Block" />',
      "  </genericTypes>",
      "</block>",
    ].join("\n"),
    BrickCatalog: catalogSource("BrickCatalog", "Brick"),
    OtherCatalog: catalogSource("OtherCatalog", "Other"),
    AbstractBrickCatalog: catalogSource("AbstractBrickCatalog", "Brick", true),
  });
}

describe("findTypesFor", () => {
  it("returns concrete types whose first type argument matches", () => {
    const hits = findTypesFor(catalogWorkspace(), {
      baseType: `${NS}.CatalogBase`,
      typeArgument: `${NS}.Brick`,
    });
    expect(hits.map((hit) => hit.fqn)).toEqual([`${NS}.BrickCatalog`]);
    expect(hits[0]?.uri).toBe(pathToFileURL("/tmp/BrickCatalog.bml").href);
  });

  it("returns every concrete catalog when typeArgument is omitted", () => {
    const hits = findTypesFor(catalogWorkspace(), { baseType: `${NS}.CatalogBase` });
    expect(hits.map((hit) => hit.fqn)).toEqual([`${NS}.BrickCatalog`, `${NS}.OtherCatalog`]);
  });

  it("returns node_modules uris that blockModelFor can load", () => {
    const workspace = createWorkspace(ROOT);
    const hits = findTypesFor(workspace, { baseType: "org.blockml.bml.core.Documentation" });
    const fromPackage = hits.find((hit) => hit.uri.includes("/node_modules/"));
    expect(fromPackage, "a Documentation subtype from an installed library").toBeDefined();
    expect(fromPackage!.uri.startsWith("file:")).toBe(true);

    const filePath = fileURLToPath(fromPackage!.uri);
    const text = readFileSync(filePath, "utf8");
    const model = blockModelFor(text, filePath, workspace, { uri: fromPackage!.uri });
    expect(model.status).toBe("ok");
    expect(model.info.fqn).toBe(fromPackage!.fqn);
  });
});
