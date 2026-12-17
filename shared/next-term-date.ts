/** Academy-wide resumption date keyed by the period being reported. */
export function nextTermDateKey(term: string, session: string): string {
  return `next_term_date:${session}:${term}`;
}
export function validNextTermDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10) === value;
}
export function readNextTermDate(value?: string | null): string | null {
  if (value == null) return null;
  if (!validNextTermDate(value)) throw new Error("Invalid saved next term date");
  return value;
}
