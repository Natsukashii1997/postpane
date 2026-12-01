// 「跨AI审核」 in Agent plugins (#409, #631): how many reviews one side's work
// goes through another's before it stops for the owner. The reviewer is
// ChatGPT by default, but Claude, Codex or Antigravity may review too, so
// the setting has a section of its own, not a row under ChatGPT's card
// (owner 2026-12-01).
import { useEffect, useState } from "react";
import { NO_LIMIT, reviewLimitOptions } from "../../lib/review-limit";
import { Menu, Notice, Row, Section, type Text } from "../SettingsPrimitives";
import {
  nativeChatGptReviewLimit,
  type ChatGptReviewLimitService,
  type ReviewCap,
} from "./services";

export function ReviewSection({
  t,
  service = nativeChatGptReviewLimit,
}: {
  t: Text;
  /** The cap's service; a fake in pictures and tests. */
  service?: ChatGptReviewLimitService;
}) {
  const [cap, setCap] = useState<ReviewCap | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    void service()
      .then((next) => !dead && setCap(next))
      .catch((failed) => !dead && setError(String(failed)));
    return () => {
      dead = true;
    };
  }, [service]);
  const change = async (value: string) => {
    setSaving(true);
    setError(null);
    try {
      setCap(await service(value === NO_LIMIT ? null : Number(value)));
    } catch (failed) {
      setError(String(failed));
    } finally {
      setSaving(false);
    }
  };
  // `t` picks a language; the menu's words follow it.
  const zh = t("en", "zh") === "zh";
  const label = t("Cross-AI review rounds", "跨AI审核轮数上限");
  const now = !cap
    ? null
    : cap.limit === null
      ? t("No limit", "不限")
      : t(`${cap.limit} rounds`, `${cap.limit} 轮`);
  return (
    <Section title={t("Cross-AI review", "跨AI审核")} action={now}>
      <Row
        title={label}
        subtitle={t(
          "One side's work reviewed once by another is a round; the reviewer may be ChatGPT, Claude, Codex or Antigravity. Still asking for changes after this many, the review stops and waits for you. Takes effect from the next review. For now PostPane stops ChatGPT relays by it; agents reviewing each other by message go by “Passes in a row for this AI” below.",
          "一方的工作交给另一方审一次算一轮，审核方可以是 ChatGPT、Claude、Codex 或 Antigravity。审到这么多轮还要改，就停下等你决定；下一次送审起生效。目前按它停下的是 ChatGPT 接力；智能体之间发消息互审，还按下面的「本AI连续来回上限」算。",
        )}
        below={error ? <Notice tone="error">{error}</Notice> : undefined}
      >
        <Menu
          label={label}
          value={cap ? (cap.limit === null ? NO_LIMIT : String(cap.limit)) : ""}
          disabled={!cap || saving}
          width={112}
          change={(value) => void change(value)}
          options={
            cap
              ? reviewLimitOptions(cap.choices, cap.limit, cap.default, zh)
              : []
          }
        />
      </Row>
    </Section>
  );
}
