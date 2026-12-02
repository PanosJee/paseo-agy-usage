import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createNodeProbe, sessionBusAddress, timestampMs } from "./probe.js";

describe("timestampMs", () => {
  it("parses RFC3339, Unix seconds, and Unix milliseconds", () => {
    assert.equal(timestampMs("2026-12-09T08:49:49Z"), Date.parse("2026-12-09T08:49:49Z"));
    assert.equal(timestampMs(1_765_000_000), 1_765_000_000_000);
    assert.equal(timestampMs(1_765_000_000_000), 1_765_000_000_000);
  });

  it("returns null for Unix epoch zero and empty values", () => {
    assert.equal(timestampMs("1970-01-01T00:00:00Z"), null);
    assert.equal(timestampMs(0), null);
    assert.equal(timestampMs(""), null);
    assert.equal(timestampMs(undefined), null);
  });
});

describe("sessionBusAddress", () => {
  it("derives the user bus address from XDG_RUNTIME_DIR or uid when unset", () => {
    assert.equal(sessionBusAddress({ XDG_RUNTIME_DIR: "/run/user/1000" }, 1000), "unix:path=/run/user/1000/bus");
    assert.equal(sessionBusAddress({}, 1001), "unix:path=/run/user/1001/bus");
    assert.equal(
      sessionBusAddress({ DBUS_SESSION_BUS_ADDRESS: "unix:path=/tmp/custom" }, 1000),
      null,
    );
  });
});

describe("createNodeProbe", () => {
  it("prefers explicit environment variables over Paseo config and PATH", async () => {
    const probe = createNodeProbe({
      platform: "darwin",
      home: "/Users/test",
      env: {
        AGY_BIN: "~/custom/bin/agy",
        PATH: "/usr/local/bin",
      },
      isExecutable: async (candidate) =>
        candidate === "/Users/test/custom/bin/agy" || candidate === "/usr/local/bin/agy",
    });

    assert.equal(await probe.locateBinary(), "/Users/test/custom/bin/agy");
  });

  it("discovers binary from Paseo host config when env vars are absent", async () => {
    const probe = createNodeProbe({
      platform: "linux",
      home: "/home/dev",
      env: { PASEO_HOME: "/home/dev/.paseo" },
      readFile: async (filePath) => {
        if (filePath === "/home/dev/.paseo/config.json") {
          return JSON.stringify({
            agents: { providers: { antigravity: { command: ["/opt/agy/bin/agy", "acp"] } } },
          });
        }
        throw new Error("ENOENT");
      },
      isExecutable: async (candidate) => candidate === "/opt/agy/bin/agy",
    });

    assert.equal(await probe.locateBinary(), "/opt/agy/bin/agy");
  });

  it("supports Windows executable discovery and .exe/.cmd expansion", async () => {
    const probe = createNodeProbe({
      platform: "win32",
      home: "C:\\Users\\dev",
      env: { LOCALAPPDATA: "C:\\Users\\dev\\AppData\\Local" },
      isExecutable: async (candidate) =>
        candidate === "C:\\Users\\dev\\AppData\\Local\\agy\\bin\\agy.exe",
    });

    assert.equal(await probe.locateBinary(), "C:\\Users\\dev\\AppData\\Local\\agy\\bin\\agy.exe");
  });

  it("invokes agy -p /usage --output-format json and injects D-Bus on headless Linux", async () => {
    let capturedArgs: readonly string[] = [];
    let capturedEnv: NodeJS.ProcessEnv | undefined;

    const probe = createNodeProbe({
      platform: "linux",
      home: "/home/dev",
      uid: 1000,
      env: {},
      hasSessionBusSocket: async (socket) => socket === "/run/user/1000/bus",
      run: async (_file, args, _signal, _timeout, env) => {
        capturedArgs = args;
        capturedEnv = env;
        return { stdout: "{}", stderr: "", exitCode: 0 };
      },
    });

    await probe.runUsage("/usr/local/bin/agy", new AbortController().signal);
    assert.deepEqual(capturedArgs, ["-p", "/usage", "--output-format", "json"]);
    assert.equal(capturedEnv?.DBUS_SESSION_BUS_ADDRESS, "unix:path=/run/user/1000/bus");
    assert.equal(capturedEnv?.XDG_RUNTIME_DIR, "/run/user/1000");
  });
});
