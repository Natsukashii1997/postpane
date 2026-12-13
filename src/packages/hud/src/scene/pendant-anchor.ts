/** A pendant ball's place in the canvas's points, which the host turns into a
 * place on the screen from the canvas's own origin. The window may show only
 * the part of the canvas next to the edge and may grow while the host reads
 * where it is, so the window's own points would put the panel hundreds of
 * points off (#725 P2-03). */
export function pendantAnchor(
  ball: { x: number; y: number; width: number; height: number },
  scene: { left: number; top: number } | undefined,
) {
  return {
    x: ball.x - (scene?.left ?? 0),
    y: ball.y - (scene?.top ?? 0),
    width: ball.width,
    height: ball.height,
  };
}
