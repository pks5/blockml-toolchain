import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TransformError } from "../src/execution/errors.js";
import { loadRunningExecution } from "../src/execution/load-running.js";
import type { StartedExecution } from "../src/execution/start.js";
import {
  EXECUTION_ID,
  fixtureTempDir,
  historyExecutionXml,
  LIBRARY,
  writeProject,
} from "./fixture.js";

const TMP = fixtureTempDir("load-running-test");
const RUNNING_DIR = "blocks/com/example/model/_meta/transform/running";

function runningFqn(name: string): string {
  return `${LIBRARY}._meta.transform.running.${name}`;
}

function started(name: string, overrides: Partial<StartedExecution> = {}): StartedExecution {
  return {
    executionId: EXECUTION_ID,
    libraryFqn: LIBRARY,
    runningFqn: runningFqn(name),
    ...overrides,
  } as StartedExecution;
}

function writeRunning(name: string, executionId = EXECUTION_ID): void {
  writeProject(TMP, {
    [join(RUNNING_DIR, `${name}.bml`)]: historyExecutionXml({
      name,
      stage: "running",
      executionId,
      sequence: 1,
    }),
  });
}

describe("loadRunningExecution", () => {
  beforeEach(() => {
    rmSync(TMP, { recursive: true, force: true });
  });

  afterEach(() => {
    rmSync(TMP, { recursive: true, force: true });
  });

  it("loads the running execution by its FQN", () => {
    writeRunning("Run_1");
    const { document } = loadRunningExecution(TMP, started("Run_1"));
    expect(document.block.name).toBe("Run_1");
  });

  it("falls back to the executionId when the running FQN moved", () => {
    writeRunning("Run_Renamed");
    const { document } = loadRunningExecution(TMP, started("Run_1"));
    expect(document.block.name).toBe("Run_Renamed");
  });

  it("does not match a running execution with another executionId", () => {
    writeRunning("Run_Other", "00000000-0000-4000-8000-000000000000");
    expect(() => loadRunningExecution(TMP, started("Run_1"))).toThrow(TransformError);
    expect(() => loadRunningExecution(TMP, started("Run_1"))).toThrow(
      `Running ModelTransformation ${runningFqn("Run_1")} was not found`,
    );
  });

  it("does not search by executionId when none is known", () => {
    writeRunning("Run_Renamed");
    expect(() => loadRunningExecution(TMP, started("Run_1", { executionId: "" }))).toThrow(
      /was not found/,
    );
  });

  it("ignores running executions of another library", () => {
    writeRunning("Run_Renamed");
    expect(() =>
      loadRunningExecution(TMP, started("Run_1", { libraryFqn: "com.example.other" })),
    ).toThrow(/was not found/);
  });
});
