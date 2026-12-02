import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { antigravitySidebarUsage } from "../shared/sidebar.js";
import { createNodeProbe, type AntigravityProbe } from "./probe.js";
import { createUsageHandlers } from "./usage.js";

type SidebarOutput = RpcOutput<typeof antigravitySidebarUsage>;

const CACHE_TTL_MS = 5 * 60_000;

const COMPACT_LABELS: Record<string, string> = {
  "gemini-5h": "5h",
  "gemini-weekly": "wk",
  "3p-5h": "3P 5h",
  "3p-weekly": "3P wk",
  "gemini-argon-wtu-weekly": "Argon wk",
};

export interface SidebarDependencies {
  probe: AntigravityProbe;
  now: () => number;
  cacheTtlMs?: number;
}

export function createSidebarReader(dependencies: SidebarDependencies) {
  const { probe, now, cacheTtlMs = CACHE_TTL_MS } = dependencies;
  const handlers = createUsageHandlers({ probe, now });
  let cached: { expiresAt: number; value: SidebarOutput } | null = null;

  return async function readSidebarUsage(
    input: RpcInput<typeof antigravitySidebarUsage>,
  ): Promise<SidebarOutput> {
    const currentMs = now();
    if (!input.refresh && cached && cached.expiresAt > currentMs) {
      return cached.value;
    }

    const binary = await probe.locateBinary();
    if (!binary) {
      return { status: "unavailable", reason: "Antigravity CLI (agy) was not found on this host." };
    }

    const report = await handlers.fetch({ binary });
    if (report.status !== "available") {
      const reason =
        report.status === "error"
          ? report.error
          : report.problem.kind === "rejected"
            ? "Sign in to agy interactively to view quotas."
            : "Antigravity usage is currently unavailable.";
      return { status: "unavailable", reason };
    }

    const value: SidebarOutput = {
      status: "available",
      windows: report.windows.map((window) => ({
        id: window.id,
        label: window.label,
        shortLabel: COMPACT_LABELS[window.id] ?? window.shortLabel ?? null,
        usedPct: typeof window.usedPct === "number" ? window.usedPct : null,
        resetsAt: window.resetsAt ?? null,
        tone: window.tone ?? "ok",
      })),
      updatedAt: report.observedAt ?? new Date(currentMs).toISOString(),
    };

    cached = { expiresAt: currentMs + cacheTtlMs, value };
    return value;
  };
}

export const readSidebarUsage = createSidebarReader({ probe: createNodeProbe(), now: Date.now });
