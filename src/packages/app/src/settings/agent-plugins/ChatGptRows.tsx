// The ChatGPT relay's own setting under its row in Agent plugins: the
// project review conversations open in. How many reviews one leave gives
// has a section of its own, since any AI may review (ReviewSection, #631).
import { useState } from "react";
import { Notice, Row, SmallButton, type Text } from "../SettingsPrimitives";
import { TextInput } from "../SettingsFields";
import type { ChatGpt } from "./use-status";
import { useReceipt } from "./receipt";

/** The ChatGPT project new review conversations open in: its page's address,
 * pasted and saved. */
export function ProjectRow({ chatgpt, t }: { chatgpt: ChatGpt; t: Text }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [label, showSaved] = useReceipt();
  const text = draft ?? chatgpt.project ?? "";
  const changed = text.trim() !== (chatgpt.project ?? "");
  const save = async () => {
    if (!changed || chatgpt.savingProject) return;
    if (await chatgpt.saveProject(text)) {
      setDraft(null);
      showSaved();
    }
  };
  return (
    <Row
      title={t("New reviews go into project", "新会话放进项目")}
      subtitle={t(
        "Paste a ChatGPT project page's address; review conversations PostPane opens go into it.",
        "粘贴 ChatGPT 项目页网址，驿窗新开的审核会话都放进这个项目",
      )}
      below={
        chatgpt.projectError ? (
          <Notice tone="error">{chatgpt.projectError}</Notice>
        ) : undefined
      }
    >
      <TextInput
        label={t("ChatGPT project page", "ChatGPT 项目页网址")}
        value={text}
        change={setDraft}
        placeholder="https://chatgpt.com/g/…/project"
        width={240}
        disabled={chatgpt.savingProject}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void save();
          }
        }}
      />
      <SmallButton
        disabled={!changed || chatgpt.savingProject}
        onClick={() => void save()}
      >
        {label(t("Save", "保存"), t("Saved", "已保存"))}
      </SmallButton>
    </Row>
  );
}
