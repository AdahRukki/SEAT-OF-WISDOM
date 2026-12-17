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

/** Exactly one full A4 image per student, using the same renderer as preview and print. */
export async function saveOfficialReportsAsA4Pdf(
  reports: OfficialReportExport[],
  filename: string,
  onProgress?: (completed: number, total: number) => void,
  template: ReportTemplateId = "blaq",
  useReportTemplates = false,
): Promise<{ smallPrint: string[] }> {
  if (!reports.length) throw new Error("There are no official reports to download");
  // Use one current academy header for the entire batch, even if settings
  // change midway through export. The archived academic payload is untouched.
  const contact = await loadReportContact();
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: [A4_WIDTH_MM, A4_HEIGHT_MM], compress: true });
  const logos = new Map<string, string>();
  const smallPrint: string[] = [];
  for (let index = 0; index < reports.length; index++) {
    const report = reports[index];
    if (!report.params || !Array.isArray(report.params.subjects)) throw new Error("Report for " + report.studentName + " has no valid archived contents");
    const key = report.params.logoUrl || "";
    let logo = logos.get(key);
    if (!logo) { logo = await resolveReportLogo(report.params.logoUrl); logos.set(key, logo); }
    const page = await renderReportPage({ ...report.params, reportContact: contact }, useReportTemplates ? reportTemplateId(report.params.templateId) : template, logo);
    if (page.belowTargetFontSize) smallPrint.push(report.studentName);
    if (index > 0) pdf.addPage([A4_WIDTH_MM, A4_HEIGHT_MM], "portrait");
    pdf.addImage(page.dataUrl, "JPEG", 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, "FAST");
    onProgress?.(index + 1, reports.length);
  }
  if (smallPrint.length) console.warn("Some reports required scaling below the 8 pt target:", smallPrint.join(", "));
  pdf.save(safeFilename(filename) + ".pdf");
  return { smallPrint };
}
