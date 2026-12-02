import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AntigravityProbe } from "./probe.js";
import { mapCliUsageOutput } from "./quota.js";
import { createUsageHandlers } from "./usage.js";

const SAMPLE_CLI_JSON = JSON.stringify({
  conversation_id: "",
  status: "SUCCESS",
  duration_seconds: 0,
  num_turns: 0,
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Gemini Models",
          buckets: [
            {
              id: "gemini-weekly",
              name: "Weekly Limit Remaining",
              window: "weekly",
              remaining_fraction: 0.8575323224067688,
              reset_time: "2026-12-09T08:49:49Z",
            },
            {
              id: "gemini-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remaining_fraction: 0.4811239242553711,
              reset_time: "2026-12-02T13:49:49Z",
            },
            {
              id: "gemini-argon-wtu-weekly",
              name: "Weekly Limit Remaining",
              window: "weekly",
              remaining_fraction: 0.9,
              reset_time: "2026-12-09T08:49:49Z",
            },
          ],
        },
        {
          name: "Claude and GPT models",
          buckets: [
            {
              id: "3p-weekly",
              name: "Weekly Limit Remaining",
              window: "weekly",
              remaining_fraction: 1,
              reset_time: "1970-01-01T00:00:00Z",
            },
            {
              id: "3p-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remaining_fraction: 1,
              reset_time: "1970-01-01T00:00:00Z",
            },
          ],
        },
      ],
    },
  },
});

function makeProbe(overrides: Partial<AntigravityProbe> = {}): AntigravityProbe {
  return {
    locator: "darwin:/Users/dev:agy-cli",
    locateBinary: async () => "/Users/dev/.local/bin/agy",
    isExecutable: async () => true,
    runUsage: async () => ({ stdout: SAMPLE_CLI_JSON, stderr: "", exitCode: 0 }),
    ...overrides,
  };
}

describe("mapCliUsageOutput", () => {
  it("maps official agy -p /usage JSON into ordered Paseo windows", () => {
    const report = mapCliUsageOutput(SAMPLE_CLI_JSON, "2026-12-02T12:00:00.000Z");
    assert.equal(report.status, "available");
    assert.equal(report.observedAt, "2026-12-02T12:00:00.000Z");
    assert.deepEqual(
      report.windows.map((window) => window.id),
      ["gemini-5h", "gemini-weekly", "3p-5h", "3p-weekly", "gemini-argon-wtu-weekly"],
    );
    assert.equal(report.windows[0]?.durationSeconds, 18_000);
    assert.equal(report.windows[0]?.resetsAt, "2026-12-02T13:49:49.000Z");
    assert.ok(Math.abs((report.windows[0]?.usedPct ?? 0) - 51.8876) < 0.01);
    assert.equal(report.windows[2]?.usedPct, 0);
    assert.equal(report.windows[2]?.resetsAt, null);
    assert.ok(Math.abs((report.windows[4]?.usedPct ?? 0) - 10) < 0.01);
  });

  it("extracts trailing JSON even when CLI prints warning lines first", () => {
    const report = mapCliUsageOutput(`warning: something\n${SAMPLE_CLI_JSON}`);
    assert.equal(report.status, "available");
  });

  it("maps sign-in errors to unavailable(rejected)", () => {
    const report = mapCliUsageOutput(
      JSON.stringify({ status: "ERROR", error: "Please sign in to view usage." }),
    );
    assert.equal(report.status, "unavailable");
    if (report.status === "unavailable") {
      assert.equal(report.problem.kind, "rejected");
    }
  });

  it("maps empty groups to unavailable(no_quota)", () => {
    const report = mapCliUsageOutput(
      JSON.stringify({ status: "SUCCESS", command: { name: "usage", data: { groups: [] } } }),
    );
    assert.equal(report.status, "unavailable");
    if (report.status === "unavailable") {
      assert.equal(report.problem.kind, "no_quota");
    }
  });
});

describe("createUsageHandlers", () => {
  it("discovers only global scope when agy binary exists", async () => {
    const handlers = createUsageHandlers({ probe: makeProbe(), now: () => 1_765_000_000_000 });
    const globalAccounts = await handlers.discover({ kind: "global" });
    assert.equal(globalAccounts.length, 1);
    assert.deepEqual(globalAccounts[0]?.input, { binary: "/Users/dev/.local/bin/agy" });

    const sessionAccounts = await handlers.discover({
      kind: "session",
      provider: "antigravity",
      env: {},
    });
    assert.deepEqual(sessionAccounts, []);
  });

  it("fetches usage through official agy CLI without reading credentials", async () => {
    const handlers = createUsageHandlers({ probe: makeProbe(), now: () => 1_765_000_000_000 });
    const report = await handlers.fetch({ binary: "/Users/dev/.local/bin/agy" });
    assert.equal(report.status, "available");
  });

  it("surfaces CLI errors when exit code is non-zero and stdout is empty", async () => {
    const handlers = createUsageHandlers({
      probe: makeProbe({
        runUsage: async () => ({ stdout: "", stderr: "Please sign in first", exitCode: 1 }),
      }),
      now: () => 1_765_000_000_000,
    });

    const report = await handlers.fetch({ binary: "/Users/dev/.local/bin/agy" });
    assert.equal(report.status, "unavailable");
    if (report.status === "unavailable") {
      assert.equal(report.problem.kind, "rejected");
    }
  });
});
