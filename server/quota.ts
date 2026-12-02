import {
  toneFromUsedPct,
  unavailable,
  windowFromUsedPct,
  type UsageDetail,
  type UsageReport,
  type UsageWindow,
} from "@getpaseo/plugin/server/usage";
import { z } from "zod";
import { UsageError } from "./errors.js";
import { timestampMs } from "./probe.js";

const KNOWN_BUCKETS: Record<
  string,
  { label: string; shortLabel: string; durationSeconds?: number; order: number }
> = {
  "gemini-5h": {
    label: "Gemini · 5h",
    shortLabel: "Gemini 5h",
    durationSeconds: 5 * 3600,
    order: 1,
  },
  "gemini-weekly": {
    label: "Gemini · Weekly",
    shortLabel: "Gemini wk",
    durationSeconds: 7 * 24 * 3600,
    order: 2,
  },
  "3p-5h": {
    label: "Claude & GPT · 5h",
    shortLabel: "3P 5h",
    durationSeconds: 5 * 3600,
    order: 3,
  },
  "3p-weekly": {
    label: "Claude & GPT · Weekly",
    shortLabel: "3P wk",
    durationSeconds: 7 * 24 * 3600,
    order: 4,
  },
  "gemini-argon-wtu-weekly": {
    label: "Gemini 4 Argon · Weekly",
    shortLabel: "Argon wk",
    durationSeconds: 7 * 24 * 3600,
    order: 5,
  },
};

const bucketSchema = z.object({
  id: z.string().min(1),
  name: z.string().optional(),
  window: z.string().optional(),
  remaining_fraction: z.unknown().optional(),
  reset_time: z.unknown().optional(),
});

const groupSchema = z.object({
  name: z.string(),
  buckets: z.array(bucketSchema),
});

const cliPayloadSchema = z.object({
  status: z.string(),
  error: z.string().optional(),
  command: z
    .object({
      name: z.string().optional(),
      data: z
        .object({
          groups: z.array(groupSchema).optional(),
        })
        .optional(),
    })
    .optional(),
});

function durationForWindow(windowName: string | undefined): number | undefined {
  if (windowName === "5h") return 5 * 3600;
  if (windowName === "weekly") return 7 * 24 * 3600;
  return undefined;
}

export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const lines = trimmed.split(/\r?\n/).reverse();
    for (const line of lines) {
      const candidate = line.trim();
      if (!candidate.startsWith("{")) continue;
      try {
        return JSON.parse(candidate);
      } catch {
        continue;
      }
    }
    return null;
  }
}

export function mapCliUsageOutput(rawStdout: string, nowIso?: string): UsageReport {
  const json = extractJsonObject(rawStdout);
  if (!json) {
    throw new UsageError("Antigravity CLI did not return valid JSON for /usage.");
  }

  const parsed = cliPayloadSchema.safeParse(json);
  if (!parsed.success) {
    throw new UsageError("Antigravity CLI returned an unsupported /usage JSON shape.");
  }

  const payload = parsed.data;
  if (payload.status !== "SUCCESS") {
    const message = payload.error?.trim() || "Antigravity CLI /usage failed.";
    if (/sign in|unauthenticated|unauthorized|login|401/i.test(message)) {
      return unavailable({ kind: "rejected", status: 401, refreshedBy: "agy" });
    }
    throw new UsageError(message);
  }

  const groups = payload.command?.data?.groups ?? [];
  const entries: Array<{ order: number; window: UsageWindow }> = [];
  const seen = new Set<string>();

  for (const group of groups) {
    for (const bucket of group.buckets) {
      if (seen.has(bucket.id)) continue;
      seen.add(bucket.id);

      const known = KNOWN_BUCKETS[bucket.id];
      const remaining = bucket.remaining_fraction;
      const usedPct =
        typeof remaining === "number" && Number.isFinite(remaining)
          ? Math.max(0, Math.min(100, (1 - remaining) * 100))
          : null;

      const label = known?.label ?? `${group.name} · ${bucket.window ?? bucket.name ?? bucket.id}`;
      const shortLabel = known?.shortLabel ?? (bucket.window ?? bucket.id);
      const durationSeconds = known?.durationSeconds ?? durationForWindow(bucket.window);
      const resetsAtMs = timestampMs(bucket.reset_time);

      entries.push({
        order: known?.order ?? 100 + entries.length,
        window: windowFromUsedPct({
          id: bucket.id,
          label,
          shortLabel,
          summary: true,
          utilizationPct: usedPct,
          ...(durationSeconds !== undefined ? { durationSeconds } : {}),
          resetsAt: resetsAtMs === null ? null : new Date(resetsAtMs).toISOString(),
          tone: toneFromUsedPct(usedPct),
        }),
      });
    }
  }

  if (entries.length === 0) {
    return unavailable({
      kind: "no_quota",
      detail: "Antigravity CLI did not report any quota windows for this login.",
    });
  }

  entries.sort((a, b) => a.order - b.order);
  const windows = entries.map((entry) => entry.window);

  if (windows.every((window) => window.usedPct === null)) {
    throw new UsageError("Antigravity quota buckets contain no valid remaining_fraction readings.");
  }

  const details: UsageDetail[] = [];
  if (windows.some((window) => window.usedPct === null)) {
    details.push({
      id: "missing-buckets",
      label: "Quota data",
      value: "Some quota buckets had no valid reading; their usage is unknown, not zero.",
    });
  }

  return {
    status: "available",
    ...(nowIso ? { observedAt: nowIso } : {}),
    windows,
    ...(details.length > 0 ? { details } : {}),
  };
}
