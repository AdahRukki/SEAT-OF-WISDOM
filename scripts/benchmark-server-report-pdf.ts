// Opt-in VPS smoke/benchmark. Fabricated data only; never reads the DB.
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { generateReportCardHtml, type ReportCardParams } from "../client/src/lib/report-card-template";
import { createReportPdfDocument } from "../server/report-pdf-document";
import { findReportChromium, printReportDocument } from "../server/report-pdf-chromium";
import { REPORT_ASSET_PREFIX, rasterMime } from "../server/report-pdf-assets";
import { MAX_SERVER_REPORT_PDF_PAGES } from "../shared/server-report-pdf";
import { assertCompleteReportPdfPages } from "../server/report-pdf-verification";

async function main() {
  const count=Number(process.argv[2] || 50);
  if (!Number.isInteger(count)||count<1||count>MAX_SERVER_REPORT_PDF_PAGES) throw new Error("Choose 1–"+MAX_SERVER_REPORT_PDF_PAGES+" pages");
  const assets:Record<string,string>={};
  async function asset(path:string) {
    const bytes=await readFile(path);
    const mime=rasterMime(bytes);
    if (!mime) throw new Error("Invalid image: "+path);
    const key=REPORT_ASSET_PREFIX+createHash("sha256").update(bytes).digest("hex");
    assets[key]="data:"+mime+";base64,"+bytes.toString("base64");
    return key;
  }
  const logo=await asset("client/public/academy-logo.png"), stamp=await asset("client/public/principal-stamp.png");
  const templates=["classic","blaq","bloom","crest"] as const;
  const reports=Array.from({length:count},(_,i)=>{
    const number=String(i+1).padStart(3,"0");
    const term=i%3===0?"Third Term":i%3===1?"First Term":"Second Term";
    const params:ReportCardParams={
      templateId:templates[i%4],studentName:"Benchmark Student "+String(i+1).padStart(3,"0"),
      studentId:"SOWA/TEST/"+String(i+1).padStart(4,"0"),className:i%2?"JSS 1":"Basic 5",
      gender:"N/A",ageDisplay:"N/A",term,session:"2026/2027",nextTermDate:"2027-01-11",
      promotionText:term==="Third Term"?"Promoted to the next class":undefined,
      logoUrl:logo,principalSignatureUrl:stamp,studentPhotoUrl:i%2?logo:null,
      teacherComment:"Consistent progress and good participation in class. Continue to practise reading, numeracy, neatness, and independent learning. Learning review "+number+".",
      principalComment:"Excellent performance. Maintain the same commitment to improvement, classroom participation and respectful behaviour throughout the next term. Conduct review "+number+".",
      attendanceDays:{total:65,present:62},behavioralRating:{attendancePunctuality:4,neatnessOrganization:5,respectPoliteness:3,participationTeamwork:4,responsibility:5},
      subjects:Array.from({length:i%5===0?20:12},(_,j)=>({name:"Subject "+(j+1)+" — Long subject title for layout review",firstCA:15,secondCA:16,exam:50,total:81,grade:"A1",remark:"Excellent",classAverage:73,position:2})),
    };
    return {name:params.studentName,html:generateReportCardHtml(params,params.templateId),expected:{studentId:params.studentId,requireNextTerm:true,requirePromotion:term==="Third Term",extraText:["Learning review "+number,"Conduct review "+number]}};
  });
  const executable=await findReportChromium();
  const start=performance.now();
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),50_000);
  try {
    const { pdf,smallPrint }=await printReportDocument(createReportPdfDocument(reports,assets),count,controller.signal,executable);
    const {PDFParse}=createRequire(import.meta.url)("pdf-parse");
    const parser=new PDFParse({data:new Uint8Array(pdf)});
    try {
      const info=await parser.getInfo();
      if(info.total!==count) throw new Error("Expected "+count+" pages, received "+info.total);
      const result=await parser.getText();
      assertCompleteReportPdfPages(result.pages,reports.map(report=>report.expected));
    } finally { await parser.destroy(); }
    console.log(JSON.stringify({pages:count,seconds:Number(((performance.now()-start)/1000).toFixed(2)),fileSizeKB:Math.round(pdf.length/1024),smallPrint,completeFooters:count},null,2));
    if(process.argv[3]) await writeFile(process.argv[3],pdf,{mode:0o600});
  } finally {clearTimeout(timer);}
}
main().catch(error=>{ console.error(error instanceof Error?error.message:error);process.exitCode=1; });
