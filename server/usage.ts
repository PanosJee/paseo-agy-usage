import {
  hashAccountKey,
  unavailable,
  type UsageAccount,
  type UsageReport,
  type UsageScope,
} from "@getpaseo/plugin/server/usage";
import { inputSchema } from "../shared/input.js";
import { UsageError } from "./errors.js";
import { createNodeProbe, type AntigravityProbe } from "./probe.js";
import { mapCliUsageOutput } from "./quota.js";

/** Enforce a wall-clock bound even if a child runner ignores AbortSignal. */
export async function withTimeout<T>(
  timeoutMs: number,
  phase: string,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new UsageError(`Antigravity ${phase} timed out.`));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export interface UsageDependencies {
  probe: AntigravityProbe;
  now: () => number;
}

export function createUsageHandlers(dependencies: UsageDependencies) {
  const { probe, now } = dependencies;
  return {
    async discover(scope: UsageScope): Promise<UsageAccount[]> {
      if (scope.kind !== "global") return [];
      const binary = await probe.locateBinary();
      if (!binary) return [];
      return [
        {
          key: hashAccountKey(`${probe.locator}:${binary}`),
          label: "Antigravity CLI",
          harness: "agy",
          provider: "better-paseo-antigravity",
          input: { binary },
        },
      ];
    },
    async fetch(input: unknown): Promise<UsageReport> {
      const parsed = inputSchema.safeParse(input);
      if (!parsed.success) {
        return { status: "error", error: "Invalid Antigravity CLI usage input." };
      }

      const { binary } = parsed.data;
      if (!(await probe.isExecutable(binary))) {
        return { status: "error", error: `Cannot find Antigravity CLI at ${binary}.` };
      }

      try {
        return await withTimeout(18_000, "usage refresh", async (signal) => {
          const result = await probe.runUsage(binary, signal);
          if (result.stdout.trim() !== "") {
            return mapCliUsageOutput(result.stdout, new Date(now()).toISOString());
          }
          const combined = result.stderr.trim();
          if (/sign in|unauthenticated|unauthorized|login|401/i.test(combined)) {
            return unavailable({ kind: "rejected", status: 401, refreshedBy: "agy" });
          }
          throw new UsageError(
            combined || `Antigravity CLI /usage exited with code ${result.exitCode}.`,
          );
        });
      } catch (error) {
        return {
          status: "error",
          error: error instanceof UsageError ? error.message : "Unable to read Antigravity usage.",
        };
      }
    },
  };
}

const defaultHandlers = createUsageHandlers({ probe: createNodeProbe(), now: Date.now });
export const discover = defaultHandlers.discover;
export const fetchUsage = defaultHandlers.fetch;
