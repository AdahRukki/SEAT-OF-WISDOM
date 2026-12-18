import { MAX_SERVER_REPORT_PDF_PAGES, type ServerReportPdfRequest } from "@shared/server-report-pdf";
import { fetchWithTimeout } from "./request";
import { clearSessionCredentials } from "./offline-session";
import { isTransportError } from "./connectivity";

type Options = { filename:string; count:number; printWindow?:Window; onProgress?:(message:string)=>void };
const filename = (value:string) => (value.replace(/[^a-zA-Z0-9_-]+/g,"_").replace(/^_+|_+$/g,"").slice(0,100) || "Reports") + ".pdf";
function reportStatus(options:Options, message:string) {
  options.onProgress?.(message);
  if (options.printWindow) {
    if (options.printWindow.closed) throw new Error("The print window was closed. Select Print again.");
    const status = options.printWindow.document.getElementById("status");
    if (status) status.textContent = message;
  }
}

function savePdf(blob:Blob, name:string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60_000);
}

/** The native PDF viewer can print the single combined PDF without decoding
 * hundreds of page images. Browser PDF plugins don't universally support
 * automatic printing, so keep the viewer's own Print control available. */
function showPrintablePdf(blob:Blob, name:string, count:number, popup:Window) {
  if (popup.closed) throw new Error("The print window was closed. Select Print again.");
  const doc = popup.document;
  const url = URL.createObjectURL(blob);
  popup.addEventListener("pagehide",()=>URL.revokeObjectURL(url),{once:true});
  const style = doc.createElement("style");
  style.textContent = "html,body{height:100%;overflow:hidden}body{display:flex;flex-direction:column}#pdf-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:10px 14px;background:white;border-bottom:1px solid #aaa;font:14px system-ui}#pdf-toolbar button,#pdf-toolbar a{padding:7px 12px}iframe{border:0;width:100%;flex:1;min-height:0}";
  doc.head.appendChild(style);
  const toolbar = doc.createElement("div"); toolbar.id="pdf-toolbar";
  const status = doc.createElement("span"); status.setAttribute("role","status");
  status.textContent = count + " A4 pages ready. Use the PDF viewer's Print button to print all pages.";
  const print = doc.createElement("button"); print.textContent="Print PDF"; print.disabled=true;
  const download = doc.createElement("a"); download.textContent="Download PDF"; download.href=url; download.download=name;
  const open = doc.createElement("a"); open.href=url; open.target="_blank"; open.rel="noopener"; open.textContent="Open PDF";
  const frame = doc.createElement("iframe"); frame.title="Combined report card PDF";
  print.addEventListener("click",()=>{
    try { frame.contentWindow?.focus(); frame.contentWindow?.print(); }
    catch { status.textContent="Use the PDF viewer's Print icon, or open the PDF and press Ctrl+P."; }
  });
  frame.addEventListener("load",()=>{ print.disabled=false; },{once:true});
  toolbar.append(status, print, download, open);
  frame.src=url;
  doc.body.replaceChildren(toolbar,frame);
  popup.focus();
}

/** The fast endpoint reads IDs only, and never enters the offline write queue.
 * Return null only when the renderer is unavailable or the selection is too
 * large. Auth, invalid data, and missing reports remain hard failures.
 */
export async function tryServerReportPdf(input: ServerReportPdfRequest, options:Options): Promise<{smallPrintCount:number; cacheHit:boolean} | null> {
  if (options.count > MAX_SERVER_REPORT_PDF_PAGES) {
    reportStatus(options,"Large batch: preparing reports in your browser…");
    return null;
  }
  if (navigator.onLine === false) throw new Error("Connect to the internet to download current reports.");
  reportStatus(options,"Preparing " + options.count + " reports on the server…");
  const token = localStorage.getItem("auth_token");
  let response: Response;
  try {
    response = await fetchWithTimeout("/api/admin/report-cards/batch-pdf",{
      method:"POST",credentials:"include",
      headers:{"Content-Type":"application/json",...(token ? {Authorization:"Bearer "+token} : {})},
      body:JSON.stringify(input),
    },65_000);
  } catch (error) {
    if (isTransportError(error)) {
      reportStatus(options,"Server PDF unavailable — preparing reports in your browser…");
      return null;
    }
    throw error;
  }
  if (response.status === 401) {
    clearSessionCredentials();
    window.location.href="/portal/login?expired=1";
    throw new Error("Session expired. Sign in again.");
  }
  if ([502,503,504].includes(response.status)) {
    reportStatus(options,"Server PDF unavailable — preparing reports in your browser…");
    return null;
  }
  if (!response.ok) {
    const error = await response.json().catch(()=>null);
    throw new Error(error?.error || "Could not prepare the selected report cards.");
  }
  const pages = Number(response.headers.get("X-Report-Page-Count"));
  const smallPrintCount = Number(response.headers.get("X-Report-Small-Print"));
  if (!response.headers.get("Content-Type")?.includes("application/pdf") || pages !== options.count ||
      !Number.isInteger(smallPrintCount) || smallPrintCount < 0 || smallPrintCount > pages) {
    throw new Error("The PDF response did not match the selected reports. No incomplete PDF was downloaded.");
  }
  const blob = await response.blob();
  if (!blob.size || await blob.slice(0,5).text() !== "%PDF-") throw new Error("The server returned an invalid PDF.");
  reportStatus(options,options.printWindow ? "Opening combined PDF…" : "Saving PDF · " + pages + " pages…");
  if (options.printWindow) showPrintablePdf(blob,filename(options.filename),pages,options.printWindow);
  else savePdf(blob,filename(options.filename));
  return {smallPrintCount,cacheHit:response.headers.get("X-Report-PDF-Cache")==="hit"};
}
