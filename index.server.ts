import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readSidebarUsage } from "./server/sidebar.js";
import { discover, fetchUsage } from "./server/usage.js";
import { inputSchema } from "./shared/input.js";
import { antigravitySidebarUsage } from "./shared/sidebar.js";

export default function contribute(server: PluginServerContext) {
  server.registerUsageSource({
    id: "antigravity",
    label: "Antigravity",
    icon: "icon.svg",
    providers: ["better-paseo-antigravity", "antigravity"],
    input: inputSchema,
    discover,
    fetch: fetchUsage,
  });
  server.handle(antigravitySidebarUsage, readSidebarUsage);
  return () => {};
}
