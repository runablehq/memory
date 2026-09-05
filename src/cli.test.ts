import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const homes: string[] = [];
const cli = join(import.meta.dir, "cli.ts");

afterEach(() => {
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function createHome(): string {
  const home = mkdtempSync(join(tmpdir(), "mem-cli-test-"));
  homes.push(home);
  return home;
}

function runCli(home: string, args: string[], stdin?: string) {
  return Bun.spawnSync({
    cmd: [process.execPath, cli, ...args],
    env: { ...process.env, HOME: home },
    stdin: stdin === undefined ? undefined : new TextEncoder().encode(stdin),
    stdout: "pipe",
    stderr: "pipe",
  });
}

test("forget reads multiple memory IDs from stdin", () => {
  const home = createHome();
  const first = runCli(home, ["+", "alpha memory"]);
  const second = runCli(home, ["+", "beta memory"]);

  expect(first.exitCode).toBe(0);
  expect(second.exitCode).toBe(0);

  const firstId = first.stdout.toString().trim();
  const secondId = second.stdout.toString().trim();
  const forgotten = runCli(home, ["-"], `${firstId}\n${secondId}\n`);

  expect(forgotten.exitCode).toBe(0);
  expect(forgotten.stdout.toString().trim()).toBe("deleted 2");

  const remaining = runCli(home, ["--json"]);
  expect(remaining.exitCode).toBe(0);
  expect(remaining.stdout.toString().trim()).toBe("No memories.");
});
