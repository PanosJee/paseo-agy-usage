import { execCommand } from "@getpaseo/plugin/server";
import { constants } from "node:fs";
import { access, readFile as defaultReadFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { UsageError } from "./errors.js";

export class ProbeError extends UsageError {}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export type CommandRunner = (
  file: string,
  args: readonly string[],
  signal: AbortSignal,
  timeoutMs?: number,
  env?: NodeJS.ProcessEnv,
) => Promise<CommandResult>;

export interface AntigravityProbe {
  locator: string;
  locateBinary(): Promise<string | null>;
  isExecutable(filePath: string): Promise<boolean>;
  runUsage(binary: string, signal: AbortSignal): Promise<CommandResult>;
}

function exitCode(error: unknown): number | null {
  if (typeof error !== "object" || error === null || !("code" in error)) return null;
  return typeof error.code === "number" ? error.code : null;
}

const runCommand: CommandRunner = async (file, args, signal, timeoutMs = 15_000, env) => {
  try {
    const { stdout, stderr } = await execCommand(file, [...args], {
      encoding: "utf8",
      timeout: timeoutMs,
      maxBuffer: 256 * 1024,
      shell: false,
      signal,
      ...(env ? { env } : {}),
    });
    return { stdout, stderr, exitCode: 0 };
  } catch (error) {
    if (signal.aborted) throw new ProbeError("Antigravity CLI /usage timed out.");
    const code = exitCode(error);
    if (code !== null) {
      const stdout =
        typeof error === "object" && error !== null && "stdout" in error && typeof error.stdout === "string"
          ? error.stdout
          : "";
      const stderr =
        typeof error === "object" && error !== null && "stderr" in error && typeof error.stderr === "string"
          ? error.stderr
          : "";
      return { stdout, stderr, exitCode: code };
    }
    throw new ProbeError("Failed to execute the Antigravity CLI (agy).");
  }
};

/** Accept RFC3339, Unix seconds, and Unix milliseconds; treat epoch 0 or invalid values as null. */
export function timestampMs(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const numeric = Number(value);
  const ms = Number.isFinite(numeric)
    ? numeric < 100_000_000_000 ? numeric * 1000 : numeric
    : typeof value === "string" ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms) || ms <= 0 || Math.abs(ms) > 8.64e15) return null;
  return ms;
}

function expandPath(
  raw: string | null | undefined,
  home: string,
  path: typeof posix | typeof win32,
): string | null {
  if (!raw) return null;
  const unquoted = raw.trim().replace(/^"|"$/g, "").trim();
  if (!unquoted) return null;
  const windows = path === win32;
  const expanded = unquoted === "~"
    ? home
    : unquoted.startsWith("~/") || (windows && unquoted.startsWith("~\\"))
      ? path.join(home, unquoted.slice(2))
      : unquoted;
  if (!path.isAbsolute(expanded)) return null;
  const normalized = path.normalize(expanded);
  return normalized.length > (windows ? 3 : 1) ? normalized.replace(/[/\\]+$/, "") : normalized;
}

/**
 * Derive the standard XDG D-Bus session bus address for headless Linux environments
 * (systemd user services, SSH, containers) so the official `agy` binary can access
 * its own OS keyring when running under a background Paseo daemon.
 */
export function sessionBusAddress(env: NodeJS.ProcessEnv, uid: number | undefined): string | null {
  if (env.DBUS_SESSION_BUS_ADDRESS?.trim()) return null;
  const configured = env.XDG_RUNTIME_DIR?.trim();
  const runtime = configured?.startsWith("/")
    ? configured
    : uid === undefined ? null : `/run/user/${uid}`;
  if (!runtime) return null;
  return `unix:path=${posix.join(runtime, "bus")}`;
}

export interface ProbeOptions {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  home?: string;
  uid?: number;
  run?: CommandRunner;
  isExecutable?: (path: string) => Promise<boolean>;
  hasSessionBusSocket?: (path: string) => Promise<boolean>;
  readFile?: (path: string, encoding: "utf8") => Promise<string>;
}

export function createNodeProbe(options: ProbeOptions = {}): AntigravityProbe {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const uid = options.uid ?? (typeof process.getuid === "function" ? process.getuid() : undefined);
  const windows = platform === "win32";
  const path = windows ? win32 : posix;
  const run = options.run ?? runCommand;
  const readFile = options.readFile ?? defaultReadFile;
  const hasSessionBusSocket = options.hasSessionBusSocket ?? (async (file: string) => {
    try {
      return (await stat(file)).isSocket();
    } catch {
      return false;
    }
  });
  const isExecutable = options.isExecutable ?? (async (file: string) => {
    try {
      if (!(await stat(file)).isFile()) return false;
      await access(file, windows ? constants.F_OK : constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });

  async function childEnv(): Promise<NodeJS.ProcessEnv | undefined> {
    if (platform !== "linux") return undefined;
    const address = sessionBusAddress(env, uid);
    if (!address) return undefined;
    const socket = address.slice("unix:path=".length);
    if (!(await hasSessionBusSocket(socket))) return undefined;
    const extra: NodeJS.ProcessEnv = { DBUS_SESSION_BUS_ADDRESS: address };
    if (!env.XDG_RUNTIME_DIR?.trim()) extra.XDG_RUNTIME_DIR = posix.dirname(socket);
    return { ...process.env, ...env, ...extra };
  }

  return {
    locator: `${platform}:${home}:agy-cli`,
    isExecutable,
    async locateBinary() {
      const expandBinaryCandidates = (target: string): string[] => {
        if (windows) {
          const direct = path.extname(target) !== "" ? [target] : [`${target}.exe`, `${target}.cmd`, target];
          return [...direct, path.join(target, "agy.exe"), path.join(target, "agy.cmd")];
        }
        return [target, path.join(target, "agy")];
      };

      const testTarget = async (target: string): Promise<string | null> => {
        for (const candidate of expandBinaryCandidates(target)) {
          if (await isExecutable(candidate)) return candidate;
        }
        return null;
      };

      // Priority 1: explicit environment variable
      for (const raw of [env.ANTIGRAVITY_CLI_PATH, env.AGY_PATH, env.AGY_BIN]) {
        const target = expandPath(raw, home, path);
        if (target) {
          const found = await testTarget(target);
          if (found) return found;
        }
      }

      // Priority 2: Paseo host provider config (optional)
      try {
        const paseoHome = expandPath(env.PASEO_HOME, home, path) ?? path.join(home, ".paseo");
        const configPath = path.join(paseoHome, "config.json");
        const config = JSON.parse(await readFile(configPath, "utf8")) as {
          agents?: { providers?: { antigravity?: { command?: unknown[] } } };
        };
        const command = config?.agents?.providers?.antigravity?.command?.[0];
        if (typeof command === "string") {
          const target = expandPath(command, home, path);
          if (target) {
            const found = await testTarget(target);
            if (found) return found;
          }
        }
      } catch {
        // Ignore missing/unreadable/invalid config
      }

      // Priority 3: default installer locations + PATH
      const searchPath = env.PATH ?? env.Path ?? "";
      const pathDirs = searchPath
        .split(path.delimiter)
        .map((entry) => expandPath(entry, home, path))
        .filter((d): d is string => d !== null);

      const candidateDirs: string[] = windows
        ? [
            ...(env.LOCALAPPDATA ? [path.join(env.LOCALAPPDATA, "agy", "bin")] : []),
            path.join(home, "AppData", "Local", "agy", "bin"),
            path.join(home, ".antigravity", "bin"),
            path.join(home, ".local", "bin"),
            ...pathDirs,
          ]
        : [
            ...pathDirs,
            path.join(home, ".local", "bin"),
            path.join(home, ".antigravity", "bin"),
            ...(platform === "darwin" ? ["/opt/homebrew/bin"] : []),
            "/usr/local/bin",
            "/usr/bin",
          ];

      const tested = new Set<string>();
      for (const dir of candidateDirs) {
        const binaryCandidates = windows
          ? [path.join(dir, "agy.exe"), path.join(dir, "agy.cmd")]
          : [path.join(dir, "agy")];
        for (const candidate of binaryCandidates) {
          if (tested.has(candidate)) continue;
          tested.add(candidate);
          if (await isExecutable(candidate)) return candidate;
        }
      }

      return null;
    },
    async runUsage(binary, signal) {
      return run(binary, ["-p", "/usage", "--output-format", "json"], signal, 16_000, await childEnv());
    },
  };
}
