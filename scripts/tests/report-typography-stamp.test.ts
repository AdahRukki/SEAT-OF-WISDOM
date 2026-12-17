import assert from "node:assert/strict";
import {test} from "node:test";
import {generateReportCardHtml, REPORT_PRINT_CSS, type ReportCardParams} from "../../client/src/lib/report-card-template";
test("all four templates share Times New Roman and an enlarged aspect-preserving stamp",()=>{
 const params:ReportCardParams={studentName:"Test Student",studentId:"SOWA/0001",className:"Basic 5",gender:"N/A",ageDisplay:"N/A",term:"First Term",session:"2026/2027",nextTermDate:null,principalComment:"Good progress.",subjects:[{name:"Mathematics",firstCA:15,secondCA:15,exam:50,total:80,grade:"A1",remark:"Excellent"}],attendanceDays:null,behavioralRating:null};
 for(const template of ["classic","blaq","bloom","crest"] as const){
  const html=generateReportCardHtml(params,template);
  assert.ok(html.includes('class="report-stamp"'),template);
  assert.ok(html.includes("/principal-stamp.png"),template);
  assert.ok(generateReportCardHtml({...params,principalSignatureUrl:"/custom-signature.png"},template).includes("/custom-signature.png"),template);
 }
 assert.match(REPORT_PRINT_CSS,/font-family: "Times New Roman"/);
 assert.match(REPORT_PRINT_CSS,/height: 90px !important/);
 assert.match(REPORT_PRINT_CSS,/object-fit: contain/);
 assert.match(REPORT_PRINT_CSS,/height: 78px !important/);
});
