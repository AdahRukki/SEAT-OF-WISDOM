import { loadReportContact } from "./report-contact-query";
import { jsPDF } from "jspdf";
import { resolveReportLogo, resolveReportImage } from "./report-card-assets";
import { renderReportPage } from "./report-page-renderer";
import type { ReportCardParams, ReportTemplateId } from "./report-card-template";
import { A4_WIDTH_MM, A4_HEIGHT_MM } from "@shared/report-paper";
import { reportTemplateId } from "@shared/report-templates";

export interface OfficialReportExport {
  reportId: string;
  studentName: string;
  className: string;
  term: string;
  session: string;
  version: number;
  params: ReportCardParams;
}
function safeFilename(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 100) || "Report";
}

/** Open synchronously from the click, before fetching or rendering any reports. */
export function openBatchReportPrintWindow(): Window {
  const popup = window.open("", "_blank");
  if (!popup) throw new Error("Allow pop-ups for this site, then click Print Selected again.");
  popup.opener = null;
  const doc = popup.document;
  doc.open();
  doc.write('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Print report cards</title><style>@page{size:A4 portrait;margin:0}html,body{margin:0;padding:0;background:#fff}#toolbar{position:sticky;top:0;padding:12px;background:white;border-bottom:1px solid #aaa;text-align:center;font:14px system-ui}#toolbar button{padding:8px 16px;margin-left:10px}#pages{display:none}body.ready #pages{display:block}.report-sheet{display:block;width:210mm;height:297mm;max-width:none;margin:0 auto;break-inside:avoid;page-break-inside:avoid}.report-sheet:not(:last-child){break-after:page;page-break-after:always}@media screen{.report-sheet{max-width:100%;height:auto;margin:12px auto;box-shadow:0 0 5px #aaa}}@media print{#toolbar{display:none}body:not(.ready) #pages{display:none!important}.report-sheet{margin:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}}</style></head><body><div id="toolbar"><span id="status" role="status">Preparing selected reports…</span><button id="print" disabled>Print reports</button></div><main id="pages"></main></body></html>');
  doc.close();
  doc.getElementById("print")!.addEventListener("click", () => popup.print());
  return popup;
}

function assertPrintWindow(popup: Window) {
  if (popup.closed) throw new Error("The print window was closed. Select Print again.");
}

type BatchExportOptions = {
  onProgress?: (message: string) => void;
  onPage?: (completed: number, total: number) => void;
  template?: ReportTemplateId;
  useReportTemplates?: boolean;
  printWindow?: Window;
};

const yieldToBrowser = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** Stream small snapshot groups into one PDF. Never save or show a partial
 * batch if a request, layout or page render fails. */
export async function exportReportBatches(
  batches: AsyncIterable<OfficialReportExport[]>,
  total: number,
  filename: string,
  options: BatchExportOptions = {},
): Promise<{ smallPrint: string[] }> {
  if (!total) throw new Error("There are no reports to download");
  const { printWindow, onProgress, onPage, template = "blaq", useReportTemplates = false } = options;
  const reportProgress = (message: string) => {
    onProgress?.(message);
    if (printWindow) {
      assertPrintWindow(printWindow);
      printWindow.document.getElementById("status")!.textContent = message;
    }
  };
  reportProgress("Loading reports…");
  // Use one current academy header for the entire batch. The archived
  // academic payload is untouched.
  const contact = await loadReportContact();
  const pdf = printWindow ? null : new jsPDF({ orientation: "portrait", unit: "mm", format: [A4_WIDTH_MM, A4_HEIGHT_MM], compress: true });
  const logos = new Map<string, string>();
  const stamps = new Map<string, string>();
  const printUrls: string[] = [];
  const releasePrintUrls = () => {
    for (const url of printUrls.splice(0)) URL.revokeObjectURL(url);
  };
  if (printWindow) printWindow.addEventListener("pagehide", releasePrintUrls, { once: true });
  const smallPrint: string[] = [];
  let completed = 0;
  try {
    for await (const reports of batches) {
      if (completed + reports.length > total) throw new Error("Too many reports were returned. Refresh the selection and try again.");
      for (const report of reports) {
        if (printWindow) assertPrintWindow(printWindow);
        if (!report.params || !Array.isArray(report.params.subjects)) throw new Error("Report for " + report.studentName + " has no valid contents");
        reportProgress(`Rendering ${completed + 1} of ${total}…`);
        await yieldToBrowser();
        try {
          const key = report.params.logoUrl || "";
          let logo = logos.get(key);
          if (!logo) { logo = await resolveReportLogo(report.params.logoUrl); logos.set(key, logo); }
          const stampKey = report.params.principalSignatureUrl || "/principal-stamp.png";
          let stamp = stamps.get(stampKey);
          if (total > 1 && !stamp) {
            stamp = (await resolveReportImage(stampKey)) || stampKey;
            stamps.set(stampKey, stamp);
          }
          const page = await renderReportPage(
            { ...report.params, reportContact: contact, ...(stamp ? { principalSignatureUrl: stamp } : {}) },
            useReportTemplates ? reportTemplateId(report.params.templateId) : template,
            logo, { blob: true, batch: total > 1 }
          );
          if (page.belowTargetFontSize) smallPrint.push(report.studentName);
          if (printWindow) {
            assertPrintWindow(printWindow);
            const doc = printWindow.document;
            const image = doc.createElement("img");
            image.className = "report-sheet";
            image.alt = "Report card for " + report.studentName;
            const url = URL.createObjectURL(page.blob);
            printUrls.push(url);
            image.src = url;
            doc.getElementById("pages")!.appendChild(image);
            await image.decode();
          } else if (pdf) {
            if (completed > 0) pdf.addPage([A4_WIDTH_MM, A4_HEIGHT_MM], "portrait");
            const bytes = new Uint8Array(await page.blob.arrayBuffer());
            pdf.addImage(bytes, "JPEG", 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, "report-page-" + completed, "NONE");
          }
          completed++;
          onPage?.(completed, total);
        } catch (error) {
          throw new Error("Could not prepare " + report.studentName + ": " + (error instanceof Error ? error.message : String(error)));
        }
      }
      if (completed < total) reportProgress(`Loading next reports · ${completed} of ${total} ready…`);
      await yieldToBrowser();
    }
    if (completed !== total) throw new Error("Some selected reports are missing. No incomplete PDF was saved.");
    if (smallPrint.length) console.warn("Some reports required scaling below the 8 pt target:", smallPrint.join(", "));
    reportProgress(printWindow ? "Opening print preview…" : `Saving PDF · ${total} pages…`);
    await yieldToBrowser();
    if (printWindow) {
      assertPrintWindow(printWindow);
      const doc = printWindow.document;
      doc.body.classList.add("ready");
      doc.getElementById("status")!.textContent = total + " A4 reports ready" +
        (smallPrint.length ? " — review small text on " + smallPrint.length + " report(s)." : ".");
      (doc.getElementById("print") as HTMLButtonElement).disabled = false;
      // A visible button remains available if automatic printing is suppressed.
      printWindow.focus();
      printWindow.print();
    } else {
      pdf!.save(safeFilename(filename) + ".pdf");
    }
    return { smallPrint };
  } catch (error) {
    releasePrintUrls();
    throw error;
  }
}

/** Keep the single-report API and all existing callers on the same renderer. */
export async function saveOfficialReportsAsA4Pdf(
  reports: OfficialReportExport[],
  filename: string,
  onProgress?: (completed: number, total: number) => void,
  template: ReportTemplateId = "blaq",
  useReportTemplates = false,
  printWindow?: Window,
): Promise<{ smallPrint: string[] }> {
  async function* singleBatch() { yield reports; }
  return exportReportBatches(singleBatch(), reports.length, filename, { onPage: onProgress, template, useReportTemplates, printWindow });
}
