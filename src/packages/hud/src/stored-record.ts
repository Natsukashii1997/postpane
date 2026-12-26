import { useSyncExternalStore } from "react";

/** A record of small values kept in the webview's storage under `key`: every
 * HUD window shares it, and it outlives a restart. What is there and cannot
 * be read as one, or holds a value that is not `isValue`, counts as absent. */
export function storedRecord<Value>(
  key: string,
  isValue: (value: unknown) => value is Value,
) {
  type Stored = Record<string, Value>;
  const none: Stored = {};
  let cached: { raw: string | null; value: Stored } | null = null;
  const listeners = new Set<() => void>();
  // The same object while the storage holds the same.
  const read = (): Stored => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      return none;
    }
    if (cached?.raw === raw) return cached.value;
    let value: Stored = {};
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
        value = Object.fromEntries(
          Object.entries(parsed).filter((pair): pair is [string, Value] =>
            isValue(pair[1]),
          ),
        );
    } catch {
      value = {};
    }
    cached = { raw, value };
    return value;
  };
  const write = (next: Stored) => {
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      return;
    }
    for (const listener of listeners) listener();
  };
  // A storage event tells the other windows.
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  };
  return {
    read,
    write,
    subscribe,
    use: () => useSyncExternalStore(subscribe, read, read),
  };
}
