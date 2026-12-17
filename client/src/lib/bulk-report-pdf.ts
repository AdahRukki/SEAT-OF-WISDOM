import { loadReportContact } from "./report-contact-query";
import { jsPDF } from "jspdf";
import { resolveReportLogo } from "./report-card-assets";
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

/** Shared A4 page capture for both a PDF download and a direct browser print. */
export async function saveOfficialReportsAsA4Pdf(
  reports: OfficialReportExport[],
  filename: string,
  onProgress?: (completed: number, total: number) => void,
  template: ReportTemplateId = "blaq",
  useReportTemplates = false,
  printWindow?: Window,
): Promise<{ smallPrint: string[] }> {
  if (!reports.length) throw new Error("There are no official reports to download");
  // Use one current academy header for the entire batch, even if settings
  // change midway through export. The archived academic payload is untouched.
  const contact = await loadReportContact();
  const pdf = printWindow ? null : new jsPDF({ orientation: "portrait", unit: "mm", format: [A4_WIDTH_MM, A4_HEIGHT_MM], compress: true });
  const logos = new Map<string, string>();
  const smallPrint: string[] = [];
  for (let index = 0; index < reports.length; index++) {
    if (printWindow) assertPrintWindow(printWindow);
    const report = reports[index];
    if (!report.params || !Array.isArray(report.params.subjects)) throw new Error("Report for " + report.studentName + " has no valid archived contents");
    const key = report.params.logoUrl || "";
    let logo = logos.get(key);
    if (!logo) { logo = await resolveReportLogo(report.params.logoUrl); logos.set(key, logo); }
    const page = await renderReportPage({ ...report.params, reportContact: contact }, useReportTemplates ? reportTemplateId(report.params.templateId) : template, logo);
    if (page.belowTargetFontSize) smallPrint.push(report.studentName);
    if (printWindow) {
      assertPrintWindow(printWindow);
      const doc = printWindow.document;
      const image = doc.createElement("img");
      image.className = "report-sheet";
      image.alt = "Report card for " + report.studentName;
      image.src = page.dataUrl;
      doc.getElementById("pages")!.appendChild(image);
      await image.decode();
      doc.getElementById("status")!.textContent = `Prepared ${index + 1} of ${reports.length} reports…`;
    } else if (pdf) {
      if (index > 0) pdf.addPage([A4_WIDTH_MM, A4_HEIGHT_MM], "portrait");
      pdf.addImage(page.dataUrl, "JPEG", 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, "FAST");
    }
    onProgress?.(index + 1, reports.length);
  }
  if (smallPrint.length) console.warn("Some reports required scaling below the 8 pt target:", smallPrint.join(", "));
  if (printWindow) {
    assertPrintWindow(printWindow);
    const doc = printWindow.document;
    doc.body.classList.add("ready");
    doc.getElementById("status")!.textContent = reports.length + " A4 reports ready" +
      (smallPrint.length ? " — review small text on " + smallPrint.length + " report(s)." : ".");
    (doc.getElementById("print") as HTMLButtonElement).disabled = false;
    // A visible button remains available if the browser suppresses automatic printing.
    printWindow.focus();
    printWindow.print();
  } else {
    pdf!.save(safeFilename(filename) + ".pdf");
  }
  return { smallPrint };
}
