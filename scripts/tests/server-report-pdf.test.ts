import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { printReportDocument } from "../../server/report-pdf-chromium";
import { createReportPdfCache } from "../../server/report-pdf-cache";
import { createReportPdfDocument } from "../../server/report-pdf-document";
import { assertCompleteReportPdfPages } from "../../server/report-pdf-verification";
import { reportAssetPath, rasterMime } from "../../server/report-pdf-assets";
import { MAX_SERVER_REPORT_PDF_PAGES } from "../../shared/server-report-pdf";

test("server report images cannot fetch external or private service URLs",()=>{
  for (const input of ["/objects/student-photo.png","/academy-logo.png","/principal-stamp.png","https://seatofwisdomacademy.com/public-objects/logo.png"]) assert.ok(reportAssetPath(input), input);
  for (const input of ["http://127.0.0.1:5000/objects/a","https://169.254.169.254/objects/a","//evil.example/objects/a","https://seatofwisdomacademy.com.evil.example/objects/a","https://seatofwisdomacademy.com:81/objects/a","https://user@seatofwisdomacademy.com/objects/a","/api/admin/users","/objects/../assets/a","/objects/%2e%2e/assets/a","/objects/a%2fb","/objects/a\\b","data:text/html,hello","file:///etc/passwd"]) {
    assert.equal(reportAssetPath(input),null,input);
  }
  assert.equal(rasterMime(Buffer.from("<html>not an image</html>")),null);
  assert.equal(rasterMime(Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0])),"image/png");
});

test("the native print document keeps one sheet per report and treats report HTML as inert JSON",()=>{
  const html = createReportPdfDocument([{name:"Test <script>",html:'<div class="report-card">Example</div></script><script>alert(1)</script>'}],{}, "0123456789abcdef0123456789abcdef");
  const payload = html.match(/<script type="application\/json" id="report-payload">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(payload);
  assert.equal(JSON.parse(payload).reports[0].name,"Test <script>");
  assert.ok(!payload.includes("<"));
  assert.match(html,/default-src 'none'/);
  assert.match(html,/img-src data:/);
  assert.match(html,/@page\{size:A4 portrait;margin:0\}/);
  assert.match(html,/pdf-sheet\+\.pdf-sheet\{break-before:page/);
  assert.match(html,/host.attachShadow/);
  assert.match(html,/card.classList.add\("report-fit-compact"\)/);
  assert.match(html,/await Promise.all\(images.map\(image=>image.decode\(\)\)\)/);
  const script = html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  // Compile, do not execute, the isolated page layout script.
  assert.doesNotThrow(()=>new Function(script));
});


test("a report is laid out at its scaled size before print, without hiding overflow",()=>{
  const html=createReportPdfDocument([{name:"Test",html:'<div class="report-card">Example</div>'}],{});
  assert.match(html,/host.style.zoom=String\(scale\)/);
  assert.match(html,/position.style.marginLeft/);
  assert.match(html,/Report content exceeds the A4 printable area/);
  assert.match(html,/const safeWidth=width-2, safeHeight=height-2/);
  assert.doesNotMatch(html,/host.style.transform/);
  assert.doesNotMatch(html,/\.pdf-sheet\{[^}]*overflow:\s*hidden/);
  const renderer=readFileSync("server/report-pdf-chromium.ts","utf8");
  assert.match(renderer,/Emulation.setEmulatedMedia", \{ media:"print" \}/);
});

test("PDF verification rejects a report cut off at the behavioural rating key, even with the correct page count",()=>{
  const expected=[{studentId:"SOWA/26/0001",requireNextTerm:true},{studentId:"SOWA/26/0002",requirePromotion:true}];
  const footer="Behavioural rating key 5 excellent Class teacher comment Principal comment Grading key Principal";
  const valid=[{num:1,text:"Student ID SOWA/26/0001 Next term begins "+footer},{num:2,text:"STUDENT ID SOWA / 26 / 0002 Promotion decision "+footer}];
  assert.doesNotThrow(()=>assertCompleteReportPdfPages(valid,expected));
  assert.throws(()=>assertCompleteReportPdfPages([valid[0],{num:2,text:"SOWA/26/0002 Promotion decision Behavioural rating key"}],expected),/missing report text/);
  assert.throws(()=>assertCompleteReportPdfPages([valid[0],{...valid[1],text:valid[1].text.replace(/ Principal$/,"")}],expected),/footer/);
  assert.throws(()=>assertCompleteReportPdfPages([valid[0],{...valid[1],text:valid[1].text.replace("0002","0003")}],expected),/missing report text/);
  assert.throws(()=>assertCompleteReportPdfPages([{...valid[0],text:valid[0].text.replace("Next term begins","")},valid[1]],expected),/missing report text/);
  assert.throws(()=>assertCompleteReportPdfPages([valid[0],{...valid[1],text:valid[1].text.replace("Promotion decision","")}],expected),/promotion decision/);
  assert.throws(()=>assertCompleteReportPdfPages([{...valid[0],num:2},valid[1]],expected),/page order/);
  assert.throws(()=>assertCompleteReportPdfPages([valid[0]],expected),/page count/);
  const service=readFileSync("server/report-batch-pdf.ts","utf8");
  assert.ok(service.indexOf("assertCompleteReportPdfPages(extracted.pages")>=0);
  assert.ok(service.indexOf("assertCompleteReportPdfPages(extracted.pages")<service.indexOf("cache.set(key,result)"));
});

test("PDF cache is bounded, expires, and distinguishes exact scoped keys",async()=>{
  const cache=createReportPdfCache(8,2,25);
  try {
    cache.set("admin-a:report-a",{pdf:Buffer.from("1234"),smallPrint:0});
    cache.set("admin-b:report-a",{pdf:Buffer.from("5678"),smallPrint:1});
    assert.equal(cache.get("admin-a:report-a")?.smallPrint,0);
    assert.equal(cache.get("admin-b:report-a")?.smallPrint,1);
    assert.equal(cache.get("different-school:report-a"),undefined);
    cache.set("admin-a:revised",{pdf:Buffer.from("abcd"),smallPrint:0});
    assert.equal(cache.get("admin-a:report-a"),undefined);
    assert.equal(cache.get("admin-a:revised")?.pdf.toString(),"abcd");
    cache.set("too-large",{pdf:Buffer.alloc(9),smallPrint:0});
    assert.equal(cache.get("too-large"),undefined);
    await new Promise(resolve=>setTimeout(resolve,35));
    assert.equal(cache.get("admin-a:revised"),undefined);
  } finally { cache.clear(); }
});

test("server fallback is safe, bounded, authenticated and never accepts client report contents",()=>{
  assert.equal(MAX_SERVER_REPORT_PDF_PAGES,200);
  const routes=readFileSync("server/routes.ts","utf8");
  const start=routes.indexOf('app.post("/api/admin/report-cards/batch-pdf"');
  assert.ok(start>0);
  const route=routes.slice(start,routes.indexOf("// Bulk PDF exports",start));
  assert.match(route,/authenticate, requirePermission\("tab_reports"\)/);
  assert.ok(route.includes("acquireReportPdfSlot()") && route.includes("res.status(429)"));
  assert.ok(route.includes("loadOfficialPdfSnapshots(actor,input.reportIds,controller.signal)") && route.includes("loadDraftPdfSnapshots(actor,input.term,input.session,input.students,controller.signal)"));
  assert.match(route,/Cache-Control", "no-store, private"/);
  assert.doesNotMatch(route,/\.insert\(|\.update\(|issueReportVersion\(/);
  const data=readFileSync("server/report-pdf-data.ts","utf8");
  assert.match(data,/row.schoolId !== actor.schoolId/);
  assert.match(data,/ids.some\(id => !rosterById.has\(id\)\)/);
  assert.match(data,/preview: true, previewClassData/);
  assert.match(data,/eq\(reportCardVersions.isCurrent, true\)/);
  const service=readFileSync("server/report-batch-pdf.ts","utf8");
  assert.match(service,/info.total !== reports.length/);
  assert.ok(service.indexOf("info.total !== reports.length")<service.indexOf("cache.set(key,result)"));
  const renderer=readFileSync("server/report-pdf-chromium.ts","utf8");
  assert.match(renderer,/remote-debugging-pipe/);
  assert.match(renderer,/Network.setBlockedURLs/);
  assert.match(renderer,/non-root REPORT_PDF_UID/);
  assert.doesNotMatch(renderer,/"--no-sandbox"/);
  for(const path of ["client/src/components/draft-report-preview.tsx","client/src/components/report-card-management.tsx"]) {
    const client=readFileSync(path,"utf8");
    assert.ok(client.includes("tryServerReportPdf("));
    assert.ok(client.includes("fast ? fast.smallPrintCount : (await exportReportBatches"));
  }
  const browser=readFileSync("client/src/lib/server-report-pdf.ts","utf8");
  assert.match(browser,/\[502,503,504\].includes\(response.status\)/);
  assert.match(browser,/pages !== options.count/);
});

test("Chromium pipe reads a complete PDF stream and cancels a stalled render", {skip:typeof process.getuid!=="function"||process.getuid()===0}, async()=>{
  // Stand-in Chromium executable exercises the actual pipe framing, stream
  // assembly, timeout and process cleanup without installing a browser.
  const dir=await mkdtemp(join(tmpdir(),"report-pdf-pipe-test-"));
  const executable=join(dir,"fake-chromium");
  const fake=`#!${process.execPath}
const fs=require("node:fs");
let pending="",stall=false;
const input=fs.createReadStream("",{fd:3,autoClose:false,encoding:"utf8"});
input.on("data",chunk=>{
  pending+=chunk;let index;
  while((index=pending.indexOf("\\0"))>=0){
    const message=JSON.parse(pending.slice(0,index));pending=pending.slice(index+1);
    let result={};
    if(message.method==="Target.createTarget") result={targetId:"target"};
    if(message.method==="Target.attachToTarget") result={sessionId:"session"};
    if(message.method==="Page.getFrameTree") result={frameTree:{frame:{id:"frame"}}};
    if(message.method==="Page.setDocumentContent"&&message.params.html==="STALL") {stall=true;continue;}
    if(stall)continue;
    if(message.method==="Runtime.evaluate") result={result:{value:{pages:2,smallPrint:1}}};
    if(message.method==="Page.printToPDF") result={stream:"pdf"};
    if(message.method==="IO.read") result={data:Buffer.from("%PDF-fake-test").toString("base64"),base64Encoded:true,eof:true};
    fs.writeSync(4,JSON.stringify({id:message.id,result})+"\\0");
  }
});
`;
  await writeFile(executable,fake,{mode:0o700});
  try {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),5000);
    try {
      const result=await printReportDocument("<html>fixture</html>",2,controller.signal,executable);
      assert.equal(result.pdf.toString(),"%PDF-fake-test");
      assert.equal(result.smallPrint,1);
    } finally {clearTimeout(timer);}
    const stalled=new AbortController();
    const timeout=setTimeout(()=>stalled.abort(),150);
    try {
      await assert.rejects(printReportDocument("STALL",2,stalled.signal,executable),/timed out|cancelled/);
    } finally {clearTimeout(timeout);}
  } finally {await rm(dir,{recursive:true,force:true});}
});
