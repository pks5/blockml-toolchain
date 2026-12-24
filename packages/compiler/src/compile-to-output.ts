import type { BomDocument, Diagnostic, DiagnosticOrigin } from "@blockml/bom";
import {
  bootstrapTypeRegistry,
  defaultBootstrapPaths,
  TypeRegistry,
} from "@blockml/framework";
import { compileBmlToBom, validateRegistryDocuments } from "./compile-bml-to-bom.js";
import { buildRenderSession, createRenderContext } from "./render-context.js";
import { resolveScope, scopeAccepts } from "./scope.js";
import { getTarget } from "./target-registry.js";
import type {
  CompileBomOptions,
  CompileInput,
  CompileOptions,
  CompileRequest,
  CompilerResult,
  RenderOutput,
  RenderTarget,
  ResolvedScope,
  ScopeConfigHints,
} from "./types.js";

/** Sets origin on diagnostics that do not carry one yet. */
function withOrigin(diagnostics: Diagnostic[], origin: DiagnosticOrigin): Diagnostic[] {
  return diagnostics.map((d) => (d.origin ? d : { ...d, origin }));
}

function bootstrapForScope(
  resolved: NonNullable<ReturnType<typeof resolveScope>["resolved"]>,
  options: CompileOptions,
): { registry: TypeRegistry; diagnostics: Diagnostic[] } {
  const rootDir = options.rootDir ?? process.cwd();

  if (
    options.typeRegistry &&
    (resolved.kind === "library" || resolved.kind === "corpus")
  ) {
    return { registry: options.typeRegistry, diagnostics: [] };
  }

  if (resolved.kind === "document" && resolved.document) {
    const registry = options.typeRegistry ?? new TypeRegistry();
    const bomResult = compileBmlToBom(resolved.document, {
      ...options,
      typeRegistry: registry,
    });
    if (bomResult.output?.block.type) {
      registry.register(bomResult.output);
    }
    return { registry, diagnostics: withOrigin(bomResult.diagnostics, "validate") };
  }

  const bootstrap =
    resolved.kind === "library" && resolved.libraries
      ? bootstrapTypeRegistry({
          libraryPaths: resolved.libraries,
          paths: defaultBootstrapPaths(rootDir),
          rootDir,
        })
      : bootstrapTypeRegistry({
          paths: resolved.roots ?? [],
          rootDir,
        });
  return {
    registry: bootstrap.registry,
    diagnostics: withOrigin(bootstrap.diagnostics, "bootstrap"),
  };
}

function diagnostic(
  code: string,
  message: string,
  file: string,
): Diagnostic {
  return {
    severity: "error",
    code,
    message,
    source: { file, line: 1, column: 1 },
    origin: "cli",
  };
}

function renderWithTarget(
  target: RenderTarget,
  request: CompileRequest,
  sessionOptions: Parameters<typeof buildRenderSession>[0],
  priorDiagnostics: Diagnostic[],
): CompilerResult<RenderOutput> {
  const diagnostics = [...priorDiagnostics];

  if (target.validateRequest) {
    diagnostics.push(...withOrigin(target.validateRequest(request), "target"));
  }

  const session = buildRenderSession(sessionOptions);
  const ctx = createRenderContext(session);
  const output = target.render(request, ctx);
  if (output.diagnostics) {
    diagnostics.push(...withOrigin(output.diagnostics, "target"));
  }

  const success = !diagnostics.some((d) => d.severity === "error");
  return { output, diagnostics, success };
}

function sessionOptionsFromResolved(
  resolved: ResolvedScope,
  registry: TypeRegistry,
  targetName: string,
  options: CompileOptions,
): Parameters<typeof buildRenderSession>[0] {
  const sessionOptions: Parameters<typeof buildRenderSession>[0] = {
    typeRegistry: registry,
    targetName,
    scopeKind: resolved.kind,
  };
  if (options.outputBasePath !== undefined) {
    sessionOptions.outputBasePath = options.outputBasePath;
  }
  if (options.rootDir !== undefined) {
    sessionOptions.rootDir = options.rootDir;
  }
  if (resolved.document?.filePath !== undefined) {
    sessionOptions.sourceFilePath = resolved.document.filePath;
  }
  if (resolved.libraries !== undefined) {
    sessionOptions.libraryPaths = resolved.libraries;
  }
  if (resolved.roots !== undefined) {
    sessionOptions.corpusRoots = resolved.roots;
  }
  return sessionOptions;
}

export function compileBomToOutput(
  document: BomDocument,
  targetName: string,
  options: CompileBomOptions,
): CompilerResult<RenderOutput> {
  const fileHint =
    document.source?.filePath ?? options.rootDir ?? "<memory>";

  if (!options.typeRegistry) {
    return {
      output: null,
      diagnostics: [
        diagnostic(
          "BML_MISSING_TYPE_REGISTRY",
          "compileBomToOutput requires options.typeRegistry",
          fileHint,
        ),
      ],
      success: false,
    };
  }

  const target = getTarget(targetName);
  if (!target) {
    return {
      output: null,
      diagnostics: [
        diagnostic(
          "BML_UNKNOWN_TARGET",
          `Unknown render target: ${targetName}`,
          fileHint,
        ),
      ],
      success: false,
    };
  }

  if (!scopeAccepts("document", target.accepts)) {
    return {
      output: null,
      diagnostics: [
        diagnostic(
          "BML_TARGET_SCOPE_MISMATCH",
          `Target "${targetName}" does not accept scope kind "document"`,
          fileHint,
        ),
      ],
      success: false,
    };
  }

  const registry = options.typeRegistry;
  const sourceFilePath = document.source?.filePath ?? "<memory>";
  const diagnostics: Diagnostic[] = withOrigin(
    validateRegistryDocuments(registry, [sourceFilePath]).diagnostics,
    "validate",
  );

  const request: CompileRequest = { scope: { kind: "document" } };
  if (options.targetOptions !== undefined) {
    request.targetOptions = options.targetOptions;
  }

  const sessionOptions: Parameters<typeof buildRenderSession>[0] = {
    typeRegistry: registry,
    targetName,
    scopeKind: "document",
    sourceFilePath,
  };
  if (options.outputBasePath !== undefined) {
    sessionOptions.outputBasePath = options.outputBasePath;
  }
  if (options.rootDir !== undefined) {
    sessionOptions.rootDir = options.rootDir;
  }

  return renderWithTarget(target, request, sessionOptions, diagnostics);
}

export function compileBmlToOutput(
  input: CompileInput,
  targetName: string,
  options: CompileOptions = {},
): CompilerResult<RenderOutput> {
  return compileToOutput(
    { scope: { kind: "document", document: input } },
    targetName,
    options,
  );
}

export function compileToOutput(
  request: CompileRequest,
  targetName: string,
  options: CompileOptions = {},
  configHints: ScopeConfigHints = {},
): CompilerResult<RenderOutput> {
  const diagnostics: Diagnostic[] = [];
  const target = getTarget(targetName);
  const configFile = configHints.rootDir ?? "<config>";

  if (!target) {
    return {
      output: null,
      diagnostics: [
        diagnostic(
          "BML_UNKNOWN_TARGET",
          `Unknown render target: ${targetName}`,
          configFile,
        ),
      ],
      success: false,
    };
  }

  const scopeHints: ScopeConfigHints = {};
  const hintRoot = options.rootDir ?? configHints.rootDir;
  if (hintRoot !== undefined) {
    scopeHints.rootDir = hintRoot;
  }
  if (configHints.libraries !== undefined) {
    scopeHints.libraries = configHints.libraries;
  }
  if (configHints.roots !== undefined) {
    scopeHints.roots = configHints.roots;
  }

  const { resolved, diagnostics: scopeDiagnostics } = resolveScope(
    request.scope,
    scopeHints,
  );
  diagnostics.push(...withOrigin(scopeDiagnostics, "cli"));

  if (!resolved) {
    return { output: null, diagnostics, success: false };
  }

  if (!scopeAccepts(resolved.kind, target.accepts)) {
    diagnostics.push(
      diagnostic(
        "BML_TARGET_SCOPE_MISMATCH",
        `Target "${targetName}" does not accept scope kind "${resolved.kind}"`,
        scopeHints.rootDir ?? "<config>",
      ),
    );
    return { output: null, diagnostics, success: false };
  }

  const { registry, diagnostics: bootstrapDiagnostics } = bootstrapForScope(
    resolved,
    options,
  );
  diagnostics.push(...bootstrapDiagnostics);

  // Stage-2 validation is reported via blockml validate; BlockDoc control gate renders
  // the corpus for structural review without failing on semantic validation gaps.
  if (resolved.kind === "document" && resolved.document) {
    diagnostics.push(
      ...withOrigin(
        validateRegistryDocuments(registry, [resolved.document.filePath]).diagnostics,
        "validate",
      ),
    );
  }

  return renderWithTarget(
    target,
    request,
    sessionOptionsFromResolved(resolved, registry, targetName, options),
    diagnostics,
  );
}
