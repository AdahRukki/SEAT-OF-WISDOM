import html2pdf from "html2pdf.js";
import { resolveReportLogo } from "./report-card-assets";
import { generateReportCardHtml, type ReportCardParams, type ReportTemplateId } from "./report-card-template";

export interface OfficialReportExport {
  reportId: string;
  studentName: string;
  className: string;
  term: string;
  session: string;
  version: number;
  params: ReportCardParams;
}

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const MARGIN_MM = 8;

function safeFilename(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 100);
}

function waitForImages(element: HTMLElement): Promise<void> {
  return Promise.all(Array.from(element.querySelectorAll("img")).map(image => {
    if (image.complete) return Promise.resolve();
    return new Promise<void>(resolve => {
      const done = () => resolve();
      image.addEventListener("load", done, { once: true });
      image.addEventListener("error", done, { once: true });
      // Missing logos or temporarily unavailable signatures must not stall
      // a whole-class PDF indefinitely.
      setTimeout(done, 7000);
    });
  })).then(() => undefined);
}

/**
 * Generate a SINGLE PDF containing one student per A4 portrait page.
 *
 * Render each official snapshot independently and scale the resulting canvas
 * to fit A4. This prevents page breaks halfway through a student's report and
 * stops changed live scores from altering previously issued reports.
 *
 * Rendering is sequential so a large class does not hold dozens of large
 * html2canvas bitmaps in memory simultaneously.
 */
export async function saveOfficialReportsAsA4Pdf(
  reports: OfficialReportExport[],
  filename: string,
  onProgress?: (completed: number, total: number) => void,
  template: ReportTemplateId = "blaq",
): Promise<void> {
  if (!reports.length) throw new Error("There are no official reports to download");

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = [
    "position: absolute",
    "left: -100000px",
    "top: 0",
    "width: 760px",
    "background: #ffffff",
    "pointer-events: none",
  ].join(";");

  document.body.appendChild(host);
  try {
    // html2pdf already bundles jsPDF in the app. Start with a blank A4
    // document so that each report canvas can be placed on exactly one page.
    // Avoid a new package dependency or a second PDF rendering engine.
    const blank = document.createElement("div");
    blank.style.cssText = "width:10px;height:10px;background:white";
    host.appendChild(blank);
    const pdf: any = await html2pdf().set({
      margin: 0,
      html2canvas: { scale: 1 },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
    }).from(blank).toPdf().get("pdf");
    host.removeChild(blank);
    if (!pdf || typeof pdf.addImage !== "function" || typeof pdf.addPage !== "function") {
      throw new Error("The A4 PDF renderer is unavailable");
    }

    const logos = new Map<string, string>();
    for (let index = 0; index < reports.length; index++) {
      const report = reports[index];
      if (!report.params || !Array.isArray(report.params.subjects)) {
        throw new Error(`Report for ${report.studentName} has no valid archived contents`);
      }
      const logoKey = report.params.logoUrl || "";
      let logoUrl = logos.get(logoKey);
      if (!logoUrl) {
        logoUrl = await resolveReportLogo(report.params.logoUrl);
        logos.set(logoKey, logoUrl);
      }
      const parsed = new DOMParser().parseFromString(
        generateReportCardHtml({ ...report.params, logoUrl }, template), "text/html",
      );
      const source = parsed.querySelector(".report-card");
      if (!source) throw new Error(`Unable to render the report for ${report.studentName}`);

      host.replaceChildren();
      const style = parsed.querySelector("style");
      if (style) host.appendChild(document.importNode(style, true));
      const element = document.importNode(source, true) as HTMLElement;
      // Render at the actual template width, without print shadows/margins.
      element.style.width = "760px";
      element.style.maxWidth = "none";
      element.style.margin = "0";
      element.style.boxShadow = "none";
      host.appendChild(element);
      await waitForImages(element);
      if ("fonts" in document) await document.fonts.ready;

      const canvas: HTMLCanvasElement = await html2pdf().set({
        margin: 0,
        html2canvas: {
          scale: 1.7,
          useCORS: true,
          allowTaint: false,
          backgroundColor: "#ffffff",
          windowWidth: 1000,
        },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      }).from(element).toCanvas().get("canvas");

      if (!canvas?.width || !canvas?.height) {
        throw new Error(`PDF rendering failed for ${report.studentName}`);
      }
      // Preserve aspect ratio: every student's complete report occupies ONE
      // A4 portrait page, including reports with more subjects.
      const maxWidth = A4_WIDTH_MM - MARGIN_MM * 2;
      const maxHeight = A4_HEIGHT_MM - MARGIN_MM * 2;
      const scale = Math.min(maxWidth / canvas.width, maxHeight / canvas.height);
      const pageWidth = canvas.width * scale;
      const pageHeight = canvas.height * scale;
      const x = (A4_WIDTH_MM - pageWidth) / 2;
      const y = MARGIN_MM;
      if (index > 0) pdf.addPage("a4", "portrait");
      // html2canvas does not consistently support CSS image filters. Guarantee
      // a genuine grayscale output for monochrome reports, including logo/photos.
      if (element.classList.contains("mono-report")) {
        const context = canvas.getContext("2d");
        if (context) {
          const image = context.getImageData(0, 0, canvas.width, canvas.height);
          for (let i = 0; i < image.data.length; i += 4) {
            const grey = Math.round(0.299 * image.data[i] + 0.587 * image.data[i + 1] + 0.114 * image.data[i + 2]);
            image.data[i] = image.data[i + 1] = image.data[i + 2] = grey;
          }
          context.putImageData(image, 0, 0);
        }
      }
      pdf.addImage(canvas.toDataURL("image/jpeg", 0.94), "JPEG",
        x, y, pageWidth, pageHeight, undefined, "FAST");
      // Free the bitmap before starting the next student's report.
      canvas.width = 0;
      canvas.height = 0;
      onProgress?.(index + 1, reports.length);
    }

    // Browser download; no popup and no print-dialog interaction required.
    pdf.save(safeFilename(filename) + ".pdf");
  } finally {
    host.remove();
  }
}
