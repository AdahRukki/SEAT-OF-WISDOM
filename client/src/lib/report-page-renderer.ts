import html2canvas from "html2canvas";
import { resolveReportLogo } from "./report-card-assets";
import { generateReportCardHtml, type ReportCardParams, type ReportTemplateId } from "./report-card-template";
import { A4_WIDTH_MM, A4_HEIGHT_MM, CSS_PIXELS_PER_MM, REPORT_WIDTH_PX, REPORT_HEIGHT_PX, MIN_PRINT_FONT_PX, MIN_PRINT_FONT_PT, fitReportToA4 } from "@shared/report-paper";

export interface RenderedReportPage {
  dataUrl: string;
  widthMm: number;
  heightMm: number;
  scale: number;
  belowTargetFontSize: boolean;
}
export interface RenderedReportBlob extends Omit<RenderedReportPage, "dataUrl"> {
  blob: Blob;
}
const RASTER_SCALE = 2.5;
const BATCH_RASTER_SCALE = 2;
type ReportRenderOptions = { blob: true; batch: boolean };

async function waitForImages(root: HTMLElement) {
  await Promise.all(Array.from(root.querySelectorAll("img")).map(async image => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([image.decode().catch(() => undefined), new Promise<void>(resolve => { timer = setTimeout(resolve, 7000); })]);
    } finally { if (timer !== undefined) clearTimeout(timer); }
  }));
}

async function renderPage(params: ReportCardParams, template: ReportTemplateId, logoUrl: string, options?: ReportRenderOptions): Promise<RenderedReportPage | RenderedReportBlob> {
  // Isolate report CSS from the portal; no untrusted scripts can run in the frame.
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-10000px;top:0;border:0;width:" + Math.ceil(REPORT_WIDTH_PX) + "px;height:" + Math.ceil(REPORT_HEIGHT_PX) + "px;pointer-events:none";
  const html = generateReportCardHtml({ ...params, logoUrl }, template)
    .replace(/<link\b[^>]*>/gi, "");
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Report layout could not be loaded")), 10000);
      frame.onload = () => { clearTimeout(timeout); resolve(); };
      frame.srcdoc = html;
      document.body.appendChild(frame);
    });
    const doc = frame.contentDocument;
    if (!doc) throw new Error("Report preview is unavailable");
    const element = doc.querySelector<HTMLElement>(".report-card");
    if (!element) throw new Error("Report card has no layout");
    // Give the canvas renderer an ordinary block line box inside every table
    // cell. This avoids table-cell baseline offsets drawing text on borders,
    // including wrapped subject names and the identity/attendance tables.
    for (const cell of Array.from(element.querySelectorAll<HTMLTableCellElement>("td, th"))) {
      const content = doc.createElement("div");
      content.className = "report-cell-content";
      while (cell.firstChild) content.appendChild(cell.firstChild);
      cell.appendChild(content);
    }
    // Use local fonts, and lift tiny legacy labels to the 8 pt target before fitting.
    for (const node of Array.from(element.querySelectorAll<HTMLElement>("*"))) {
      if (!Array.from(node.childNodes).some(child => child.nodeType === 3 && child.textContent?.trim())) continue;
      const size = parseFloat(doc.defaultView!.getComputedStyle(node).fontSize);
      if (size < MIN_PRINT_FONT_PX) node.style.setProperty("font-size", MIN_PRINT_FONT_PX + "px", "important");
    }
    await waitForImages(element);
    if (doc.fonts) await doc.fonts.ready;
    const measure = () => ({ width: Math.ceil(Math.max(element.getBoundingClientRect().width, element.scrollWidth)), height: Math.ceil(Math.max(element.getBoundingClientRect().height, element.scrollHeight)) });
    let dimensions = measure();
    if (dimensions.height > REPORT_HEIGHT_PX || dimensions.width > REPORT_WIDTH_PX + 1) {
      element.classList.add("report-fit-compact");
      dimensions = measure();
    }
    // Measure the actual expanded rows before fitting; scale the whole page
    // rather than compressing individual lines to force the A4 height.
    const fit = fitReportToA4(dimensions.width, dimensions.height);
    // Normal batch pages print at 192 DPI; keep 240 DPI for dense pages and
    // individual previews/downloads so smaller text stays sharp.
    const belowTargetFontSize = fit.scale * MIN_PRINT_FONT_PT < MIN_PRINT_FONT_PT - 0.15;
    const rasterScale = options?.batch && !belowTargetFontSize ? BATCH_RASTER_SCALE : RASTER_SCALE;
    const captured = await html2canvas(element, {
      scale: rasterScale, useCORS: true, allowTaint: false,
      backgroundColor: "#ffffff", width: dimensions.width, height: dimensions.height,
      windowWidth: Math.ceil(REPORT_WIDTH_PX), windowHeight: Math.max(dimensions.height, Math.ceil(REPORT_HEIGHT_PX)),
      logging: false,
    });
    if (!captured.width || !captured.height) throw new Error("Report rendering failed");
    const page = document.createElement("canvas");
    try {
      page.width = Math.round(A4_WIDTH_MM * CSS_PIXELS_PER_MM * rasterScale);
      page.height = Math.round(A4_HEIGHT_MM * CSS_PIXELS_PER_MM * rasterScale);
      const context = page.getContext("2d");
      if (!context) throw new Error("A4 rendering is unavailable");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, page.width, page.height);
      // Let the browser do grayscale during the draw instead of reading
      // millions of pixels back to JavaScript on every report.
      let nativeGrayscale = false;
      if (typeof context.filter === "string") {
        context.filter = "grayscale(1)";
        nativeGrayscale = context.filter !== "none";
      }
      context.drawImage(captured, fit.x * rasterScale, fit.y * rasterScale, fit.width * rasterScale, fit.height * rasterScale);
      captured.width = 0; captured.height = 0;
      if (!nativeGrayscale) {
        // Older Safari/browser fallback: preserve the monochrome guarantee.
        const pixels = context.getImageData(0, 0, page.width, page.height);
        for (let i = 0; i < pixels.data.length; i += 4) {
          const grey = Math.round(0.299 * pixels.data[i] + 0.587 * pixels.data[i+1] + 0.114 * pixels.data[i+2]);
          pixels.data[i] = pixels.data[i+1] = pixels.data[i+2] = grey;
        }
        context.putImageData(pixels, 0, 0);
      }
      const geometry = { widthMm: A4_WIDTH_MM, heightMm: A4_HEIGHT_MM, scale: fit.scale, belowTargetFontSize };
      const quality = options?.batch && !belowTargetFontSize ? 0.92 : 0.96;
      if (options?.blob) {
        // Binary JPEG avoids the large base64 strings and extra copies
        // that previously accumulated while assembling whole-school PDFs.
        const blob = await new Promise<Blob>((resolve, reject) => page.toBlob(
          result => result ? resolve(result) : reject(new Error("Could not encode the report page")),
          "image/jpeg", quality
        ));
        return { ...geometry, blob };
      }
      return { ...geometry, dataUrl: page.toDataURL("image/jpeg", quality) };
    } finally {
      captured.width = 0; captured.height = 0;
      page.width = 0; page.height = 0;
    }
  } finally { frame.remove(); }
}

// Serialize capture to limit memory use when a preview and bulk export overlap.
let renderQueue: Promise<unknown> = Promise.resolve();
export function renderReportPage(params: ReportCardParams, template?: ReportTemplateId, resolvedLogo?: string): Promise<RenderedReportPage>;
export function renderReportPage(params: ReportCardParams, template: ReportTemplateId, resolvedLogo: string, options: ReportRenderOptions): Promise<RenderedReportBlob>;
export function renderReportPage(params: ReportCardParams, template: ReportTemplateId = "blaq", resolvedLogo?: string, options?: ReportRenderOptions): Promise<RenderedReportPage | RenderedReportBlob> {
  const job = renderQueue.then(async () => renderPage(params, template, resolvedLogo || await resolveReportLogo(params.logoUrl), options));
  renderQueue = job.catch(() => undefined);
  return job;
}

/** Print only the already-rendered A4 page. Its white 8 mm margins are embedded. */
export function printRenderedReportPage(page: RenderedReportPage): boolean {
  const popup = window.open("", "_blank");
  if (!popup) return false;
  popup.opener = null;
  const doc = popup.document;
  doc.open();
  doc.write('<!doctype html><html><head><title>Print report card</title><style>@page{size:A4 portrait;margin:0}html,body{margin:0;padding:0;background:white}img{display:block;width:210mm;height:297mm;max-width:none} @media screen{img{max-width:100%;height:auto;margin:auto}} @media print{html,body{width:210mm;height:297mm;overflow:hidden}img{break-inside:avoid;print-color-adjust:exact;-webkit-print-color-adjust:exact}}</style></head><body></body></html>');
  doc.close();
  const image = doc.createElement("img");
  image.alt = "A4 student report";
  image.onload = () => { popup.focus(); popup.print(); };
  image.src = page.dataUrl;
  doc.body.appendChild(image);
  return true;
}
