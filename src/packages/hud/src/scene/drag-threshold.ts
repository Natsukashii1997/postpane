/** How far, in points, the pointer moves while pressed before a press on the
 * strip picks the sidebar up. */
const PICKUP = 6;

/** Whether the pointer moved far enough on the screen to pick the sidebar
 * up. Screen points, not the window's: a window that grows under a pressed
 * pointer (the sidebar's does, #720) moves its own coordinates by hundreds of
 * points while the pointer has not moved (#725 P2-01). */
export function pickedUp(
  press: { screenX: number; screenY: number },
  move: { screenX: number; screenY: number },
): boolean {
  return (
    Math.hypot(move.screenX - press.screenX, move.screenY - press.screenY) >=
    PICKUP
  );
}
