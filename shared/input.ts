import { z } from "zod";

// Inputs are persisted by Paseo. Store only the resolved CLI binary locator, never credentials.
export const inputSchema = z
  .object({
    binary: z.string().min(1),
  })
  .strict();

export type AntigravityUsageInput = z.infer<typeof inputSchema>;
