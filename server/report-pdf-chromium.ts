import { spawn, type ChildProcess } from "node:child_process";
import { constants } from "node:fs";
import { access, chown, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";

const MAX_PDF_BYTES = 48 * 1024 * 1024;
export class ServerPdfUnavailable extends Error {}

export async function findReportChromium(): Promise<string> {
  if (process.env.REPORT_PDF_ENABLED === "0") throw new ServerPdfUnavailable("Server PDF printing is disabled");
  const paths = process.env.REPORT_PDF_CHROMIUM_PATH
    ? [process.env.REPORT_PDF_CHROMIUM_PATH]
    : ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"];
  for (const candidate of paths) {
    if (!candidate.startsWith("/")) continue;
    try { await access(candidate, constants.X_OK); return candidate; } catch { /* try next */ }
  }
  throw new ServerPdfUnavailable("Server PDF renderer is not installed");
}

export function reportChromiumIdentity(): { uid?: number; gid?: number } {
  if (typeof process.getuid !== "function" || process.getuid() !== 0) return {};
  const uid = Number(process.env.REPORT_PDF_UID), gid = Number(process.env.REPORT_PDF_GID);
  if (!Number.isInteger(uid) || uid < 1 || !Number.isInteger(gid) || gid < 1) {
    throw new ServerPdfUnavailable("A non-root REPORT_PDF_UID and REPORT_PDF_GID are required when PM2 runs as root");
  }
  return { uid, gid };
}

function stopProcess(child: ChildProcess) {
  try {
    if (child.pid && process.platform === "linux") process.kill(-child.pid, "SIGKILL");
    else child.kill("SIGKILL");
  } catch { /* process has already exited */ }
}

type DevtoolsResult = Record<string, any>;
/** Chromium's null-delimited DevTools pipes: no TCP debugging port, no browser
 * package dependency and no connection to the user's own browser/session. */
function chromiumPipe(child: ChildProcess, signal: AbortSignal) {
  const input = child.stdio[3] as Writable;
  const output = child.stdio[4] as Readable;
  let buffer = "";
  let nextId = 0, failure: Error | undefined;
  const pending = new Map<number, {resolve:(result:DevtoolsResult)=>void;reject:(error:Error)=>void}>();
  const fail = (error: Error) => {
    failure ||= error;
    for (const entry of pending.values()) entry.reject(failure);
    pending.clear();
  };
  child.once("error", () => fail(new ServerPdfUnavailable("Could not start the Chromium renderer")));
  child.once("exit", code => fail(new ServerPdfUnavailable("Chromium renderer exited (" + code + ")")));
  input.on("error", () => fail(new ServerPdfUnavailable("Chromium renderer input closed")));
  output.on("error", () => fail(new ServerPdfUnavailable("Chromium renderer output closed")));
  output.setEncoding("utf8");
  output.on("data", (chunk: string) => {
    buffer += chunk;
    if (buffer.length > 64 * 1024 * 1024) { fail(new ServerPdfUnavailable("Chromium response exceeds the size limit")); stopProcess(child); return; }
    let boundary: number;
    while ((boundary = buffer.indexOf("\0")) !== -1) {
      const message = buffer.slice(0,boundary); buffer = buffer.slice(boundary+1);
      try {
        const parsed = JSON.parse(message);
        const entry = pending.get(parsed.id);
        if (!entry) continue;
        pending.delete(parsed.id);
        if (parsed.error) entry.reject(new ServerPdfUnavailable("Chromium could not complete the PDF operation"));
        else entry.resolve(parsed.result || {});
      } catch { fail(new ServerPdfUnavailable("Invalid Chromium renderer response")); }
    }
  });
  const abort = () => { fail(new ServerPdfUnavailable("Server PDF rendering timed out or was cancelled")); stopProcess(child); };
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once:true });
  return {
    send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<DevtoolsResult> {
      if (failure) return Promise.reject(failure);
      return new Promise((resolve,reject)=>{
        const id = ++nextId;
        pending.set(id,{resolve,reject});
        input.write(JSON.stringify({id,method,params,...(sessionId ? {sessionId} : {})}) + "\0", error => {
          if (error) fail(new ServerPdfUnavailable("Failed to communicate with Chromium"));
        });
      });
    },
    close() { signal.removeEventListener("abort", abort); stopProcess(child); fail(new ServerPdfUnavailable("Renderer closed")); }
  };
}

export async function printReportDocument(html: string, expectedPages: number, signal: AbortSignal, executable: string): Promise<{ pdf: Buffer; smallPrint: number }> {
  if (Buffer.byteLength(html) > 36 * 1024 * 1024) throw new ServerPdfUnavailable("The report batch exceeds the server document size limit");
  const identity = reportChromiumIdentity();
  const profile = await mkdtemp(join(tmpdir(), "sowa-report-pdf-"));
  let child: ChildProcess | undefined;
  let pipe: ReturnType<typeof chromiumPipe> | undefined;
  try {
    if (identity.uid !== undefined && identity.gid !== undefined) await chown(profile, identity.uid, identity.gid);
    if (signal.aborted) throw new ServerPdfUnavailable("Server PDF rendering was cancelled");
    // Chromium sandbox remains enabled. Root PM2 uses a dedicated non-root UID
    // supplied by the operator; the browser never inherits database secrets.
    child = spawn(executable, [
      "--headless=new", "--remote-debugging-pipe", "--no-first-run", "--no-default-browser-check",
      "--disable-extensions", "--disable-background-networking", "--disable-sync", "--disable-gpu",
      "--disable-dev-shm-usage", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND",
      "--user-data-dir=" + profile, "about:blank",
    ], {
      ...identity, detached: process.platform === "linux",
      env: { PATH: process.env.PATH || "/usr/bin:/bin", HOME: profile, XDG_CONFIG_HOME:profile, XDG_CACHE_HOME:profile, TMPDIR:profile, LANG:"en_GB.UTF-8", TZ:"Africa/Lagos" },
      stdio:["ignore","ignore","ignore","pipe","pipe"],
    });
    pipe = chromiumPipe(child, signal);
    const { targetId } = await pipe.send("Target.createTarget", { url:"about:blank" });
    const { sessionId } = await pipe.send("Target.attachToTarget", { targetId, flatten:true });
    const send = (method:string, params:Record<string,unknown> = {}) => pipe!.send(method, params, sessionId);
    await send("Page.enable");
    await send("Network.enable");
    await send("Network.setBlockedURLs", { urls: ["http://*", "https://*", "file://*", "ftp://*"] });
    // Measure using print media, matching the actual PDF layout.
    await send("Emulation.setEmulatedMedia", { media:"print" });
    const { frameTree } = await send("Page.getFrameTree");
    await send("Page.setDocumentContent", { frameId:frameTree.frame.id, html });
    const layout = await send("Runtime.evaluate", { expression:"window.__reportPdfReady", awaitPromise:true, returnByValue:true });
    const measured = layout.result?.value;
    if (layout.exceptionDetails || measured?.pages !== expectedPages || !Number.isInteger(measured?.smallPrint)) throw new ServerPdfUnavailable("The server could not fit every report page");
    const result = await send("Page.printToPDF", {
      printBackground:true, displayHeaderFooter:false, preferCSSPageSize:true, scale:1,
      paperWidth:210/25.4, paperHeight:297/25.4, marginTop:0,marginBottom:0,marginLeft:0,marginRight:0,
      transferMode:"ReturnAsStream",
    });
    if (!result.stream) throw new ServerPdfUnavailable("Chromium did not return a PDF stream");
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      while (true) {
        const part = await send("IO.read", { handle:result.stream,size:512*1024 });
        const bytes = Buffer.from(part.data || "", part.base64Encoded ? "base64" : "utf8");
        size += bytes.length;
        if (size > MAX_PDF_BYTES) throw new ServerPdfUnavailable("The rendered PDF exceeds the server size limit");
        chunks.push(bytes);
        if (part.eof) break;
      }
    } finally { await send("IO.close",{handle:result.stream}).catch(()=>undefined); }
    const pdf = Buffer.concat(chunks);
    if (pdf.toString("ascii",0,5)!=="%PDF-") throw new ServerPdfUnavailable("Chromium did not generate a valid PDF");
    return { pdf, smallPrint: measured.smallPrint };
  } finally {
    if (pipe) pipe.close();
    else if (child) stopProcess(child);
    // The isolated profile contains temporary browser data only, never a saved
    // report PDF. Clean up even after a crash or timeout.
    if (child && child.exitCode === null && child.signalCode === null) {
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, 1500);
        child!.once("exit", () => { clearTimeout(timer); resolve(); });
      });
    }
    await rm(profile, {recursive:true,force:true}).catch(()=>undefined);
  }
}
