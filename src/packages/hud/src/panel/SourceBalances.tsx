// An agent's API balances on the board, moved out of QuotaSection.tsx for
// the 300-line ratchet (#380). Each balance is one row like the other agents'
// quota windows (#640, owner 2026-12-02): no measure or period switches and
// no estimated cost on the panel; spending is on the statistics page. A
// layout set to the chart widget still draws the spending bars.
import type { PanelBlockLayout, Snapshot } from "@agent-hud/protocol";
import { useFormat } from "@agent-hud/ui/format-context";
import { dateFormat, localeDateTime, moneyAmount } from "@agent-hud/ui/format";
import { agentVendorName } from "../agent-artwork";
import { visibleBalances } from "../balance-rows";
import { BalanceLine } from "./BalanceLine";
import { GRID, usePanelPalette, type Logo } from "./theme";

export function SourceBalances({
  billing,
  light,
  Logo,
  layout = {},
  onStats,
  headed = false,
  now,
}: {
  billing: Snapshot["billing"];
  light: boolean;
  Logo: Logo;
  layout?: PanelBlockLayout;
  onStats?: () => void;
  /** The card's head above names the agent. */
  headed?: boolean;
  now: number;
}) {
  const colors = usePanelPalette(light);
  const { language } = useFormat();
  const accounts = visibleBalances(billing, layout);
  if (!accounts.length) return null;
  const vendor = accounts[0].vendor;
  return (
    <section className="hud-source-balance" style={{ display: "grid", gap: 2 }}>
      {!headed && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: GRID.gap,
            marginBottom: 4,
          }}
        >
          <span
            style={{
              width: GRID.mark,
              display: "inline-flex",
              justifyContent: "center",
            }}
          >
            <Logo source={vendor} size={14} light={light} />
          </span>
          <strong style={{ fontSize: 13, fontWeight: 700, flex: 1 }}>
            {agentVendorName(vendor)}
          </strong>
        </div>
      )}
      {accounts.map((account) => (
        <div key={account.id} style={{ display: "grid", gap: 2 }}>
          {account.notice && (
            <div style={{ fontSize: 11, color: colors.warning }}>
              {account.notice}
            </div>
          )}
          <BalanceLine
            account={account}
            now={now}
            light={light}
            onStats={onStats}
          />
          {layout.widget === "chart" && (
            <SpendingBars
              points={
                account.metrics?.periods[layout.period ?? "day"]?.series ?? []
              }
              notice={
                account.metrics?.periods[layout.period ?? "day"]?.coverage
                  .notice
              }
              color={colors.secondary}
              money={(amount, currency) =>
                moneyAmount(amount, currency, language)
              }
              zh={language === "zh"}
            />
          )}
        </div>
      ))}
    </section>
  );
}

function SpendingBars({
  points,
  notice,
  color,
  money,
  zh,
}: {
  points: readonly { timestamp: string; amount: number; currency: string }[];
  notice?: string | null;
  color: string;
  money: (amount: number, currency: string) => string;
  zh: boolean;
}) {
  const peak = Math.max(0.00001, ...points.map((point) => point.amount));
  return (
    <div
      aria-label={zh ? "估算花费记录" : "Estimated spending history"}
      title={notice ?? undefined}
      style={{
        display: "flex",
        alignItems: "flex-end",
        gap: 2,
        height: 42,
      }}
    >
      {points.length ? (
        points.map((point, index) => (
          <div
            key={point.timestamp + index}
            title={`${dateFormat(undefined, localeDateTime).format(new Date(point.timestamp))} · ${money(point.amount, point.currency)}`}
            style={{
              flex: 1,
              minWidth: 1,
              height: `${Math.max(2, (point.amount / peak) * 100)}%`,
              background: color,
              borderRadius: "2px 2px 0 0",
            }}
          />
        ))
      ) : (
        <span style={{ fontSize: 11, color }}>—</span>
      )}
    </div>
  );
}
