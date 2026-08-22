import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export interface RunResult {
  exitCode: number | null;
}

function resolveTsxCli(cwd: string): string {
  // Spawn tsx's actual JS entry point via `node`, not the .cmd shim — spawning
  // .cmd files on Windows goes through cmd.exe, which re-tokenizes the args
  // array and breaks values containing spaces (e.g. `--cta "Join Now"`).
  return path.join(cwd, "node_modules", "tsx", "dist", "cli.mjs");
}

/** Runs a project-local script to completion (no streaming) and returns its combined stdout+stderr. */
export function runTsxScriptCapture(
  cwd: string,
  scriptRelPath: string,
  args: string[]
): Promise<{ exitCode: number | null; output: string }> {
  return new Promise((resolve) => {
    const tsxCli = resolveTsxCli(cwd);
    if (!existsSync(tsxCli)) {
      return resolve({ exitCode: -1, output: `tsx CLI not found at ${tsxCli} — run npm install in ${cwd}` });
    }

    const child = spawn(process.execPath, [tsxCli, scriptRelPath, ...args], { cwd, windowsHide: true });
    const chunks: string[] = [];

    child.stdout.on("data", (chunk) => chunks.push(chunk.toString("utf-8")));
    child.stderr.on("data", (chunk) => chunks.push(chunk.toString("utf-8")));
    child.on("close", (exitCode) => resolve({ exitCode, output: chunks.join("") }));
    child.on("error", (err) => resolve({ exitCode: -1, output: `Failed to start process: ${err.message}` }));
  });
}

/**
 * Spawns the project-local tsx CLI against src/index.ts in cwd and streams
 * each stdout/stderr line to onLine. Args are passed as a real argv array
 * (no shell involved) so values containing spaces survive intact.
 */
export function runTsxScript(
  cwd: string,
  args: string[],
  onLine: (line: string, stream: "stdout" | "stderr") => void
): Promise<RunResult> {
  return new Promise((resolve) => {
    const tsxCli = resolveTsxCli(cwd);
    if (!existsSync(tsxCli)) {
      onLine(`tsx CLI not found at ${tsxCli} — run npm install in ${cwd}`, "stderr");
      return resolve({ exitCode: -1 });
    }

    const child = spawn(process.execPath, [tsxCli, "src/index.ts", ...args], {
      cwd,
      windowsHide: true,
    });

    const pipe = (stream: "stdout" | "stderr") => (chunk: Buffer) => {
      const text = chunk.toString("utf-8");
      for (const line of text.split(/\r?\n/)) {
        if (line.length > 0) onLine(line, stream);
      }
    };

    child.stdout.on("data", pipe("stdout"));
    child.stderr.on("data", pipe("stderr"));

    child.on("close", (exitCode) => {
      resolve({ exitCode });
    });

    child.on("error", (err) => {
      onLine(`Failed to start process: ${err.message}`, "stderr");
      resolve({ exitCode: -1 });
    });
  });
}
