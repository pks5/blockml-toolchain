import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseArgs, runCli } from "../src/cli.js";

const TMP = join(import.meta.dirname, ".tmp-cli-graph");

function sampleBlock(name: string, extra = "", baseType = "core:Block"): string {
  return [
    '<block xmlns="http://blockml.org/bml"',
    ' xmlns:core="org.blockml.bml.core"',
    ' xmlns:test="com.blockml.test.cligraph">',
    `  <name>${name}</name>`,
    `  <type>test:${name}</type>`,
    `  <baseType>${baseType}</baseType>`,
    "  <is>cli graph fixture</is>",
    "  <documentation>cli graph fixture</documentation>",
    extra,
    "</block>",
    "",
  ].join("\n");
}

describe("parseArgs graph", () => {
  it("maps graph uses FQN --json", () => {
    const parsed = parseArgs(["graph", "uses", "org.example.Wall", "--json"]);
    expect(parsed.command).toBe("graph");
    expect(parsed.subcommand).toBe("uses");
    expect(parsed.graphFqn).toBe("org.example.Wall");
    expect(parsed.json).toBe(true);
  });

  it("maps graph path from to --depth", () => {
    const parsed = parseArgs(["graph", "path", "org.example.Wall", "org.blockml.bml.core.Number", "--depth", "8"]);
    expect(parsed.subcommand).toBe("path");
    expect(parsed.graphFqn).toBe("org.example.Wall");
    expect(parsed.graphTo).toBe("org.blockml.bml.core.Number");
    expect(parsed.depth).toBe(8);
  });

  it("joins graph query tokens", () => {
    const parsed = parseArgs(["graph", "query", "MATCH", "(a:Block)", "RETURN", "a.fqn"]);
    expect(parsed.subcommand).toBe("query");
    expect(parsed.query).toBe("MATCH (a:Block) RETURN a.fqn");
  });

  it("maps --help and uses --depth", () => {
    const help = parseArgs(["graph", "--help"]);
    expect(help.command).toBe("graph");
    expect(help.help).toBe(true);
    const depth = parseArgs(["graph", "uses", "org.example.Wall", "--depth", "2"]);
    expect(depth.depth).toBe(2);
  });

  it("maps --origin --relation --limit", () => {
    const parsed = parseArgs([
      "graph",
      "used-by",
      "org.example.Wall",
      "--origin",
      "workspace,dependency",
      "--relation",
      "BASE_TYPE,MEMBER_TYPE",
      "--limit",
      "5",
    ]);
    expect(parsed.origin).toBe("workspace,dependency");
    expect(parsed.relation).toBe("BASE_TYPE,MEMBER_TYPE");
    expect(parsed.limit).toBe(5);
  });
});

describe("blockml graph CLI", () => {
  beforeEach(() => {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(join(TMP, "blocks"), { recursive: true });
    writeFileSync(join(TMP, "package.json"), JSON.stringify({ name: "cli-graph-fixture", private: true }));
    writeFileSync(join(TMP, "blocks/Omega.bml"), sampleBlock("Omega"));
  });

  afterEach(() => {
    rmSync(TMP, { recursive: true, force: true });
  });

  it("builds an index when missing and prints human-readable uses", async () => {
    const { code, stderr } = await runCli(["graph", "uses", "com.blockml.test.cligraph.Omega"], TMP);
    expect(code).toBe(0);
    expect(stderr).toMatch(/Graph index missing; building/);
    expect(stderr).toMatch(/BASE_TYPE/);
    expect(stderr).toMatch(/org\.blockml\.bml\.core\.Block/);
  });

  it("emits stable JSON GraphNeighbor objects", async () => {
    await runCli(["graph", "index"], TMP);
    const { code, stderr } = await runCli(["graph", "uses", "com.blockml.test.cligraph.Omega", "--json"], TMP);
    expect(code).toBe(0);
    const jsonStart = stderr.indexOf("[");
    expect(jsonStart).toBeGreaterThanOrEqual(0);
    const hits = JSON.parse(stderr.slice(jsonStart)) as Array<{
      relation: string;
      node: { fqn: string };
    }>;
    expect(hits.some((hit) => hit.relation === "BASE_TYPE" && hit.node.fqn === "org.blockml.bml.core.Block")).toBe(
      true,
    );
  });

  it("returns 2 for an unknown FQN", async () => {
    await runCli(["graph", "index"], TMP);
    const { code, stderr } = await runCli(["graph", "uses", "com.blockml.test.cligraph.Missing"], TMP);
    expect(code).toBe(2);
    expect(stderr).toMatch(/Unknown Block FQN: com\.blockml\.test\.cligraph\.Missing/);
  });

  it("returns 2 for an unknown path endpoint", async () => {
    await runCli(["graph", "index"], TMP);
    const { code, stderr } = await runCli(
      ["graph", "path", "com.blockml.test.cligraph.Omega", "com.blockml.test.cligraph.Missing"],
      TMP,
    );
    expect(code).toBe(2);
    expect(stderr).toMatch(/Unknown Block FQN: com\.blockml\.test\.cligraph\.Missing/);
  });

  it("prints graph usage and exits 0 for --help", async () => {
    const { code, stderr } = await runCli(["graph", "--help"], TMP);
    expect(code).toBe(0);
    expect(stderr).toMatch(/Usage: blockml graph/);
    expect(stderr).not.toMatch(/blockml compile/);
  });

  it("suggests a matching FQN for an unknown short name", async () => {
    await runCli(["graph", "index"], TMP);
    const { code, stderr } = await runCli(["graph", "uses", "Omega"], TMP);
    expect(code).toBe(2);
    expect(stderr).toMatch(/Unknown Block FQN: Omega/);
    expect(stderr).toMatch(/Did you mean com\.blockml\.test\.cligraph\.Omega\?/);
  });

  it("suggests the document-root FQN for a .bml path and still exits 2", async () => {
    await runCli(["graph", "index"], TMP);
    const { code, stderr } = await runCli(["graph", "uses", "blocks/Omega.bml"], TMP);
    expect(code).toBe(2);
    expect(stderr).toMatch(/Unknown Block FQN: blocks\/Omega\.bml/);
    expect(stderr).toMatch(/Did you mean com\.blockml\.test\.cligraph\.Omega\?/);
  });

  it("prints an outgoing path and no reverse path through Block", async () => {
    await runCli(["graph", "index"], TMP);
    const omega = "com.blockml.test.cligraph.Omega";
    const core = "org.blockml.bml.core.Block";
    const forward = await runCli(["graph", "path", omega, core], TMP);
    expect(forward.code).toBe(0);
    expect(forward.stderr).toMatch(/--BASE_TYPE-->/);
    const reverse = await runCli(["graph", "path", core, omega], TMP);
    expect(reverse.code).toBe(0);
    expect(reverse.stderr).toMatch(/No path\./);
  });

  it("prints a Ladybug Cypher example on graph schema", async () => {
    await runCli(["graph", "index"], TMP);
    const { code, stderr } = await runCli(["graph", "schema"], TMP);
    expect(code).toBe(0);
    expect(stderr).toMatch(/type\(\)/);
    expect(stderr).toMatch(/shortestPath\(\)/);
    expect(stderr).toMatch(/example: MATCH \(a:Block \{fqn: \$fqn\}\)/);
  });

  it("filters uses by origin, relation, and limit", async () => {
    writeFileSync(join(TMP, "blocks/Alpha.bml"), sampleBlock("Alpha", "", "test:Omega"));
    await runCli(["graph", "index"], TMP);
    const omega = "com.blockml.test.cligraph.Omega";
    const alpha = "com.blockml.test.cligraph.Alpha";

    const usedByWorkspace = await runCli(
      ["graph", "used-by", omega, "--json", "--origin", "workspace"],
      TMP,
    );
    expect(usedByWorkspace.code).toBe(0);
    const workspaceHits = JSON.parse(
      usedByWorkspace.stderr.slice(usedByWorkspace.stderr.indexOf("[")),
    ) as Array<{ node: { fqn: string }; relation: string }>;
    expect(workspaceHits.some((hit) => hit.node.fqn === alpha && hit.relation === "BASE_TYPE")).toBe(true);

    const usedByDep = await runCli(
      ["graph", "used-by", omega, "--json", "--origin", "dependency"],
      TMP,
    );
    expect(usedByDep.code).toBe(0);
    const depHits = JSON.parse(usedByDep.stderr.slice(usedByDep.stderr.indexOf("["))) as Array<{
      node: { fqn: string };
    }>;
    expect(depHits.some((hit) => hit.node.fqn === alpha)).toBe(false);

    const byRelation = await runCli(["graph", "used-by", omega, "--json", "--relation", "MEMBER_TYPE"], TMP);
    expect(byRelation.code).toBe(0);
    const relationHits = JSON.parse(byRelation.stderr.slice(byRelation.stderr.indexOf("["))) as unknown[];
    expect(relationHits).toEqual([]);

    const limited = await runCli(["graph", "used-by", omega, "--json", "--origin", "workspace", "--limit", "1"], TMP);
    expect(limited.code).toBe(0);
    const limitedHits = JSON.parse(limited.stderr.slice(limited.stderr.indexOf("["))) as unknown[];
    expect(limitedHits).toHaveLength(1);

    const bad = await runCli(["graph", "used-by", omega, "--origin", "nope"], TMP);
    expect(bad.code).toBe(2);
    expect(bad.stderr).toMatch(/Unknown origin: nope/);

    const badRelation = await runCli(["graph", "used-by", omega, "--relation", "NOPE"], TMP);
    expect(badRelation.code).toBe(2);
    expect(badRelation.stderr).toMatch(/Unknown relation: NOPE\. Use .*BASE_TYPE/);
  });
});

describe("blockml graph CLI subcommands", () => {
  const omega = "com.blockml.test.cligraph.Omega";
  const alpha = "com.blockml.test.cligraph.Alpha";

  function parseJson<T>(stderr: string): T {
    const start = stderr.search(/[[{]|null/);
    return JSON.parse(stderr.slice(start)) as T;
  }

  beforeEach(async () => {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(join(TMP, "blocks"), { recursive: true });
    writeFileSync(join(TMP, "package.json"), JSON.stringify({ name: "cli-graph-fixture", private: true }));
    writeFileSync(
      join(TMP, "blocks/Omega.bml"),
      sampleBlock(
        "Omega",
        '  <properties>\n    <label type="org.blockml.bml.type.Text" />\n  </properties>',
      ),
    );
    writeFileSync(join(TMP, "blocks/Alpha.bml"), sampleBlock("Alpha", "", "test:Omega"));
    await runCli(["graph", "index"], TMP);
  });

  afterEach(() => {
    rmSync(TMP, { recursive: true, force: true });
  });

  it.each([
    { args: [], message: /Specify a graph subcommand\./ },
    { args: ["frobnicate"], message: /Unknown graph subcommand: frobnicate\./ },
  ])("returns 2 for subcommand $args", async ({ args, message }) => {
    const { code, stderr } = await runCli(["graph", ...args], TMP);
    expect(code).toBe(2);
    expect(stderr).toMatch(message);
    expect(stderr).toMatch(/Usage: blockml graph/);
  });

  it("reports index counts as text and JSON", async () => {
    const text = await runCli(["graph", "index"], TMP);
    expect(text.code).toBe(0);
    expect(text.stderr).toMatch(/Indexed \d+ blocks, \d+ members\./);

    const json = await runCli(["graph", "index", "--json"], TMP);
    expect(json.code).toBe(0);
    const counts = parseJson<{ blocks: number; members: number }>(json.stderr);
    expect(counts.blocks).toBeGreaterThanOrEqual(2);
    expect(counts.members).toBeGreaterThanOrEqual(1);
  });

  it("announces a stale index before rebuilding", async () => {
    writeFileSync(join(TMP, "blocks/Beta.bml"), sampleBlock("Beta"));
    const { code, stderr } = await runCli(["graph", "uses", omega], TMP);
    expect(code).toBe(0);
    expect(stderr).toMatch(/Graph index stale; rebuilding/);
  });

  it("emits the schema as JSON", async () => {
    const { code, stderr } = await runCli(["graph", "schema", "--json"], TMP);
    expect(code).toBe(0);
    const schema = parseJson<{ nodes: string[]; relations: string[] }>(stderr);
    expect(schema.nodes).toContain("Block");
    expect(schema.relations).toContain("BASE_TYPE");
  });

  it("runs Cypher queries as table, JSON and empty result", async () => {
    const empty = await runCli(["graph", "query"], TMP);
    expect(empty.code).toBe(2);
    expect(empty.stderr).toMatch(/Specify a Cypher query\./);

    const cypher = `MATCH (a:Block) WHERE a.fqn = '${alpha}' RETURN a.fqn AS fqn`;
    const table = await runCli(["graph", "query", cypher], TMP);
    expect(table.code, table.stderr).toBe(0);
    expect(table.stderr).toMatch(/^fqn$/m);
    expect(table.stderr).toContain(alpha);

    const json = await runCli(["graph", "query", cypher, "--json"], TMP);
    expect(json.code).toBe(0);
    expect(parseJson<{ columns: string[] }>(json.stderr).columns).toEqual(["fqn"]);

    const none = await runCli(
      ["graph", "query", "MATCH (a:Block) WHERE a.fqn = 'nope' RETURN a.fqn"],
      TMP,
    );
    expect(none.code).toBe(0);
    expect(none.stderr).toMatch(/No rows\./);
  });

  it("requires both path endpoints and emits a JSON path", async () => {
    const missing = await runCli(["graph", "path", alpha], TMP);
    expect(missing.code).toBe(2);
    expect(missing.stderr).toMatch(/Specify from and to FQNs\./);

    const json = await runCli(["graph", "path", alpha, omega, "--json"], TMP);
    expect(json.code).toBe(0);
    const path = parseJson<{ from: { fqn: string }; hops: Array<{ relation: string }> }>(json.stderr);
    expect(path.from.fqn).toBe(alpha);
    expect(path.hops.map((hop) => hop.relation)).toEqual(["BASE_TYPE"]);

    const none = await runCli(["graph", "path", omega, alpha, "--json"], TMP);
    expect(none.code).toBe(0);
    expect(parseJson<null>(none.stderr)).toBeNull();
  });

  it("requires a block FQN for single-block subcommands", async () => {
    const { code, stderr } = await runCli(["graph", "members"], TMP);
    expect(code).toBe(2);
    expect(stderr).toMatch(/Specify a block FQN\./);
  });

  it("lists own and inherited members", async () => {
    const own = await runCli(["graph", "members", omega], TMP);
    expect(own.code).toBe(0);
    expect(own.stderr).toMatch(/label/);

    const inherited = await runCli(["graph", "members", alpha], TMP);
    expect(inherited.code).toBe(0);
    expect(inherited.stderr).toMatch(new RegExp(`label.* inheritedFrom ${omega.replace(/\./g, "\\.")}`));

    const json = await runCli(["graph", "members", alpha, "--json"], TMP);
    const members = parseJson<Array<{ inheritedFrom?: string }>>(json.stderr);
    expect(members.some((member) => member.inheritedFrom === omega)).toBe(true);
  });

  it("prints No members. for a block without members", async () => {
    writeFileSync(join(TMP, "blocks/Bare.bml"), sampleBlock("Bare"));
    const { code, stderr } = await runCli(["graph", "members", "com.blockml.test.cligraph.Bare"], TMP);
    expect(code).toBe(0);
    expect(stderr).toMatch(/No members\./);
  });

  it("walks ancestors and descendants", async () => {
    const ancestors = await runCli(["graph", "ancestors", alpha], TMP);
    expect(ancestors.code).toBe(0);
    expect(ancestors.stderr).toContain(omega);
    expect(ancestors.stderr).toMatch(/blocks\/Omega\.bml/);

    const descendants = await runCli(["graph", "descendants", omega, "--json"], TMP);
    expect(descendants.code).toBe(0);
    expect(parseJson<Array<{ fqn: string }>>(descendants.stderr).map((n) => n.fqn)).toContain(alpha);

    const leaf = await runCli(["graph", "descendants", alpha], TMP);
    expect(leaf.code).toBe(0);
    expect(leaf.stderr).toMatch(/No matches\./);
  });

  it("lists neighbors in both directions", async () => {
    const { code, stderr } = await runCli(["graph", "neighbors", omega], TMP);
    expect(code).toBe(0);
    expect(stderr).toMatch(/outgoing {2}BASE_TYPE {2}org\.blockml\.bml\.core\.Block/);
    expect(stderr).toMatch(/incoming {2}BASE_TYPE {2}com\.blockml\.test\.cligraph\.Alpha/);
  });

  it("prints No matches. when filters remove every neighbor", async () => {
    const { code, stderr } = await runCli(["graph", "used-by", alpha], TMP);
    expect(code).toBe(0);
    expect(stderr).toMatch(/No matches\./);
  });
});
