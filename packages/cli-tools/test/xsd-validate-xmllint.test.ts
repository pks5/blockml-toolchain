import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const xmllint = vi.hoisted(() => ({
  available: true,
  failure: undefined as { stderr?: string; stdout?: string } | undefined,
  calls: [] as string[][],
}));

vi.mock("node:module", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:module")>()),
  createRequire: () => () => {
    throw new Error("Cannot find module 'libxmljs2'");
  },
}));

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  execFileSync: (command: string, args: string[]) => {
    xmllint.calls.push([command, ...args]);
    if (!xmllint.available) {
      throw new Error("spawnSync xmllint ENOENT");
    }
    if (args[0] === "--noout" && xmllint.failure) {
      throw Object.assign(new Error("Command failed"), xmllint.failure);
    }
    return "";
  },
}));

const { validateFilesAgainstXsd } = await import("../src/xsd-validate.js");

const TMP = join(import.meta.dirname, ".tmp-xsd-xmllint");
const SCHEMA = join(TMP, "schemas/bml.xsd");
const FILE = join(TMP, "src/Doc.bml");

describe("validateFilesAgainstXsd with xmllint fallback", () => {
  beforeEach(() => {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(join(TMP, "schemas"), { recursive: true });
    mkdirSync(join(TMP, "src"), { recursive: true });
    writeFileSync(SCHEMA, "<xs:schema/>");
    writeFileSync(FILE, "<block/>");
    xmllint.available = true;
    xmllint.failure = undefined;
    xmllint.calls = [];
  });

  afterEach(() => rmSync(TMP, { recursive: true, force: true }));

  it("warns when neither libxmljs2 nor xmllint is available", () => {
    xmllint.available = false;
    expect(validateFilesAgainstXsd([FILE], TMP)).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "BML_XSD_SCHEMAS_MISSING",
        message: expect.stringMatching(/XSD validation engine unavailable/),
        source: expect.objectContaining({ file: SCHEMA }),
      }),
    ]);
  });

  it("runs xmllint against the resolved schema and accepts a clean exit", () => {
    expect(validateFilesAgainstXsd([FILE], TMP)).toEqual([]);
    expect(xmllint.calls).toEqual([
      ["xmllint", "--version"],
      ["xmllint", "--noout", "--schema", SCHEMA, FILE],
    ]);
  });

  it("maps xmllint error lines to diagnostics and drops the summary line", () => {
    xmllint.failure = {
      stderr: [
        `${FILE}:3: element title: Schemas validity error : Element 'title': This element is not expected.`,
        "unparsed xmllint note",
        `${FILE} fails to validate`,
      ].join("\n"),
    };
    expect(validateFilesAgainstXsd([FILE], TMP)).toEqual([
      expect.objectContaining({
        code: "BML_XSD_VALIDATION_ERROR",
        message:
          "element title: Schemas validity error : Element 'title': This element is not expected.",
        source: { file: FILE, line: 3, column: 1 },
      }),
      expect.objectContaining({
        message: "unparsed xmllint note",
        source: { file: FILE, line: 1, column: 1 },
      }),
    ]);
  });

  it.each([
    { name: "no output", failure: {} },
    { name: "only the summary line", failure: { stderr: `${FILE} fails to validate` } },
    { name: "only stdout whitespace", failure: { stdout: "  \n" } },
  ])("reports a generic failure for $name", ({ failure }) => {
    xmllint.failure = failure;
    expect(validateFilesAgainstXsd([FILE], TMP)).toEqual([
      expect.objectContaining({
        severity: "error",
        code: "BML_XSD_VALIDATION_ERROR",
        message: "Document failed XSD validation",
        source: { file: FILE, line: 1, column: 1 },
      }),
    ]);
  });
});
