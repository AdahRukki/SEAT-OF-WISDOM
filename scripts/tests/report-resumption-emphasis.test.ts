import assert from "node:assert/strict";
import { test } from "node:test";
import { generateReportCardHtml, REPORT_PRINT_CSS, type ReportCardParams } from "../../client/src/lib/report-card-template";

test("resumption label and date are prominent in every report template",()=>{
 const params:ReportCardParams={studentName:"Test Student",studentId:"SOWA/0001",className:"Basic 5",gender:"N/A",ageDisplay:"N/A",term:"First Term",session:"2026/2027",nextTermDate:"2027-01-11",principalComment:"Good progress.",subjects:[{name:"Mathematics",firstCA:15,secondCA:15,exam:50,total:80,grade:"A1",remark:"Excellent"}],attendanceDays:null,behavioralRating:null};
 for(const template of ["classic","blaq","bloom","crest"] as const){
  for(const term of ["First Term","Second Term","Third Term"]){
   const html=generateReportCardHtml({...params,term,promotionText:"Promoted to Basic 6"},template);
   assert.match(html,/class="next-term-label"[^>]*>Next term begins/i,template+" "+term);
   assert.match(html,/class="(?:decision )?next-term-date"[^>]*>11 January 2027</,template+" "+term);
   if(term==="Third Term") assert.ok(html.includes("Promoted to Basic 6"),template);
  }
 }
 assert.match(REPORT_PRINT_CSS,/\.report-card \.next-term-label \{ font-weight: 700 !important; font-size: 13px !important/);
 assert.match(REPORT_PRINT_CSS,/\.report-card \.next-term-date \{ font-weight: 700 !important; font-size: 14px !important/);
});
