import type { ReactNode } from "react";
import type { HUDConfig } from "@agent-hud/hud/model";
import type { NativeHUDGeometry } from "./lib/use-hud-geometry";
import { useHUDDepth } from "./lib/use-hud-depth";
import { follows, inCanvas } from "./lib/hud-depth.ts";

/** Where `element` is in the canvas's points, which the host's pointer uses:
 * the window may show only the part of the canvas next to the edge. */
export function inCanvasPoints(element: Element) {
  const scene = document.querySelector(".hud-scene")?.getBoundingClientRect();
  return inCanvas(element.getBoundingClientRect(), scene);
}

/** The sidebar laid out on its whole canvas, held against its edge. The
 * window may show only the part next to the edge (`useHUDDepth`, #720); a
 * window that grows or shrinks never moves what is drawn against the edge. */
export function HUDCanvas({
  geometry,
  config,
  drag,
  children,
}: {
  geometry: NativeHUDGeometry | null;
  config: Pick<HUDConfig, "mode" | "edge">;
  /** Counts finished drags: after one the depth is asked again. */
  drag: number;
  children: ReactNode;
}) {
  const edge = config.mode === "notch" ? "top" : config.edge;
  useHUDDepth(edge, follows(geometry), drag, geometry?.depth);
  // Always the same element, so the sidebar is not drawn anew when the
  // first geometry arrives.
  return (
    <div
      className="hud-canvas"
      style={
        geometry
          ? {
              position: "fixed",
              width: geometry.canvas.width,
              height: geometry.canvas.height,
              ...(edge === "bottom" ? { bottom: 0 } : { top: 0 }),
              ...(edge === "right" ? { right: 0 } : { left: 0 }),
            }
          : { position: "fixed", inset: 0 }
      }
    >
      {children}
    </div>
  );
}
