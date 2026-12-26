import { useMemo } from "react";
import type { Snapshot } from "@agent-hud/protocol";
import { configuredVendors, type HUDConfig } from "../model";
import { useOpenedChats } from "../opened-chats";

/** The strip's marks: anew with the next snapshot, and at once when a chat is
 * opened, which goes off ChatGPT's (#805). */
export function useVendors(snapshot: Snapshot, config: HUDConfig) {
  const opened = useOpenedChats();
  return useMemo(
    () => configuredVendors(snapshot, config),
    [
      snapshot,
      opened,
      config.mode,
      config.panelLayout.order,
      config.panelLayout.hud,
    ],
  );
}
