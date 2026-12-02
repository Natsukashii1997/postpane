// A balance on the board and its agent's card, in the same row as the other
// agents' quota windows (#640): the name on the left, the amount where a
// window prints its share, and about when it runs out where a window prints
// its reset. No bar: a balance has no top to measure against.
import { useState } from "react";
import type { BillingAccount } from "@agent-hud/protocol";
import { useFormat } from "@agent-hud/ui/format-context";
import { usePanelServices } from "../PanelContext";
import { balanceLine } from "../balance-rows";
import { useBoardInks } from "./AgentBoard";
import { tabular } from "./theme";

export function BalanceLine({
  account,
  now,
  light,
  onStats,
}: {
  account: BillingAccount;
  now: number;
  light: boolean;
  onStats?: () => void;
}) {
  const inks = useBoardInks(light);
  const { language } = useFormat();
  const services = usePanelServices();
  const [hovered, setHovered] = useState(false);
  const clickable = Boolean(services?.selectProvider || onStats);
  const activate = () => {
    services?.selectProvider?.(account.vendor);
    onStats?.();
  };
  const line = balanceLine(account, language, now);
  const level =
    account.level === "critical"
      ? inks.criticalText
      : account.level === "warning"
        ? inks.warningText
        : account.level
          ? inks.text
          : inks.secondary;
  return (
    <div
      className="hud-source-balance-row"
      title={line.notice ?? undefined}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={clickable ? activate : undefined}
      onKeyDown={
        clickable
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                activate();
              }
            }
          : undefined
      }
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) auto 150px",
        columnGap: 12,
        alignItems: "baseline",
        padding: "6px 6px 6px 0",
        borderRadius: 4,
        cursor: clickable ? "pointer" : undefined,
        background: hovered && clickable ? inks.selected : "transparent",
        transition: "background var(--motion-quick) var(--ease-out)",
      }}
    >
      <span
        style={{
          fontSize: 14,
          fontWeight: 600,
          color: inks.text,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          minWidth: 0,
        }}
      >
        {line.name}
      </span>
      <span
        style={{
          ...tabular,
          fontSize: 20,
          fontWeight: 600,
          lineHeight: 1,
          textAlign: "right",
          whiteSpace: "nowrap",
          color: level,
          ...(inks.figures && {
            fontFamily: inks.figures,
            fontSize: 22,
            fontWeight: 700,
          }),
        }}
      >
        {line.value}
      </span>
      <span
        style={{
          ...tabular,
          fontSize: 12,
          color: inks.secondary,
          textAlign: "right",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          minWidth: 0,
        }}
      >
        {line.detail ?? ""}
      </span>
    </div>
  );
}
