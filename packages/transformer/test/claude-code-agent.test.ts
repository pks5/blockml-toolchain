import { mkdirSync, rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ClaudeCodeAgent,
  composeAgentPrompt,
  runClaudeProcess,
} from "../src/agent/claude-code-agent.js";
import { CLAUDE_EXECUTE_PERMISSIONS } from "../src/agent/claude-permissions.js";
import { fixtureTempDir } from "./fixture.js";

const TMP = fixtureTempDir("claude-agent");

const CLOSED_TASK = [
  "<org.blockml.bml.transformer.workflow.InstructionTask>",
  "  <instructions>Write about oak</instructions>",
  "</org.blockml.bml.transformer.workflow.InstructionTask>",
].join("\n");

const DEFAULT_META = "Execute Task.run on this closed instance:";

describe("composeAgentPrompt", () => {
  it("prepends a non-empty metaPrompt to the closed snippet", () => {
    expect(composeAgentPrompt(DEFAULT_META, CLOSED_TASK)).toBe(
      `${DEFAULT_META}\n\n${CLOSED_TASK}`,
    );
  });

  it("returns only the snippet when metaPrompt is empty", () => {
    expect(composeAgentPrompt("", CLOSED_TASK)).toBe(CLOSED_TASK);
    expect(composeAgentPrompt("   ", CLOSED_TASK)).toBe(CLOSED_TASK);
    expect(composeAgentPrompt(undefined, CLOSED_TASK)).toBe(CLOSED_TASK);
  });
});

describe("ClaudeCodeAgent", () => {
  beforeEach(() => {
    rmSync(TMP, { recursive: true, force: true });
    mkdirSync(TMP, { recursive: true });
  });

  afterEach(() => {
    rmSync(TMP, { recursive: true, force: true });
  });

  it("passes metaPrompt plus the closed Task snippet and no system-prompt injection", async () => {
    let captured: {
      command: string;
      args: string[];
      cwd: string;
      live?: boolean;
    } | undefined;
    const agent = new ClaudeCodeAgent({
      runProcess: async (request) => {
        captured = request;
        return { exitCode: 0, stdout: "ok", stderr: "" };
      },
    });
    const result = await agent.execute({
      workspaceRoot: TMP,
      taskSnippet: CLOSED_TASK,
      metaPrompt: DEFAULT_META,
    });
    expect(result).toEqual({ success: true, stdout: "ok", stderr: "" });
    expect(captured?.cwd).toBe(TMP);
    expect(captured?.command).toBe("claude");
    expect(captured?.args).toContain("-p");
    expect(captured?.args).not.toContain("--append-system-prompt");
    expect(captured?.args).not.toContain("--bare");
    const prompt = captured?.args.find((arg, i) => captured?.args[i - 1] === "-p");
    expect(prompt).toBe(`${DEFAULT_META}\n\n${CLOSED_TASK}`);
    expect(captured?.args).toContain("--permission-mode");
    expect(captured?.args).toContain("bypassPermissions");
    expect(captured?.args).toContain("--allowedTools");
    expect(captured?.args).toContain("Edit(**/*.bml)");
    expect(captured?.args).toContain("Bash(npx blockml *)");
    expect(captured?.args).toContain("--disallowedTools");
    for (const tool of CLAUDE_EXECUTE_PERMISSIONS.disallowedTools ?? []) {
      expect(captured?.args).toContain(tool);
    }
    expect(captured?.args).not.toContain("Write");
    expect(captured?.args).not.toContain("Bash");
    expect(captured?.args).not.toContain("--verbose");
    expect(captured?.live).toBeUndefined();
  });

  it("passes only the snippet when metaPrompt is empty", async () => {
    let prompt: string | undefined;
    const agent = new ClaudeCodeAgent({
      runProcess: async (request) => {
        prompt = request.args.find((arg, i) => request.args[i - 1] === "-p");
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    });
    await agent.execute({
      workspaceRoot: TMP,
      taskSnippet: CLOSED_TASK,
      metaPrompt: "",
    });
    expect(prompt).toBe(CLOSED_TASK);
  });

  it("streams a verbose Claude session with stream-json", async () => {
    let captured: { args: string[]; live?: boolean } | undefined;
    const agent = new ClaudeCodeAgent({
      verbose: true,
      runProcess: async (request) => {
        captured = { args: request.args, live: request.live };
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    });
    await agent.execute({
      workspaceRoot: TMP,
      taskSnippet: CLOSED_TASK,
    });
    expect(captured?.live).toBe(true);
    expect(captured?.args).toContain("--verbose");
    expect(captured?.args).toContain("--output-format");
    expect(captured?.args).toContain("stream-json");
    expect(captured?.args).toContain("--include-partial-messages");
  });

  it("surfaces a non-zero Claude exit as failure", async () => {
    const agent = new ClaudeCodeAgent({
      runProcess: async () => ({
        exitCode: 3,
        stdout: "",
        stderr: "permission denied",
      }),
    });
    const result = await agent.execute({
      workspaceRoot: TMP,
      taskSnippet: CLOSED_TASK,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.exitCode).toBe(3);
      expect(result.error).toContain("permission denied");
    }
  });

  it("falls back to the exit code when Claude prints nothing", async () => {
    const agent = new ClaudeCodeAgent({
      runProcess: async () => ({ exitCode: 4, stdout: "", stderr: "" }),
    });
    const result = await agent.execute({ workspaceRoot: TMP, taskSnippet: CLOSED_TASK });
    expect(result).toEqual({
      success: false,
      exitCode: 4,
      error: "Claude Code exited with code 4",
    });
  });

  it("reports a process start failure as a failed execution", async () => {
    const agent = new ClaudeCodeAgent({
      runProcess: async () => {
        throw new Error("spawn claude ENOENT");
      },
    });
    const result = await agent.execute({ workspaceRoot: TMP, taskSnippet: CLOSED_TASK });
    expect(result).toEqual({ success: false, exitCode: 1, error: "spawn claude ENOENT" });
  });
});

describe("runClaudeProcess", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function nodeScript(source: string): { command: string; args: string[]; cwd: string } {
    return { command: process.execPath, args: ["-e", source], cwd: process.cwd() };
  }

  it("collects stdout, stderr and the exit code", async () => {
    const result = await runClaudeProcess(
      nodeScript("process.stdout.write('out'); process.stderr.write('err'); process.exitCode = 5;"),
    );
    expect(result).toEqual({ exitCode: 5, stdout: "out", stderr: "err" });
  });

  it("rejects when the command cannot be started", async () => {
    await expect(
      runClaudeProcess({ command: "/nonexistent/claude", args: [], cwd: process.cwd() }),
    ).rejects.toThrow(/ENOENT/);
  });

  it("formats stream-json to the terminal in live mode and keeps the raw output", async () => {
    const stdoutWrites: string[] = [];
    const stderrWrites: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdoutWrites.push(String(chunk));
      return true;
    });
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderrWrites.push(String(chunk));
      return true;
    });
    const event = JSON.stringify({
      type: "assistant",
      message: { content: [{ type: "text", text: "Working on the Task." }] },
    });

    const result = await runClaudeProcess({
      ...nodeScript(
        `process.stdout.write(${JSON.stringify(`${event}\n`)}); process.stderr.write("note");`,
      ),
      live: true,
    });

    vi.restoreAllMocks();
    expect(result.stdout).toBe(`${event}\n`);
    expect(stdoutWrites.join("")).toContain("Working on the Task.");
    expect(stdoutWrites.join("")).not.toContain('"type"');
    expect(stderrWrites.join("")).toBe("note");
  });
});
