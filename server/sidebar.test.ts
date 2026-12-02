import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AntigravityProbe } from "./probe.js";
import { createSidebarReader } from "./sidebar.js";

const SAMPLE_CLI_JSON = JSON.stringify({
  status: "SUCCESS",
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Gemini Models",
          buckets: [
            {
              id: "gemini-5h",
              window: "5h",
              remaining_fraction: 0.4,
              reset_time: "2026-12-02T13:49:49Z",
            },
            {
              id: "gemini-weekly",
              window: "weekly",
              remaining_fraction: 0.85,
              reset_time: "2026-12-09T08:49:49Z",
            },
          ],
        },
      ],
    },
  },
});

describe("createSidebarReader", () => {
  it("caches sidebar quota reads until TTL expires unless refresh is requested", async () => {
    let calls = 0;
    let currentTime = 1_765_000_000_000;
    const probe: AntigravityProbe = {
      locator: "darwin:/Users/dev:agy-cli",
      locateBinary: async () => "/Users/dev/.local/bin/agy",
      isExecutable: async () => true,
      runUsage: async () => {
        calls += 1;
        return { stdout: SAMPLE_CLI_JSON, stderr: "", exitCode: 0 };
      },
    };

    const read = createSidebarReader({ probe, now: () => currentTime, cacheTtlMs: 300_000 });
    const first = await read({});
    assert.equal(first.status, "available");
    assert.equal(calls, 1);
    if (first.status === "available") {
      assert.equal(first.windows[0]?.shortLabel, "5h");
      assert.equal(first.windows[1]?.shortLabel, "wk");
    }

    // Within TTL -> cached
    currentTime += 60_000;
    await read({});
    assert.equal(calls, 1);

    // Explicit refresh bypasses cache
    await read({ refresh: true });
    assert.equal(calls, 2);

    // Past TTL -> refetches
    currentTime += 301_000;
    await read({});
    assert.equal(calls, 3);
  });

  it("returns unavailable when agy binary is not installed", async () => {
    const probe: AntigravityProbe = {
      locator: "darwin:/Users/dev:agy-cli",
      locateBinary: async () => null,
      isExecutable: async () => false,
      runUsage: async () => ({ stdout: "", stderr: "", exitCode: 1 }),
    };

    const read = createSidebarReader({ probe, now: () => 1_765_000_000_000 });
    const result = await read({});
    assert.equal(result.status, "unavailable");
  });
});
