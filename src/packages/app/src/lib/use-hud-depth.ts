import { useEffect, useRef } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { HUDEdge } from "@agent-hud/hud/model";
import { call } from "./native.ts";
import {
  DepthFollower,
  type DepthReply,
  type DepthReport,
} from "./depth-follower.ts";
import {
  moving,
  paintsItself,
  reachFromEdge,
  relevantChange,
  wantedDepth,
  watchMotion,
  type Box,
} from "./hud-depth.ts";

/** How long the sidebar stays still before its window shrinks behind it. */
const SETTLE_MS = 900;
/** How often a sidebar in motion is looked at again until it stops. */
const MOTION_MS = 200;
/** How long after a refused request the depth is asked again, at first and
 * at most: each refusal of the same depth doubles the wait. */
const RETRY_MS = 500;
const RETRY_MAX_MS = 5000;
/** How many times one depth is tried before it waits for something to change. */
const RETRY_LIMIT = 6;

/** Everything drawn on the sidebar now: each element that paints something
 * of its own. The measuring copy and screen-reader text draw nothing. */
function drawn(scene: HTMLElement): Box[] {
  const copy = scene.querySelector("[data-hud-measurement]");
  const parts: Box[] = [];
  for (const element of scene.querySelectorAll("*")) {
    if (copy?.contains(element) || element.closest(".sr-only")) continue;
    const svg = element.closest("svg");
    if (svg && svg !== element) continue;
    const box = element.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) continue;
    const text = [...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? "")
      .join("");
    if (paintsItself(element.tagName, text, getComputedStyle(element)))
      parts.push(box);
  }
  return parts;
}

/** Keeps the sidebar's window only as deep as what it draws (#720). It grows
 * at once, to the whole canvas the moment the pointer starts to open the
 * panel, while anything slides or flies, and for a drag; it shrinks only after
 * the sidebar has been still for a moment. The host says where the window
 * is (`DepthFollower`); after a drag, counted by `generation`, the follower
 * asks it again. */
export function useHUDDepth(
  edge: HUDEdge,
  enabled: boolean,
  generation: number,
  report?: DepthReport,
) {
  const current = useRef<DepthFollower | null>(null);
  const latest = useRef(report);
  latest.current = report;
  // Where the host says the window is, with every geometry it sends: it may
  // have placed the window on its own (#725 P2-08).
  useEffect(() => {
    if (report) current.current?.hostSaid(report);
  }, [report?.revision]);
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    let again: ReturnType<typeof setTimeout> | null = null;
    let frame = 0;
    let disposed = false;
    const follower = new DepthFollower({
      request: (depth, epoch) =>
        call<DepthReply>("hud_set_depth", { depth, epoch }).catch((error) => {
          if (!disposed) console.error("HUD depth update failed", error);
          throw error;
        }),
      timers: {
        set: (run, ms) => setTimeout(run, ms),
        clear: (handle) =>
          clearTimeout(handle as ReturnType<typeof setTimeout>),
      },
      remeasure: () => {
        if (!disposed) measure(true);
      },
      settleMs: SETTLE_MS,
      retryMs: RETRY_MS,
      retryMaxMs: RETRY_MAX_MS,
      retryLimit: RETRY_LIMIT,
    });
    current.current = follower;
    const measure = (settled: boolean) => {
      const scene = document.querySelector<HTMLElement>(".hud-scene");
      if (!scene) return;
      const open =
        scene.dataset.hover !== "collapsed" || scene.dataset.pinned === "true";
      const busy =
        open ||
        scene.querySelector(".hud-flight") !== null ||
        moving(
          document.getAnimations(),
          (target) => target instanceof Node && scene.contains(target),
        );
      if (busy && !open && !again)
        again = setTimeout(() => {
          again = null;
          if (!disposed) measure(false);
        }, MOTION_MS);
      follower.follow(
        busy
          ? null
          : wantedDepth(
              false,
              reachFromEdge(edge, scene.getBoundingClientRect(), drawn(scene)),
            ),
        settled,
      );
    };
    const queue = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!disposed) measure(false);
      });
    };
    // The pointer starting to open the panel, or a pin, is answered at once:
    // the window must be whole before the panel grows. A bot's own pose on
    // its canvas wakes nothing.
    const observer = new MutationObserver((records) => {
      if (records.some((record) => record.attributeName?.startsWith("data-")))
        measure(false);
      else if (records.some(relevantChange)) queue();
    });
    const root = document.getElementById("root");
    if (root)
      observer.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["style", "class", "data-hover", "data-pinned"],
      });
    // A CSS transition starting holds the whole canvas at once; its end lets
    // the sidebar measure again.
    const stopMotion = watchMotion(document, () => measure(false), queue);
    window.addEventListener("resize", queue);
    follower.start();
    if (latest.current) follower.hostSaid(latest.current);
    queue();
    return () => {
      disposed = true;
      follower.stop();
      if (current.current === follower) current.current = null;
      observer.disconnect();
      stopMotion();
      window.removeEventListener("resize", queue);
      cancelAnimationFrame(frame);
      if (again) clearTimeout(again);
    };
  }, [edge, enabled, generation]);
}
