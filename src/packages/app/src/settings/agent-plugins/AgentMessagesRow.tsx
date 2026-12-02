// "Let agents message each other" in Agent tools: agents message, start and
// read other Claude Code, Codex, Antigravity and DeepSeek Harness sessions on
// this computer through Agent HUD's MCP server. Off unless turned on. While
// on: "Send as me", and how many passes in a row before the user takes a
// look. A message waits until its session is idle; it never interrupts a turn.
import { useState } from "react";
import { toast } from "sonner";
import type { Snapshot } from "@agent-hud/protocol";
import { Switch } from "@agent-hud/ui/components/switch";
import {
  Menu,
  Pill,
  Row,
  type SettingsPaneProps,
  type Text,
} from "../SettingsPrimitives";
import { limitOptions, NO_LIMIT } from "../../lib/review-limit";
import { ToolSwitchRow } from "./rows";

const LIMITS = [3, 5, 10, 20, 50];
/** Passes in a row unless set (agentMessagesLimit in core's settings). */
const DEFAULT_LIMIT = 10;

export function AgentMessagesRow({
  snapshot,
  action,
  t,
}: {
  snapshot: Snapshot;
  action: SettingsPaneProps["action"];
  t: Text;
}) {
  const [pending, setPending] = useState(false);
  const settings = snapshot.settings;
  const enabled = settings.agentMessages === true;
  const asUser = settings.agentMessagesAsUser === true;
  const limit =
    settings.agentMessagesLimit === undefined
      ? DEFAULT_LIMIT
      : settings.agentMessagesLimit;
  const set = (key: string, value: unknown) => {
    setPending(true);
    // The rows have no place for a failure, so it shows as a toast.
    void action("set_setting", { key, value })
      .catch((failure) => toast.error(String(failure)))
      .finally(() => setPending(false));
  };
  // `t` picks a language; the menu's words follow it.
  const zh = t("en", "zh") === "zh";
  const asMe = t("Send as me", "以我的身份发送");
  return (
    <ToolSwitchRow
      title={t("Let agents message each other", "允许智能体互发消息")}
      description={t(
        "Agents message, start and read other sessions here. These settings leave ChatGPT handoffs alone.",
        "智能体可给本机其他会话发消息、开新会话、取回回答。这几项只管互发消息，不管 ChatGPT 接力。",
      )}
      checked={enabled}
      pending={pending}
      onChange={(value) => set("agentMessages", value)}
    >
      {/* "Send as me" carries a caution tag, which PluginControl has no
       * place for, so it is a Settings row of its own. */}
      <Row
        title={
          <>
            {asMe} <Pill tone="orange">{t("Caution", "注意")}</Pill>
          </>
        }
        subtitle={t(
          "No agent label: others act on it as yours.",
          "不标明来自智能体，对方会当成你的话照做。",
        )}
      >
        <Switch
          aria-label={asMe}
          checked={asUser}
          disabled={pending}
          onCheckedChange={(value) => set("agentMessagesAsUser", value)}
        />
      </Row>
      <Row
        title={t("Passes in a row for this AI", "本AI连续来回上限")}
        subtitle={t(
          "Then they wait for you. Your next message resets it.",
          "到了就停下等你；你说一句就重新计数。",
        )}
      >
        <Menu
          label={t("Passes in a row for this AI", "本AI连续来回上限")}
          value={limit === null ? NO_LIMIT : String(limit)}
          disabled={pending}
          width={112}
          change={(value) =>
            set("agentMessagesLimit", value === NO_LIMIT ? null : Number(value))
          }
          options={limitOptions(LIMITS, limit, DEFAULT_LIMIT, "次", zh, true)}
        />
      </Row>
    </ToolSwitchRow>
  );
}
