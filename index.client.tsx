import type { PluginClientContext } from "@getpaseo/plugin/client";
import { AntigravitySidebarItem } from "./client/sidebar.js";

export default function contribute(client: PluginClientContext) {
  client.addSidebarFooterItem({
    id: "antigravity-usage",
    title: "Antigravity usage",
    Component: AntigravitySidebarItem,
  });
  return () => {};
}
