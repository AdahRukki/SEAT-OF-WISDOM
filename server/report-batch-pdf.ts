import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { generateReportCardHtml } from "../client/src/lib/report-card-template";
import { reportTemplateId } from "@shared/report-templates";
import type { ReportContact } from "@shared/report-contact";
import { createReportAssetLoader } from "./report-pdf-assets";
import { createReportPdfDocument, type PdfLayoutReport } from "./report-pdf-document";
import { printReportDocument, ServerPdfUnavailable } from "./report-pdf-chromium";
import { createReportPdfCache } from "./report-pdf-cache";
import { assertCompleteReportPdfPages } from "./report-pdf-verification";
import type { ReportPdfSnapshot } from "./report-pdf-data";
import { MAX_SERVER_REPORT_PDF_PAGES } from "@shared/server-report-pdf";

const cache = createReportPdfCache();
let busy = false;
// The entire read/asset/render operation has one VPS slot. No unlimited
// browser processes or unbounded queue competing with school operations.
export function acquireReportPdfSlot(): (()=>void) | null {
  if (busy) return null;
  busy = true;
  let released = false;
  return () => { if (!released) { released = true; busy = false; } };
}

export async function renderServerReportPdf(reports: ReportPdfSnapshot[], options: {
  scope: string; contact: ReportContact; academyLogo?: string; authorization?: string; executable: string; signal: AbortSignal;
}): Promise<{pdf:Buffer; smallPrint:number; cacheHit:boolean}> {
  if (!reports.length || reports.length > MAX_SERVER_REPORT_PDF_PAGES) throw new ServerPdfUnavailable("The report batch exceeds the server page limit");
  const { contact, academyLogo, authorization, signal, executable, scope } = options;
  const loader = createReportAssetLoader(authorization,signal);
  const layout: PdfLayoutReport[] = [];
  for (let offset=0; offset<reports.length; offset+=4) {
    if (signal.aborted) throw new ServerPdfUnavailable("Server PDF rendering was cancelled");
    const batch = await Promise.allSettled(reports.slice(offset,offset+4).map(async report => {
      const params = report.params;
      const template = reportTemplateId(params.templateId);
      const images = await Promise.allSettled([
        loader.logo(params.logoUrl,academyLogo),
        loader.required(params.principalSignatureUrl || "/principal-stamp.png"),
        template !== "classic" && params.studentPhotoUrl ? loader.required(params.studentPhotoUrl) : Promise.resolve(null),
      ]);
      const [logo, stamp, photo] = images.map(image => {
        if (image.status === "rejected") throw image.reason;
        return image.value;
      });
      return { name:report.studentName, html:generateReportCardHtml({
        ...params, reportContact:contact, logoUrl:logo, principalSignatureUrl:stamp, studentPhotoUrl:photo
      },template) };
    }));
    for (const item of batch) {
      if (item.status === "rejected") throw item.reason;
      layout.push(item.value);
    }
  }
  if (signal.aborted) throw new ServerPdfUnavailable("Server PDF rendering was cancelled");
  // Authorization and fresh snapshot/asset contents are read before every
  // lookup. Include scope, order, versions, current contact and exact artwork
  // bytes through the generated markup and content-hashed asset keys.
  const key = createHash("sha256").update(JSON.stringify(["a4-layout-v2",scope, reports.map(r=>[r.reportId,r.version]),layout])).digest("hex");
  const cached = cache.get(key);
  if (cached) return { ...cached, cacheHit:true };
  const html = createReportPdfDocument(layout,loader.assets);
  let result: Awaited<ReturnType<typeof printReportDocument>>;
  try { result = await printReportDocument(html,reports.length,signal,executable); }
  catch (error) {
    if (error instanceof ServerPdfUnavailable) throw error;
    throw new ServerPdfUnavailable("Chromium could not start or render the batch");
  }
  // Verify the page count AND lower-page contents before returning/caching.
  // A clipped report can otherwise have a perfectly valid page count.
  try {
    const { PDFParse } = createRequire(import.meta.url)("pdf-parse");
    const parser = new PDFParse({data:new Uint8Array(result.pdf)});
    try {
      const info = await parser.getInfo();
      if (info.total !== reports.length) throw new ServerPdfUnavailable("Server PDF page count did not match the selection");
      const extracted = await parser.getText();
      assertCompleteReportPdfPages(extracted.pages,reports.map((report,i)=>({
        studentId:report.params.studentId,
        requireNextTerm:layout[i].html.includes('class="next-term-label"'),
        requirePromotion:report.params.term==="Third Term" && (layout[i].html.includes("Promotion decision") || layout[i].html.includes("Final Decision")),
      })));
    } finally { await parser.destroy(); }
  } catch { throw new ServerPdfUnavailable("Could not verify complete report pages; using the browser exporter"); }
  if (signal.aborted) throw new ServerPdfUnavailable("Server PDF rendering was cancelled");
  cache.set(key,result);
  return { ...result, cacheHit:false };
}
