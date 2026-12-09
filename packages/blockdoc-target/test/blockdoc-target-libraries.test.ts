import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RenderContext } from "@blockml/compiler";
import { TypeRegistry } from "@blockml/framework";
import { parse } from "@blockml/parser";
import { BlockDocTarget } from "../src/blockdoc-target.js";
import type { BlockDocOptions } from "../src/options.js";

const TMP = join(import.meta.dirname, ".tmp-blockdoc-libraries");
const LIB_DIR = join(TMP, "blocks/com/test/lib");
const LIBRARY = join(LIB_DIR, "Library.bml");

function block(ns: string, name: string, baseType = "core:Block", extra = ""): string {
  return [
    `<block xmlns="http://blockml.org/bml" xmlns:core="org.blockml.bml.core" xmlns:t="${ns}">`,
    `  <name>${name}</name>`,
    `  <type>t:${name}</type>`,
    `  <baseType>${baseType}</baseType>`,
    `  <is>${name} block</is>`,
    extra,
    `</block>`,
  ].join("\n");
}

function registerSource(registry: TypeRegistry, source: string, filePath: string): void {
  const parsed = parse(source, { filePath, continueOnError: true });
  registry.register(parsed.document!);
}

function context(registry: TypeRegistry, libraryPaths: string[]): RenderContext {
  return {
    session: {
      typeRegistry: registry,
      sourceFilePath: "<test>",
      outputBasePath: "doc",
      targetName: "blockdoc",
      scopeKind: "library",
      libraryPaths,
    },
    blockFqn: "",
    outputRelativePath: "",
    child: () => context(registry, libraryPaths),
  };
}

function render(registry: TypeRegistry, libraryPaths: string[], options: BlockDocOptions) {
  return new BlockDocTarget().render(
    { scope: { kind: "library" }, targetOptions: options },
    context(registry, libraryPaths),
  );
}

describe("BlockDocTarget with library sessions", () => {
  let registry: TypeRegistry;

  beforeEach(() => {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(LIB_DIR, { recursive: true });
    writeFileSync(join(TMP, "package.json"), JSON.stringify({ name: "blockdoc-libraries" }));

    const sources: Array<[string, string]> = [
      [LIBRARY, block("com.test.lib", "Library", "core:BlockLibrary")],
      [
        join(LIB_DIR, "Peer.bml"),
        block(
          "com.test.lib",
          "Peer",
          "core:Block",
          "  <subBlocks>\n    <block><name>Part</name><baseType>core:Block</baseType><is>part</is></block>\n  </subBlocks>",
        ),
      ],
    ];
    registry = new TypeRegistry();
    for (const [path, source] of sources) {
      writeFileSync(path, source);
      registerSource(registry, source, path);
    }
    registerSource(registry, block("com.other.pkg", "Outsider"), join(TMP, "Outsider.bml"));
  });

  afterEach(() => rmSync(TMP, { recursive: true, force: true }));

  it("renders sub-block pages found below their root document", () => {
    const output = render(registry, [], { outLayout: "fqn" });
    const paths = output.files.map((file) => file.path);
    expect(paths).toContain("com/test/lib/Peer.html");
    expect(paths).toContain("com/test/lib/Peer/Part.html");
    expect(output.files.find((f) => f.path === "com/test/lib/Peer/Part.html")?.content).toContain(
      "part",
    );
  });

  it("keeps only exported blocks when includeNonExported is false", () => {
    const output = render(registry, [LIBRARY], { includeNonExported: false, outLayout: "fqn" });
    const paths = output.files.map((file) => file.path);
    expect(paths).toContain("com/test/lib/Peer.html");
    expect(paths.some((path) => path.includes("Outsider"))).toBe(false);
    const search = JSON.parse(output.files.find((f) => f.path === "search-index.json")!.content) as {
      blocks: Array<{ type: string }>;
    };
    expect(search.blocks.map((entry) => entry.type)).not.toContain("com.other.pkg.Outsider");
  });

  it("emits per-library index pages in package layout", () => {
    const output = render(
      registry,
      [LIBRARY, join(TMP, "missing/Library.bml"), join(TMP, "package.json")],
      { siteMode: "perLibrary", outLayout: "package" },
    );
    const paths = output.files.map((file) => file.path);
    expect(paths).toContain("com/test/lib/all-blocks.html");
    expect(paths).toContain("com/test/lib/index.html");
    expect(paths).not.toContain("index.html");
    expect(paths).not.toContain("all-blocks.html");
    // Package layout maps every block of a package to {package}/index.html (BD2); the
    // library index is emitted after the block pages and is the file that remains.
    const libIndex = output.files.findLast((f) => f.path === "com/test/lib/index.html")!.content;
    expect(libIndex).toMatch(/<h1>com\.test\.lib \S+ BlockDoc<\/h1>/);
    expect(libIndex).toContain("Peer");
    expect(libIndex).not.toContain("Outsider");
  });

  it("emits per-library all-blocks pages and package indexes in fqn layout", () => {
    const output = render(registry, [LIBRARY], { siteMode: "perLibrary", outLayout: "fqn" });
    const paths = output.files.map((file) => file.path);
    expect(paths).toContain("com/test/lib/all-blocks.html");
    expect(paths).toEqual(
      expect.arrayContaining(["com/index.html", "com/test/index.html", "com/test/lib/index.html"]),
    );
    expect(paths).not.toContain("index.html");
  });

  it("emits a merged package-layout home without redirects", () => {
    const output = render(registry, [], { outLayout: "package" });
    const home = output.files.find((f) => f.path === "index.html");
    expect(home?.content).toContain("BlockDoc");
    expect(home?.content).not.toContain("http-equiv");
    expect(output.files.map((f) => f.path)).toContain("all-blocks.html");
  });
});
