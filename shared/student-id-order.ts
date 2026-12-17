/** Natural ascending order of public student IDs (never internal UUIDs).
 * Empty IDs go last. Numeric segments sort as numbers, including legacy SOWA/0001
 * and year-prefixed SOWA/26/0001 identifiers.
 */
export function compareStudentIdNumbers(a?: string | null, b?: string | null): number {
  const left = a?.trim() || "", right = b?.trim() || "";
  if (!left || !right) return left ? -1 : right ? 1 : 0;
  return left.localeCompare(right, "en", { numeric: true, sensitivity: "base" }) || left.localeCompare(right, "en");
}
