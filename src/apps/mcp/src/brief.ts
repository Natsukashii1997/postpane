/** The most characters of one text a listing keeps. */
export const KEPT = 500;

/** `value` with every text longer than `KEPT` cut to its start and saying how
 * long it was; everything else as it is. Listings carry whole prompts and
 * answers, one of them 178,640 characters long (#765), and an agent could not
 * take the listing in at all. */
export function brief(value: unknown): unknown {
  if (typeof value === "string") {
    if (value.length <= KEPT) return value;
    // By characters, so none is cut in half.
    const characters = Array.from(value);
    return characters.length <= KEPT
      ? value
      : `${characters.slice(0, KEPT).join("")}…（共 ${characters.length} 字，只留开头）`;
  }
  if (Array.isArray(value)) return value.map(brief);
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, brief(item)]),
    );
  return value;
}
