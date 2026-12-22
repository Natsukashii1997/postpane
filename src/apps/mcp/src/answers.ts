import type { EngineClient } from "@agent-hud/engine-client";
import { brief } from "./brief.ts";

export const result = (data: unknown) => {
  const object =
    typeof data === "object" && data !== null
      ? (data as Record<string, unknown>)
      : { value: data };
  const { images, ...fields } = object;
  const content: (
    | { type: "text"; text: string }
    | { type: "image"; data: string; mimeType: string }
  )[] = [{ type: "text", text: JSON.stringify(fields) }];
  if (Array.isArray(images))
    for (const image of images)
      if (
        image &&
        typeof image.data === "string" &&
        typeof image.mimeType === "string"
      )
        content.push({
          type: "image",
          data: image.data,
          mimeType: image.mimeType,
        });
  return { content, structuredContent: fields };
};

/** How the app's answers go back to a client. */
export function answers(engine: EngineClient) {
  const guarded = async (
    method: string,
    params: Record<string, unknown> = {},
  ) => {
    try {
      return result(await engine.request(method, params));
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text:
              error instanceof Error
                ? error.message
                : "Engine operation failed.",
          },
        ],
      };
    }
  };

  /** A listing or a whole snapshot, its long texts cut (#765). */
  const listing = async (
    method: string,
    params: Record<string, unknown> = {},
  ) => {
    const answer = await guarded(method, params);
    return "structuredContent" in answer
      ? result(brief(answer.structuredContent))
      : answer;
  };
  return { guarded, listing };
}
