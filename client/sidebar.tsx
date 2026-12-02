import type { PluginPopoverProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";
import { antigravitySidebarUsage } from "../shared/sidebar.js";

const ANTIGRAVITY_MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><path transform="translate(12 2.5) scale(0.155) translate(-55.8659 -18.445)" d="M89.6992 93.695C94.3659 97.195 101.366 94.8617 94.9492 88.445C75.6992 69.7783 79.7825 18.445 55.8659 18.445C31.9492 18.445 36.0325 69.7783 16.7825 88.445C9.78251 95.445 17.3658 97.195 22.0325 93.695C40.1159 81.445 38.9492 59.8617 55.8659 59.8617C72.7825 59.8617 71.6159 81.445 89.6992 93.695Z" fill="currentColor"/><rect x="2" y="19" width="20" height="2.4" rx="1.2" stroke="currentColor" stroke-width="1"/><path d="M3.7 20.2h10.9" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/></svg>`;
const QUERY_KEY = ["paseo-agy-usage", "sidebar"] as const;

function useSnapshot() {
  const load = useRpc(antigravitySidebarUsage);
  return useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => load({}),
    refetchInterval: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: 1,
    staleTime: 5 * 60_000,
  });
}

function formatPct(value: number | null): string | null {
  return value === null ? null : `${Math.round(value)}%`;
}

function formatWindowText(item: { shortLabel: string | null; usedPct: number | null }): string {
  const pct = formatPct(item.usedPct);
  if (!pct) return "—";
  return item.shortLabel ? `${pct} ${item.shortLabel}` : pct;
}

function formatResetText(resetsAt: string | null): string | null {
  if (!resetsAt) return null;
  const date = new Date(resetsAt);
  if (Number.isNaN(date.getTime())) return null;
  return `Resets ${date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

function AntigravityDetails({ theme }: PluginPopoverProps) {
  const { data } = useSnapshot();
  const load = useRpc(antigravitySidebarUsage);
  const queryClient = useQueryClient();
  const refresh = useMutation({
    mutationFn: () => load({ refresh: true }),
    onSuccess: (next) => {
      queryClient.setQueryData(QUERY_KEY, next);
    },
  });

  const muted = { color: theme.colors.foregroundMuted, fontSize: 12 } as const;

  return (
    <View style={{ gap: 10, minWidth: 250, maxWidth: 320, padding: 16 }}>
      <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 15, fontWeight: "600" }}>
          Antigravity
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh Antigravity quotas"
          disabled={refresh.isPending}
          onPress={() => refresh.mutate()}
        >
          <Text style={muted}>{refresh.isPending ? "Refreshing..." : "Refresh"}</Text>
        </Pressable>
      </View>

      {data?.status === "available" ? (
        <>
          {data.windows.map((item) => (
            <View key={item.id} style={{ gap: 2 }}>
              <View style={{ flexDirection: "row", gap: 16, justifyContent: "space-between" }}>
                <Text style={muted}>{item.label}</Text>
                <Text
                  style={{
                    color:
                      item.tone === "danger"
                        ? theme.colors.statusDanger
                        : item.tone === "warning"
                          ? theme.colors.statusWarning
                          : theme.colors.foreground,
                    fontSize: 12,
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {formatPct(item.usedPct) ?? "—"} used
                </Text>
              </View>
              {formatResetText(item.resetsAt) ? (
                <Text style={muted}>{formatResetText(item.resetsAt)}</Text>
              ) : null}
            </View>
          ))}
          <Text style={muted}>
            Updated{" "}
            {new Date(data.updatedAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </Text>
        </>
      ) : (
        <Text style={muted}>{data?.reason ?? "Usage is unavailable."}</Text>
      )}
    </View>
  );
}

export function AntigravitySidebarItem({ theme, openPopover }: PluginSidebarItemProps) {
  const { data } = useSnapshot();
  if (!data || data.status !== "available" || data.windows.length === 0) return null;

  const primary = data.windows.filter((item) => item.id === "gemini-5h" || item.id === "gemini-weekly");
  const visible = primary.length > 0 ? primary : data.windows.slice(0, 2);

  const trailing = (
    <View style={{ alignItems: "baseline", flexDirection: "row", gap: 6 }}>
      {visible.map((item) => (
        <Text
          key={item.id}
          style={{
            color:
              item.tone === "danger"
                ? theme.colors.statusDanger
                : item.tone === "warning"
                  ? theme.colors.statusWarning
                  : theme.colors.foreground,
            fontSize: 11,
            fontVariant: ["tabular-nums"],
          }}
        >
          {formatWindowText(item)}
        </Text>
      ))}
    </View>
  );

  return (
    <SidebarRow
      icon={{ svg: ANTIGRAVITY_MARK }}
      label="Antigravity"
      trailing={trailing}
      onPress={() => openPopover(AntigravityDetails)}
    />
  );
}
