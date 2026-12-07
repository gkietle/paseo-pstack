import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SettingsScreen } from "./client/settings-screen.tsx";

export default function contribute(client: PluginClientContext) {
  client.addSettingsScreen({
    id: "principles",
    title: "Principles",
    icon: "SlidersHorizontal",
    Component: SettingsScreen,
  });
  return () => {};
}
