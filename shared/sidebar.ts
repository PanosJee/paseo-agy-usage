import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const sidebarWindowSchema = z.object({
  id: z.string(),
  label: z.string(),
  shortLabel: z.string().nullable(),
  usedPct: z.number().nullable(),
  resetsAt: z.string().nullable(),
  tone: z.enum(["default", "ok", "warning", "danger"]),
});

export const antigravitySidebarUsage = defineRpc({
  name: "antigravity.sidebarUsage",
  input: z.object({
    refresh: z.boolean().optional(),
  }),
  output: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("available"),
      windows: z.array(sidebarWindowSchema),
      updatedAt: z.string(),
    }),
    z.object({
      status: z.literal("unavailable"),
      reason: z.string(),
    }),
  ]),
});
