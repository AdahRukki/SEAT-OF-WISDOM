// Payment input rules shared by the browser and server.
export function lagosPaymentDateKey(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
export function toPaymentCents(value: number): number {
  return Math.round(value * 100);
}
export function isValidPaymentAmount(value: number): boolean {
  return Number.isFinite(value) && value > 0 && value <= 9_999_999_999.99 && Number(value.toFixed(2)) === value;
}
