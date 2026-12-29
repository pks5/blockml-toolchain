import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { invalidateWorkspace } from "../src/workspace.js";
import {
  createMessageConnection,
  StreamMessageReader,
  StreamMessageWriter,
  type MessageConnection,
} from "vscode-jsonrpc/node.js";
import { createConnection, ProposedFeatures } from "vscode-languageserver/node.js";
import { startLanguageServer } from "../src/language-server.js";

const FIXTURE_ROOT = join(import.meta.dirname, "fixtures/workspace-scan");
const LSPTEST_DIR = join(FIXTURE_ROOT, "blocks/org/blockml/bml/lsptest");
const GOOD_PATH = join(LSPTEST_DIR, "Good.bml");
const GOOD_URI = pathToFileURL(GOOD_PATH).href;
const GOOD_TEXT = readFileSync(GOOD_PATH, "utf8");
const CORE_PACKAGE = join(import.meta.dirname, "..", "..", "..", "node_modules/@blockml/core");
const INIT_ROOT = join(tmpdir(), "blockml-lsp-init-before-install");

interface LspDiagnostic {
  code?: string | number;
  message: string;
}

interface Session {
  client: MessageConnection;
  diagnostics: Map<string, LspDiagnostic[]>;
  modelChanges: Array<{ uris: string[] | null }>;
  logs: string[];
  registrations: unknown[];
  waitFor<T>(probe: () => T | undefined, timeoutMs?: number): Promise<T>;
  initialize(capabilities?: object, root?: string): Promise<{ capabilities: Record<string, unknown> }>;
  open(uri: string, text: string): void;
}

let active: Session | undefined;

function startSession(): Session {
  const clientToServer = new PassThrough();
  const serverToClient = new PassThrough();

  const server = createConnection(
    ProposedFeatures.all,
    new StreamMessageReader(clientToServer),
    new StreamMessageWriter(serverToClient),
  );
  startLanguageServer(server);
  server.listen();

  const client = createMessageConnection(
    new StreamMessageReader(serverToClient),
    new StreamMessageWriter(clientToServer),
  );
  const diagnostics = new Map<string, LspDiagnostic[]>();
  const logs: string[] = [];
  const registrations: unknown[] = [];
  const modelChanges: Array<{ uris: string[] | null }> = [];
  client.onNotification("blockml/modelChanged", (params: { uris: string[] | null }) => {
    modelChanges.push(params);
  });
  client.onNotification(
    "textDocument/publishDiagnostics",
    (params: { uri: string; diagnostics: LspDiagnostic[] }) => {
      diagnostics.set(params.uri, params.diagnostics);
    },
  );
  client.onNotification("window/logMessage", (params: { message: string }) => {
    logs.push(params.message);
  });
  client.onRequest("client/registerCapability", (params: unknown) => {
    registrations.push(params);
    return null;
  });
  client.listen();

  const session: Session = {
    client,
    diagnostics,
    modelChanges,
    logs,
    registrations,
    async waitFor(probe, timeoutMs = 8000) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const value = probe();
        if (value !== undefined) {
          return value;
        }
        if (Date.now() > deadline) {
          throw new Error("Timed out waiting for language server");
        }
        await new Promise((r) => setTimeout(r, 25));
      }
    },
    async initialize(capabilities = {}, root = FIXTURE_ROOT) {
      const result = await client.sendRequest("initialize", {
        processId: null,
        rootUri: pathToFileURL(root).href,
        capabilities,
      });
      await client.sendNotification("initialized", {});
      return result as { capabilities: Record<string, unknown> };
    },
    open(uri, text) {
      void client.sendNotification("textDocument/didOpen", {
        textDocument: { uri, languageId: "bml", version: 1, text },
      });
    },
  };
  active = session;
  return session;
}

afterEach(async () => {
  if (active) {
    await active.client.sendRequest("shutdown");
    active.client.dispose();
    active = undefined;
  }
  invalidateWorkspace(INIT_ROOT);
  rmSync(INIT_ROOT, { recursive: true, force: true });
});

function codesOf(diagnostics: LspDiagnostic[] | undefined): Array<string | number | undefined> {
  return (diagnostics ?? []).map((d) => d.code);
}

describe("language server over JSON-RPC", () => {
  it("advertises its capabilities on initialize", async () => {
    const session = startSession();
    const { capabilities } = await session.initialize();
    expect(capabilities).toMatchObject({
      textDocumentSync: 1,
      documentFormattingProvider: true,
      hoverProvider: true,
      documentSymbolProvider: true,
      definitionProvider: true,
      referencesProvider: true,
      semanticTokensProvider: { full: true, range: false },
      experimental: { blockml: { blockInfo: 1, blockModel: 3, findTypes: 1 } },
    });
    await session.waitFor(() =>
      session.logs.find((m) => m.includes("does not support dynamic file watchers")),
    );
  });

  it("registers file watchers when the client supports dynamic registration", async () => {
    const session = startSession();
    await session.initialize({
      workspace: { didChangeWatchedFiles: { dynamicRegistration: true } },
    });
    const registration = await session.waitFor(() => session.registrations[0]);
    const payload = JSON.stringify(registration);
    expect(payload).toContain("workspace/didChangeWatchedFiles");
    expect(payload).toContain("**/*.bml");
    expect(payload).toContain("**/package.json");
    expect(payload).toContain("**/package-lock.json");
    expect(payload).not.toContain("**/node_modules/**");
  });

  it("publishes diagnostics for project files in the idle workspace pass", async () => {
    const session = startSession();
    await session.initialize();
    const broken = pathToFileURL(join(LSPTEST_DIR, "BrokenValidate.bml")).href;
    const unparsable = pathToFileURL(join(LSPTEST_DIR, "BrokenParse.bml")).href;
    await session.waitFor(() => (session.diagnostics.has(GOOD_URI) ? true : undefined));
    expect(session.diagnostics.get(GOOD_URI)).toEqual([]);
    expect(session.diagnostics.get(broken)?.length).toBeGreaterThan(0);
    expect(session.diagnostics.get(unparsable)?.length).toBeGreaterThan(0);
  });

  it("validates an open buffer immediately and again after an edit", async () => {
    const session = startSession();
    await session.initialize();
    session.open(GOOD_URI, GOOD_TEXT);
    await session.waitFor(() => session.diagnostics.get(GOOD_URI));
    expect(session.diagnostics.get(GOOD_URI)).toEqual([]);

    const broken = GOOD_TEXT.replace("core:Block", "lsptest:NoSuchBase");
    void session.client.sendNotification("textDocument/didChange", {
      textDocument: { uri: GOOD_URI, version: 2 },
      contentChanges: [{ text: broken }],
    });
    const after = await session.waitFor(() => {
      const current = session.diagnostics.get(GOOD_URI);
      return current?.length ? current : undefined;
    });
    expect(codesOf(after).length).toBeGreaterThan(0);

    void session.client.sendNotification("textDocument/didClose", {
      textDocument: { uri: GOOD_URI, version: 2 },
    });
    const symbols = await session.client.sendRequest("textDocument/documentSymbol", {
      textDocument: { uri: GOOD_URI },
    });
    expect(symbols).toBeNull();
  });

  it("answers editor requests for an open document", async () => {
    const session = startSession();
    await session.initialize();
    session.open(GOOD_URI, GOOD_TEXT);
    await session.waitFor(() => session.diagnostics.get(GOOD_URI));

    const lines = GOOD_TEXT.split("\n");
    const line = lines.findIndex((l) => l.trim() === "core:Block");
    const position = { line, character: lines[line]!.indexOf("core:Block") + 6 };
    const textDocument = { uri: GOOD_URI };

    const symbols = (await session.client.sendRequest("textDocument/documentSymbol", {
      textDocument,
    })) as Array<{ name: string }>;
    expect(symbols[0]?.name).toContain("Good");

    const hover = (await session.client.sendRequest("textDocument/hover", {
      textDocument,
      position,
    })) as { contents: { value: string } } | null;
    expect(hover?.contents.value).toContain("Block");

    const definition = (await session.client.sendRequest("textDocument/definition", {
      textDocument,
      position,
    })) as Array<{ targetUri: string }> | null;
    expect(definition?.[0]?.targetUri).toMatch(/\/core\/Block\.bml$/);

    const references = await session.client.sendRequest("textDocument/references", {
      textDocument,
      position,
      context: { includeDeclaration: true },
    });
    expect(Array.isArray(references)).toBe(true);

    const tokens = (await session.client.sendRequest("textDocument/semanticTokens/full", {
      textDocument,
    })) as { data: number[] };
    expect(tokens.data.length).toBeGreaterThan(0);

    const edits = await session.client.sendRequest("textDocument/formatting", {
      textDocument,
      options: { tabSize: 2, insertSpaces: true },
    });
    expect(Array.isArray(edits)).toBe(true);
  });

  it("returns empty results for documents that are not open", async () => {
    const session = startSession();
    await session.initialize();
    const textDocument = { uri: pathToFileURL(join(LSPTEST_DIR, "Missing.bml")).href };
    const position = { line: 0, character: 0 };

    expect(await session.client.sendRequest("textDocument/hover", { textDocument, position })).toBeNull();
    expect(
      await session.client.sendRequest("textDocument/definition", { textDocument, position }),
    ).toBeNull();
    expect(
      await session.client.sendRequest("textDocument/references", {
        textDocument,
        position,
        context: { includeDeclaration: false },
      }),
    ).toBeNull();
    expect(
      await session.client.sendRequest("textDocument/formatting", {
        textDocument,
        options: { tabSize: 2, insertSpaces: true },
      }),
    ).toBeNull();
    expect(
      await session.client.sendRequest("textDocument/semanticTokens/full", { textDocument }),
    ).toEqual({ data: [] });
  });

  it("re-validates open documents when a watched model file changes", async () => {
    const session = startSession();
    await session.initialize({
      workspace: { didChangeWatchedFiles: { dynamicRegistration: true } },
    });
    session.open(GOOD_URI, GOOD_TEXT);
    await session.waitFor(() => session.diagnostics.get(GOOD_URI));
    session.diagnostics.delete(GOOD_URI);

    void session.client.sendNotification("workspace/didChangeWatchedFiles", {
      changes: [{ uri: GOOD_URI, type: 2 }],
    });
    expect(await session.waitFor(() => session.diagnostics.get(GOOD_URI))).toEqual([]);
    expect(await session.waitFor(() => session.modelChanges[0])).toEqual({ uris: null });
  });

  it("rebuilds diagnostics after package-lock.json appears following npm install", async () => {
    rmSync(INIT_ROOT, { recursive: true, force: true });
    mkdirSync(join(INIT_ROOT, "blocks/com/acme/bml"), { recursive: true });
    writeFileSync(
      join(INIT_ROOT, "package.json"),
      JSON.stringify({
        name: "acme",
        dependencies: { "@blockml/core": "^1.4.7" },
        blockml: { library: "./blocks/com/acme/bml/Library.bml" },
      }),
    );
    writeFileSync(
      join(INIT_ROOT, "blocks/com/acme/bml/Library.bml"),
      `<acme:Library xmlns="http://blockml.org/bml"
  xmlns:acme="com.acme.bml"
  xmlns:blockml="org.blockml.bml"
  xmlns:core="org.blockml.bml.core">

  <baseType>
    core:BlockLibrary
  </baseType>
  <is>
    The com.acme.bml project library catalog
  </is>
  <aggregations>
    <readMe override="true">
      <composition>
        <acme:README />
      </composition>
    </readMe>
    <dependencies override="true">
      <composition>
        <blockml:Library />
      </composition>
    </dependencies>
  </aggregations>
</acme:Library>
`,
    );
    const readmePath = join(INIT_ROOT, "blocks/com/acme/bml/README.bml");
    const readmeText = `<acme:README xmlns="http://blockml.org/bml"
  xmlns:acme="com.acme.bml"
  xmlns:core="org.blockml.bml.core">

  <baseType>
    core:ReadMe
  </baseType>
  <is>
    Reading entry for the com.acme.bml project library
  </is>
</acme:README>
`;
    writeFileSync(readmePath, readmeText);
    const readmeUri = pathToFileURL(readmePath).href;

    const session = startSession();
    await session.initialize(
      { workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } },
      INIT_ROOT,
    );
    session.open(readmeUri, readmeText);
    const before = await session.waitFor(() => {
      const current = session.diagnostics.get(readmeUri);
      return current?.length ? current : undefined;
    });
    expect(codesOf(before)).toContain("BML_UNKNOWN_BASE_TYPE");

    mkdirSync(join(INIT_ROOT, "node_modules/@blockml"), { recursive: true });
    symlinkSync(CORE_PACKAGE, join(INIT_ROOT, "node_modules/@blockml/core"));
    writeFileSync(join(INIT_ROOT, "package-lock.json"), "{}\n");
    session.diagnostics.delete(readmeUri);

    void session.client.sendNotification("workspace/didChangeWatchedFiles", {
      changes: [
        {
          uri: pathToFileURL(join(INIT_ROOT, "node_modules/@blockml/core/package.json")).href,
          type: 1,
        },
      ],
    });
    await new Promise((r) => setTimeout(r, 700));
    expect(session.modelChanges).toEqual([]);
    expect(session.diagnostics.get(readmeUri)).toBeUndefined();

    void session.client.sendNotification("workspace/didChangeWatchedFiles", {
      changes: [{ uri: pathToFileURL(join(INIT_ROOT, "package-lock.json")).href, type: 1 }],
    });
    expect(await session.waitFor(() => session.diagnostics.get(readmeUri))).toEqual([]);
    expect(await session.waitFor(() => session.modelChanges[0])).toEqual({ uris: null });
  });

  it("answers blockml/blockInfo and blockml/blockModel for a file that is not open", async () => {
    const session = startSession();
    await session.initialize();
    const uri = pathToFileURL(join(LSPTEST_DIR, "BrokenValidate.bml")).href;

    const info = (await session.client.sendRequest("blockml/blockInfo", {
      textDocument: { uri },
    })) as { status: string; version: number | null; fqn?: string; baseTypeChain: string[] };
    expect(info).toMatchObject({
      uri,
      version: null,
      status: "ok",
      fqn: "org.blockml.bml.lsptest.BrokenValidate",
      baseTypeChain: ["org.blockml.bml.core.Block"],
    });

    const model = (await session.client.sendRequest("blockml/blockModel", {
      textDocument: { uri },
    })) as {
      status: string;
      document?: { block: { type: string } };
      effectiveMembers?: unknown[];
      diagnostics: LspDiagnostic[];
    };
    expect(model.status).toBe("ok");
    expect(model.document?.block.type).toBe("org.blockml.bml.lsptest.BrokenValidate");
    expect(model.effectiveMembers?.length).toBeGreaterThan(0);
    expect(model.diagnostics.length).toBeGreaterThan(0);

    const lean = (await session.client.sendRequest("blockml/blockModel", {
      textDocument: { uri },
      includeEffectiveMembers: false,
    })) as { effectiveMembers?: unknown[] };
    expect(lean.effectiveMembers).toBeUndefined();

    const unparsable = (await session.client.sendRequest("blockml/blockModel", {
      textDocument: { uri: pathToFileURL(join(LSPTEST_DIR, "BrokenParse.bml")).href },
    })) as { status: string; diagnostics: LspDiagnostic[] };
    expect(unparsable.status).toBe("parseError");
    expect(unparsable.diagnostics.length).toBeGreaterThan(0);

    const missing = await session.client.sendRequest("blockml/blockInfo", {
      textDocument: { uri: pathToFileURL(join(LSPTEST_DIR, "Missing.bml")).href },
    });
    expect(missing).toMatchObject({ status: "notABlock", version: null, baseTypeChain: [] });
  });

  it("answers blockml/blockInfo from the open buffer, including untitled documents", async () => {
    const session = startSession();
    await session.initialize();
    session.open(GOOD_URI, GOOD_TEXT.replace("core:Block", "core:Capability"));

    const info = (await session.client.sendRequest("blockml/blockInfo", {
      textDocument: { uri: GOOD_URI },
    })) as { version: number | null; baseTypeChain: string[] };
    expect(info.version).toBe(1);
    expect(info.baseTypeChain).toEqual([
      "org.blockml.bml.core.Capability",
      "org.blockml.bml.core.Block",
    ]);

    const untitled = "untitled:Untitled-1";
    session.open(untitled, GOOD_TEXT.replace(/Good/g, "Scratch"));
    expect(
      await session.client.sendRequest("blockml/blockInfo", { textDocument: { uri: untitled } }),
    ).toMatchObject({ uri: untitled, version: 1, status: "ok", fqn: "org.blockml.bml.lsptest.Scratch" });

    expect(
      await session.client.sendRequest("blockml/blockInfo", {
        textDocument: { uri: "untitled:Closed-2" },
      }),
    ).toMatchObject({ status: "notABlock", version: null });
  });

  it("answers blockml/findTypes and includeResolvedPresets on blockml/blockModel", async () => {
    const session = startSession();
    await session.initialize();
    const hits = (await session.client.sendRequest("blockml/findTypes", {
      baseType: "org.blockml.bml.core.Block",
    })) as Array<{ fqn: string; uri: string }>;
    expect(Array.isArray(hits)).toBe(true);
    expect(hits.some((hit) => hit.fqn === "org.blockml.bml.lsptest.Good")).toBe(true);
    expect(hits.every((hit) => hit.uri.startsWith("file:"))).toBe(true);

    const model = (await session.client.sendRequest("blockml/blockModel", {
      textDocument: { uri: GOOD_URI },
      includeResolvedPresets: true,
    })) as { resolvedPresets?: Record<string, unknown> };
    expect(model.resolvedPresets).toEqual({});
  });
});
