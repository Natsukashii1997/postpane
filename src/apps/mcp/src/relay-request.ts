import { EngineClient } from "@agent-hud/engine-client";

// Engines read one request at a time. Isolate each receive, including its
// confirmation, so a long poll can't hold up other sessions or HUD tools.
export function relayRequest(engine: EngineClient) {
  return async (
    method: string,
    params: Record<string, unknown>,
    options?: { timeoutMs?: number },
  ) => {
    if (method !== "relay_receive")
      return engine.request(method, params, options);
    const receiver = new EngineClient(undefined, "app");
    try {
      return await receiver.request(method, params, options);
    } finally {
      receiver.close();
    }
  };
}
