// The scene preview (#349, ADR-0001): the sidebar's real HUDScene and hover
// panel on the fixed workplace scenes, so a layout change is checked here on
// every scene instead of in a one-off preview-xxx scaffold.
//   ?scene=<key>  one scene (default: the first)
//   ?panel        also open the hover panel beside the sidebar
//   ?light        light paper
//   ?still        report reduced motion, so a capture is never mid-animation (L-29)
//                 (window.systemStill(on) flips it later, #687)
//   ?calm         the side bar's own 动画 switch off; window.calm(on) flips it (#687)
//   ?pendants     hang 随手记 and 磁盘瘦身 under the sidebar (#794)
import { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import "./preview.css";
import { FormatProvider } from "@agent-hud/ui/format-context";
import { HUDScene, HUDLogo } from "../src/HUDScene";
import { SourceHoverPanel } from "../src/HoverPanel";
import { sidebarSnapshot } from "../src/own-sessions";
import { defaultHUDConfig } from "../src/model";
import { PanelServicesProvider } from "../src/PanelContext";
import { openHandoffCard } from "../src/alerts/HandoffCard";
import { NOW } from "../test/scenes/build";
import { SCENES } from "../test/scenes/scenes";
import type { HUDFlightCommand } from "../src/scene/FlightLayer";

// The scenes are written at one clock; the page runs at it too, so 「3 分钟前」
// reads the same on every visit.
const RealDate = Date;
const offset = NOW - RealDate.now();
class SceneDate extends RealDate {
  constructor(...args: ConstructorParameters<typeof Date> | []) {
    if (args.length) super(...(args as ConstructorParameters<typeof Date>));
    else super(RealDate.now() + offset);
  }
  static now() {
    return RealDate.now() + offset;
  }
}
globalThis.Date = SceneDate as DateConstructor;

const params = new URLSearchParams(location.search);
// The system's less-motion setting, as a page it can flip: ?still starts it
// on, and window.systemStill(on) changes it as the system would, with its
// change event (#687). Always this one list, as a browser keeps it.
let systemStill = params.has("still");
const heard = new Set<() => void>();
const motionQuery = {
  get matches() {
    return systemStill;
  },
  media: "(prefers-reduced-motion: reduce)",
  onchange: null,
  addEventListener: (_: string, listener: () => void) => heard.add(listener),
  removeEventListener: (_: string, listener: () => void) =>
    heard.delete(listener),
  addListener: (listener: () => void) => heard.add(listener),
  removeListener: (listener: () => void) => heard.delete(listener),
  dispatchEvent: () => true,
} as unknown as MediaQueryList;
const realMatchMedia = window.matchMedia.bind(window);
window.matchMedia = (q: string) =>
  q.includes("reduced-motion") ? motionQuery : realMatchMedia(q);
Object.assign(window, {
  systemStill: (on: boolean) => {
    systemStill = on;
    for (const listener of heard) listener();
  },
});

const services = {
  openSession: async () => true,
  query: () => new Promise(() => {}),
  handoffAct: async () => {},
} as never;

function go(next: Record<string, string | null>) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(next))
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  location.href = url.toString();
}

function Preview() {
  const key = params.get("scene") ?? SCENES[0].key;
  const current = SCENES.find((s) => s.key === key) ?? SCENES[0];
  const light = params.has("light");
  const panel = params.has("panel");
  const [height] = useState(() => window.innerHeight - 56);
  // The side bar's own 动画 switch: ?calm starts it off, window.calm(on)
  // flips it while the page runs (#687).
  const [calm, setCalm] = useState(params.has("calm"));
  useEffect(() => void Object.assign(window, { calm: setCalm }), []);
  // The scene's notices arrive just after the sidebar is up, as they would
  // live: the sidebar shows only news that comes after it first looked, so
  // handed in at once they would never show (#409, the receipts).
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setArrived(true), 400);
    return () => clearTimeout(timer);
  }, []);
  // A relay flight on demand (#570): the real flight layer, between Claude and ChatGPT.
  const [flights, setFlights] = useState<HUDFlightCommand[]>([]);
  const fly = (from: string, to: string, falls = false) =>
    setFlights((list) => [
      ...list,
      {
        flight: {
          lane: `${from}|${to}`,
          from,
          to,
          fromLeft: true,
          arrives: false,
          falls,
        },
        sequence: list.length + 1,
        at: performance.now(),
      },
    ]);
  const events = current.snapshot.islandEvents;
  const shown = arrived
    ? {
        ...current.snapshot,
        islandEvents: {
          revision: (events?.revision ?? 0) + 1,
          items: events?.items ?? [],
        },
      }
    : { ...current.snapshot, islandEvents: { revision: 0, items: [] } };
  const config = {
    ...defaultHUDConfig,
    mode: "logos",
    edge: "right",
    offset: 0.4,
    logoSize: 30,
    gapScale: 0.35,
    logoEdgeDistance: 2,
    botLogos: true,
    animations: !calm,
    appearance: light ? "light" : "dark",
  } as typeof defaultHUDConfig;
  const button = (on: boolean) => ({
    font: "13px system-ui",
    padding: "4px 10px",
    border: "1px solid #888",
    borderRadius: 3,
    background: on ? "#22262b" : "transparent",
    color: on ? "#fff" : "#22262b",
    cursor: "pointer",
  });
  return (
    <FormatProvider
      setting="zh"
      quotaDisplay={current.snapshot.settings?.quotaDisplay}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 6,
          alignItems: "center",
          height: 56,
          padding: "0 12px",
          boxSizing: "border-box",
          borderBottom: "1px solid #ccc",
          overflowX: "auto",
        }}
      >
        {SCENES.map((s) => (
          <button
            key={s.key}
            title={s.title}
            style={button(s.key === current.key)}
            onClick={() => go({ scene: s.key })}
          >
            {s.key}
          </button>
        ))}
        <button
          style={button(panel)}
          onClick={() => go({ panel: panel ? null : "" })}
        >
          看板
        </button>
        <button
          style={button(light)}
          onClick={() => go({ light: light ? null : "" })}
        >
          浅色
        </button>
        <button style={button(false)} onClick={() => fly("claude", "chatgpt")}>
          飞：送审
        </button>
        <button style={button(false)} onClick={() => fly("chatgpt", "claude")}>
          飞：回信
        </button>
        <button
          style={button(false)}
          onClick={() => fly("claude", "chatgpt", true)}
        >
          飞：送不出去
        </button>
        <span
          data-scene-title
          style={{ font: "13px system-ui", color: "#555" }}
        >
          {current.title}
        </span>
      </div>
      <PanelServicesProvider value={services}>
        <div
          style={{
            position: "relative",
            width: "100vw",
            height,
            background: light ? "#d9d6cf" : "#1b2440",
          }}
        >
          {panel && (
            <div
              style={{
                position: "absolute",
                top: 12,
                right: 72,
                width: 540,
                maxHeight: height - 24,
                overflow: "auto",
              }}
            >
              <SourceHoverPanel
                config={config}
                snapshot={sidebarSnapshot(current.snapshot)}
                light={light}
                Logo={HUDLogo}
                active
              />
            </div>
          )}
          <HUDScene
            flights={flights}
            snapshot={shown}
            config={config}
            height={height}
            onRequestDecision={() => {}}
            // The foot's links do nothing here but say so (#378).
            onConfigure={() => console.info("[预览台] 打开设置")}
            onStats={() => console.info("[预览台] 打开统计")}
            {...(params.has("pendants") && {
              onFloatNotes: async () => true,
              diskSlim: { installed: true, panelOpen: false },
              onDiskSlim: async () => {},
            })}
          />
        </div>
      </PanelServicesProvider>
    </FormatProvider>
  );
}

// For a capture script: open a relay's card by id, or close it.
Object.assign(window, { openCard: (id: string | null) => openHandoffCard(id) });

ReactDOM.createRoot(document.getElementById("root")!).render(<Preview />);
