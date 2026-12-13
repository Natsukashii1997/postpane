import { useEffect, useRef } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { HUDEdge } from "@agent-hud/hud/model";
import { call } from "./native.ts";
import {
  DepthFollower,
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
/** How long after a refused request the depth is asked again. */
const RETRY_MS = 500;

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
 * the sidebar has been still for a moment (`DepthFollower`). After a drag,
 * counted by `generation`, the host may hold the whole canvas: a first
 * narrowing then waits for the sidebar to be still too. */
export function useHUDDepth(
  edge: HUDEdge,
  enabled: boolean,
  generation: number,
) {
  const lastGeneration = useRef(generation);
  useEffect(() => {
    const patient = lastGeneration.current !== generation;
    lastGeneration.current = generation;
    if (!enabled || !isTauri()) return;
    let again: ReturnType<typeof setTimeout> | null = null;
    let frame = 0;
    let disposed = false;
    const follower = new DepthFollower({
      send: (depth) =>
        call("hud_set_depth", { depth }).catch((error) => {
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
      patient,
    });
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
    queue();
    return () => {
      disposed = true;
      follower.stop();
      observer.disconnect();
      stopMotion();
      window.removeEventListener("resize", queue);
      cancelAnimationFrame(frame);
      if (again) clearTimeout(again);
    };
  }, [edge, enabled, generation]);
}
