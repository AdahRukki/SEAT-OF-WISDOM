export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const REPORT_MARGIN_MM = 8;
export const CSS_PIXELS_PER_MM = 96 / 25.4;
export const REPORT_WIDTH_PX = (A4_WIDTH_MM - 2 * REPORT_MARGIN_MM) * CSS_PIXELS_PER_MM;
export const REPORT_HEIGHT_PX = (A4_HEIGHT_MM - 2 * REPORT_MARGIN_MM) * CSS_PIXELS_PER_MM;
export const MIN_PRINT_FONT_PT = 8;
export const MIN_PRINT_FONT_PX = MIN_PRINT_FONT_PT * 96 / 72;
export function fitReportToA4(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("Invalid report dimensions");
  }
  const scale = Math.min(1, REPORT_WIDTH_PX / width, REPORT_HEIGHT_PX / height);
  return { scale, width: width * scale, height: height * scale, x: (A4_WIDTH_MM * CSS_PIXELS_PER_MM - width * scale) / 2, y: REPORT_MARGIN_MM * CSS_PIXELS_PER_MM };
}
