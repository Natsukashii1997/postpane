import type { PeekWork } from "../workspace.ts";

/** The line's items: 「接力」 left out where the place has no part in relays. */
export function workItems(work: PeekWork, zh: boolean) {
  return [
    { key: "waiting", label: zh ? "等你" : "Waiting", count: work.waiting },
    { key: "running", label: zh ? "在跑" : "Running", count: work.running },
    ...(work.relays === null
      ? []
      : [{ key: "relays", label: zh ? "接力" : "Relays", count: work.relays }]),
  ];
}
