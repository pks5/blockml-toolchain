import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  parseCatalogUriEntries,
  resolveBmlSchemaPath,
  validateFilesAgainstXsd,
} from "../src/xsd-validate.js";

const TMP = join(import.meta.dirname, ".tmp-xsd-libxml");
const BML_NS = "http://blockml.org/bml";

const MINI_XSD = `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"
  targetNamespace="${BML_NS}" xmlns="${BML_NS}" elementFormDefault="qualified">
  <xs:element name="block">
    <xs:complexType>
      <xs:sequence>
        <xs:element name="name" type="xs:string"/>
      </xs:sequence>
    </xs:complexType>
  </xs:element>
</xs:schema>
`;

function catalog(uri: string, name = BML_NS): string {
  return `<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog">
  <uri name="${name}" uri="${uri}"/>
</catalog>`;
}

function write(rel: string, contents: string): string {
  const path = join(TMP, rel);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, contents, "utf8");
  return path;
}

describe("parseCatalogUriEntries", () => {
  it("reads name/uri pairs in any attribute order and skips incomplete entries", () => {
    const entries = parseCatalogUriEntries(`<catalog>
  <uri name="a" uri="./a.xsd"/>
  <uri uri="./b.xsd" name="b"></uri>
  <uri name="no-uri"/>
  <uri uri="./no-name.xsd"/>
  <uriSuffix name="c" uri="./c.xsd"/>
</catalog>`);
    expect([...entries]).toEqual([
      ["a", "./a.xsd"],
      ["b", "./b.xsd"],
    ]);
  });
});

describe("resolveBmlSchemaPath", () => {
  beforeEach(() => rmSync(TMP, { recursive: true, force: true }));
  afterEach(() => rmSync(TMP, { recursive: true, force: true }));

  it("prefers the catalog entry for the BML namespace", () => {
    const xsd = write("custom/bml.xsd", MINI_XSD);
    write("schemas/bml.xsd", MINI_XSD);
    write("catalog.xml", catalog("./custom/bml.xsd"));
    expect(resolveBmlSchemaPath(TMP)).toBe(xsd);
  });

  it("falls back to schemas/bml.xsd when the catalog target is missing", () => {
    const fallback = write("schemas/bml.xsd", MINI_XSD);
    write("catalog.xml", catalog("./custom/bml.xsd"));
    expect(resolveBmlSchemaPath(TMP)).toBe(fallback);
  });

  it("falls back to schemas/bml.xsd when the catalog has no BML entry", () => {
    const fallback = write("schemas/bml.xsd", MINI_XSD);
    write("catalog.xml", catalog("./other.xsd", "urn:other"));
    expect(resolveBmlSchemaPath(TMP)).toBe(fallback);
  });

  it("returns null without catalog and fallback schema", () => {
    mkdirSync(TMP, { recursive: true });
    expect(resolveBmlSchemaPath(TMP)).toBeNull();
  });
});

describe("validateFilesAgainstXsd with libxmljs2", () => {
  beforeEach(() => {
    rmSync(TMP, { recursive: true, force: true });
    write("schemas/bml.xsd", MINI_XSD);
  });
  afterEach(() => rmSync(TMP, { recursive: true, force: true }));

  it("accepts a valid document given by a relative path", () => {
    write("src/Good.bml", `<block xmlns="${BML_NS}"><name>Good</name></block>`);
    expect(validateFilesAgainstXsd(["src/Good.bml"], TMP)).toEqual([]);
  });

  it("reports schema violations with file and line", () => {
    const file = write(
      "src/Bad.bml",
      `<block xmlns="${BML_NS}">\n  <title>Bad</title>\n</block>`,
    );
    const diagnostics = validateFilesAgainstXsd([file, file], TMP);
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics.every((d) => d.code === "BML_XSD_VALIDATION_ERROR")).toBe(true);
    expect(diagnostics[0]).toMatchObject({
      severity: "error",
      source: { file, line: 2 },
    });
    expect(new Set(diagnostics.map((d) => d.message)).size).toBe(diagnostics.length);
  });

  it("reports malformed XML", () => {
    const file = write("src/Broken.bml", `<block xmlns="${BML_NS}"><name>`);
    expect(validateFilesAgainstXsd([file], TMP)).toEqual([
      expect.objectContaining({
        code: "BML_XSD_VALIDATION_ERROR",
        message: expect.stringMatching(/^Malformed XML for XSD validation: /),
      }),
    ]);
  });

  it("reports a path that cannot be read as a file", () => {
    mkdirSync(join(TMP, "src/Dir.bml"), { recursive: true });
    expect(validateFilesAgainstXsd(["src/Dir.bml"], TMP)).toEqual([
      expect.objectContaining({
        code: "BML_XSD_VALIDATION_ERROR",
        message: expect.stringMatching(/^Cannot read file for XSD validation: /),
      }),
    ]);
  });

  it("skips files that do not exist", () => {
    expect(validateFilesAgainstXsd(["src/Missing.bml"], TMP)).toEqual([]);
  });

  it("warns and skips when the schema itself is malformed", () => {
    const schema = write("schemas/bml.xsd", "<xs:schema");
    write("src/Good.bml", `<block xmlns="${BML_NS}"><name>Good</name></block>`);
    expect(validateFilesAgainstXsd(["src/Good.bml"], TMP)).toEqual([
      expect.objectContaining({
        severity: "warning",
        code: "BML_XSD_SCHEMAS_MISSING",
        message: expect.stringMatching(/^Failed to load XSD schema: /),
        source: expect.objectContaining({ file: schema }),
      }),
    ]);
  });
});
