import { REPORT_WIDTH_PX, REPORT_HEIGHT_PX, fitReportToA4 } from "../../shared/report-paper";
import { resolveReportSection, templateForReportClass, readSectionReportTemplates, isSectionReportTemplates } from "../../shared/report-templates";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchesReportPeriod } from "../../shared/report-period";
import { normalizeReportRating, getBehavioralInterpretationText } from "../../shared/report-behavior";
import { generateReportCardHtml, type ReportCardParams } from "../../client/src/lib/report-card-template";

test("repeating the original report period does not match the advanced calendar", () => {
  const first = { term: "First Term", session: "2026/2027" };
  assert.equal(matchesReportPeriod(first, first), true);
  assert.equal(matchesReportPeriod({ term: "Second Term", session: "2026/2027" }, first), false);
  assert.equal(matchesReportPeriod({ term: "First Term", session: "2027/2028" }, first), false);
  assert.equal(matchesReportPeriod({ term: "Third Term", session: "2027/2028" }, { term: "Third Term", session: "2026/2027" }), false);
});
test("missing or unselected behavioural ratings default to Good", () => {
  for (const value of [null, undefined, 0]) assert.equal(normalizeReportRating(value), 3);
  assert.equal(normalizeReportRating(5), 5);
  assert.equal(normalizeReportRating(2), 2);
  assert.equal(getBehavioralInterpretationText(null), "Good Behavior");
});
const params: ReportCardParams = {
  studentName: "Test & Student", studentId: "SOWA/26/0001", className: "Basic 5", gender: "Female", ageDisplay: "10 yrs",
  term: "First Term", session: "2026/2027", nextTermDate: "2027-01-11", principalComment: "<script>alert(1)</script>",
  subjects: [{ name: "Mathematics", firstCA: 18, secondCA: 17, exam: 52, total: 87, grade: "A1", remark: "Excellent", classAverage: 75, position: 2 }],
  attendanceDays: {total: 65, present: 62}, behavioralRating: null,
};
test("Blaq and Classic use the same payload, escape content and default ratings", () => {
  for (const template of ["blaq", "classic"] as const) {
    const html = generateReportCardHtml(params, template);
    assert.ok(html.includes('data-template="' + template + '"'));
    assert.match(html, /Test &amp; Student/);
    assert.match(html, />Good</);
    assert.doesNotMatch(html, /<script>alert/);
    assert.match(html, /87/);
  }
  const blaq = generateReportCardHtml(params, "blaq");
  assert.match(blaq, /95\.4%/);
  assert.match(blaq, /Next term begins/);
  assert.doesNotMatch(blaq, /Promotion decision/);
  assert.match(generateReportCardHtml({...params, term: "Third Term", promotionText: "Promoted to Basic 6"}, "blaq"), /Promoted to Basic 6/);
});
test("server checks the report source under the school lock and all active viewers use the shared setting", () => {
  const storage = readFileSync("server/storage.ts", "utf8");
  const fn = storage.slice(storage.indexOf("async advanceAcademicTermForSchool("));
  assert.ok(fn.indexOf("lockHistorySchools") < fn.indexOf("matchesReportPeriod"));
  assert.ok(fn.includes("unchanged: true"));
  assert.ok(fn.includes("Complete the school's bulk promotion before advancing the session"));
  for (const path of ["client/src/components/report-card-management.tsx", "client/src/components/draft-report-preview.tsx", "client/src/pages/student-dashboard.tsx", "client/src/pages/teacher-dashboard.tsx"]) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /ReportPreviewFrame/);
  }
});

test("Blaq omits missing details, overall rank and extra signature fields", () => {
  const html = generateReportCardHtml({ ...params, gender: "N/A", ageDisplay: "N/A", classPosition: 2, classSize: 28 }, "blaq");
  assert.doesNotMatch(html, /<th>Gender<\/th>|<th>Age<\/th>|Class position|Class teacher \/ Date|Parent \/ Guardian|Principal \/ Date/);
  assert.match(html, /<th>Position<\/th>/);
  assert.match(html, /academy-logo\.png/);
  assert.doesNotMatch(html, /assets\/academy-logo\.png/);
  assert.match(html, /siglabel">Principal</);
  const known = generateReportCardHtml(params, "blaq");
  assert.match(known, /<th>Gender<\/th><td>Female/);
  assert.match(known, /<th>Age<\/th><td>10 yrs/);
  const classic = generateReportCardHtml({ ...params, gender: "Unknown", ageDisplay: "N/A" }, "classic");
  assert.doesNotMatch(classic, />Gender<\/span>|>Age<\/span>/);
});

test("preview and PDF export resolve the same logo and admin preview keeps navigation and downloads", () => {
  const frame = readFileSync("client/src/components/report-preview-frame.tsx", "utf8");
  const pdf = readFileSync("client/src/lib/bulk-report-pdf.ts", "utf8");
  assert.match(frame, /renderReportPage/);
  assert.match(pdf, /resolveReportLogo/);
  for (const path of ["client/src/components/draft-report-preview.tsx", "client/src/components/report-card-management.tsx"]) {
    const code = readFileSync(path, "utf8");
    assert.match(code, /ReportPreviewNavigator/);
    assert.match(code, /ReportPreviewActions/);
    assert.match(code, /h-\[100dvh\]/);
    assert.match(code, /saveOfficialReportsAsA4Pdf/);
  }
});

test("issued template ID overrides a later selection", () => {
  for (const template of ["bloom", "crest", "blaq", "classic"] as const) {
    const html = generateReportCardHtml({ ...params, templateId: template }, template === "classic" ? "bloom" : "classic");
    assert.ok(html.includes('data-template="' + template + '"'));
  }
  for (const template of ["bloom", "crest"] as const) {
    const html = generateReportCardHtml({ ...params, gender: "N/A", ageDisplay: "N/A", classPosition: 3 }, template);
    assert.match(html, /Test &amp; Student/);
    assert.match(html, />Good</);
    assert.match(html, /PRIMARY SCHOOL REPORT CARD/);
    assert.ok(!html.includes("<span>Age</span>") && !html.includes("<span>Gender</span>") && !html.includes("Class position"));
    assert.ok(!html.includes("<script>alert"));
  }
  const routes = readFileSync("server/routes.ts", "utf8");
  assert.ok(routes.includes("buildIssuedReport({ studentId, classId, term, session })"));
  assert.ok(routes.includes("reportTemplateId(priorParams?.templateId)"));
});

test("monochrome long reports keep all academic rows, comments and footer details", () => {
  const comment = "Needs additional support with tasks involving describing living things and everyday events through classroom observations; short exercises will help build the foundations.";
  const subjects = Array.from({length: 20}, (_, i) => ({ ...params.subjects[0], name: "Extended subject name " + (i + 1) }));
  for (const template of ["bloom", "crest"] as const) {
    const html = generateReportCardHtml({...params, subjects, teacherComment: comment, principalComment: comment, behavioralInterpretation: "Good Behavior", term: "Third Term", promotionText: "Promoted to Basic 6"}, template);
    assert.ok(html.includes("mono-dense"));
    for (const subject of subjects) assert.ok(html.includes(">" + subject.name.toUpperCase() + "</td>"));
    for (const value of ["95.4% present", "Good Behavior", "GRADING KEY", "Promoted to Basic 6", "Next term begins:", "Principal signature"]) assert.ok(html.includes(value), value);
    assert.equal(html.split(comment).length - 1, 2);
  }
});

test("all four branches share one primary and secondary design", () => {
  const settings = readSectionReportTemplates('{"primary":"crest","secondary":"bloom"}');
  for (let school = 1; school <= 4; school++) {
    for (const code of ["PG","N1","N2","N3","KG1","KG2","KG3","PRI1","PRI2","PRI3","PRI4","PRI5","PRI6"]) {
      assert.equal(templateForReportClass(settings, "SCH" + school + "-" + code, ""), "crest");
    }
    for (const code of ["JSS1","JSS2","JSS3","SS1","SS2","SS3"]) {
      assert.equal(templateForReportClass(settings, "SCH" + school + "-" + code, ""), "bloom");
    }
  }
  for (const name of ["Playgroup","Nursery 2","KG 3","Basic Six","Grade 5A"]) assert.equal(resolveReportSection("", name), "primary", name);
  for (const name of ["J.S.S. 2","SSS 3","Senior Secondary One","JSS 1A"]) assert.equal(resolveReportSection("", name), "secondary", name);
  assert.equal(resolveReportSection("unknown", "Unclassified"), null);
  assert.equal(isSectionReportTemplates({ primary: "crest", secondary: "unknown" }), false);
  assert.throws(() => readSectionReportTemplates('{"primary":"crest"}'));
  assert.deepEqual(readSectionReportTemplates(), {primary:"bloom",secondary:"crest"});
});
test("generation and previews choose the universal template server-side", () => {
  const routes = readFileSync("server/routes.ts", "utf8");
  const versions = readFileSync("server/report-card-versions.ts", "utf8");
  const management = readFileSync("client/src/components/report-card-management.tsx", "utf8");
  assert.ok(routes.includes("requireMainAdmin") && routes.includes("JSON.stringify(settings)"));
  assert.ok(versions.includes("templateForReportClass(readSectionReportTemplates(setting?.value), classId, identity.cls.name)"));
  assert.ok(!management.includes("setSelectedTemplate"));
  assert.ok(!routes.includes("const requestedTemplate = req.body.templateId"));
});

test("all report templates display uppercase subject names without changing stored data", () => {
  const input = { ...params, subjects: [{ ...params.subjects[0], name: "Basic Science & Technology" }] };
  for (const template of ["bloom", "crest", "blaq", "classic"] as const) {
    const html = generateReportCardHtml(input, template);
    assert.ok(html.includes("BASIC SCIENCE &amp; TECHNOLOGY"), template);
    assert.ok(!html.includes("Basic Science &amp; Technology"), template);
  }
  assert.equal(input.subjects[0].name, "Basic Science & Technology");
});

test("A4 paper geometry preserves full report and 8 mm margins", () => {
  for (const [width,height] of [[REPORT_WIDTH_PX,REPORT_HEIGHT_PX],[REPORT_WIDTH_PX,1500],[900,900]]) {
    const fit = fitReportToA4(width,height);
    assert.ok(fit.width <= REPORT_WIDTH_PX + 0.001);
    assert.ok(fit.height <= REPORT_HEIGHT_PX + 0.001);
    assert.ok(fit.scale <= 1);
    assert.ok(fit.x >= 8 * 96 / 25.4 - 0.001);
  }
  assert.throws(() => fitReportToA4(0,100));
});
test("all four templates use one shared page render and grayscale print styles", () => {
  for (const template of ["bloom","crest","blaq","classic"] as const) {
    const html = generateReportCardHtml(params,template);
    assert.ok(html.includes("@page { size: A4 portrait; margin: 8mm; }"));
    assert.ok(html.includes("MATHEMATICS"));
  }
  const frame = readFileSync("client/src/components/report-preview-frame.tsx","utf8");
  const pdf = readFileSync("client/src/lib/bulk-report-pdf.ts","utf8");
  const renderer = readFileSync("client/src/lib/report-page-renderer.ts","utf8");
  assert.ok(frame.includes("renderReportPage(") && frame.includes("printRenderedReportPage("));
  assert.ok(pdf.includes("renderReportPage(") && pdf.includes("pdf.addPage([A4_WIDTH_MM, A4_HEIGHT_MM]"));
  assert.ok(renderer.includes("fitReportToA4(") && renderer.includes("pixels.data[i+1] = pixels.data[i+2] = grey"));
});

test("report table padding and line boxes remain readable even in compact mode", () => {
  const source = readFileSync("client/src/lib/report-card-template.ts", "utf8");
  const renderer = readFileSync("client/src/lib/report-page-renderer.ts", "utf8");
  assert.ok(source.includes("vertical-align: middle !important"));
  assert.ok(source.includes("line-height: 1.4 !important"));
  assert.ok(source.includes("padding: 1px 0 3px !important"));
  const compact = source.slice(source.indexOf(".report-card.report-fit-compact td,"));
  assert.ok(compact.includes("padding: 3px 4px !important"));
  assert.ok(!compact.includes("padding: 2px 3px !important"));
  assert.ok(renderer.includes('content.className = "report-cell-content"'));
  assert.ok(renderer.indexOf("cell.appendChild(content)") < renderer.indexOf("const measure ="));
  assert.ok(renderer.indexOf('element.classList.add("report-fit-compact")') < renderer.indexOf("const fit = fitReportToA4"));
});

test("short principal remarks cover every score band without modifying saved legacy IDs", async () => {
  const { getReportCommentOptions, getSuggestedPrincipalOption, validateReportCommentId } = await import("../../shared/report-comment-policy");
  for (const code of ["B1","B6","J1","S3"]) {
    assert.equal(getReportCommentOptions(code,"principal").length,35);
    for (const [score,band] of [[90,"Outstanding"],[80,"Excellent"],[70,"Very Good"],[60,"Good"],[50,"Satisfactory"],[40,"Fair"],[39.99,"Needs Support"]] as const) {
      assert.equal(getSuggestedPrincipalOption(code,score,"student-123")?.band,band);
      assert.equal(getSuggestedPrincipalOption(code,score,"student-123")?.id,getSuggestedPrincipalOption(code,score,"student-123")?.id);
    }
    assert.equal(getReportCommentOptions(code,"teacher").length,20);
  }
  for (const code of ["PG","N1","N2","N3","KG1","KG2","KG3"]) {
    assert.equal(getReportCommentOptions(code,"principal").length,25);
    for (const [score,band] of [[100,"Excellent"],[80,"Excellent"],[79.99,"Very Good"],[70,"Very Good"],[60,"Good"],[40,"Fair"],[39.99,"Needs Support"],[0,"Needs Support"]] as const) {
      assert.equal(getSuggestedPrincipalOption(code,score,"student-123")?.band,band);
      assert.equal(getSuggestedPrincipalOption(code,score,"student-123")?.id,getSuggestedPrincipalOption(code,score,"student-123")?.id);
    }
    assert.equal(getSuggestedPrincipalOption(code,NaN,"student-123"),null);
  }
  assert.ok(validateReportCommentId("B1-P01","B1","principal")?.text.includes("foundational literacy"));
  assert.ok(!getReportCommentOptions("B1","principal").some(x=>x.id==="B1-P01"));
  assert.ok(new Set(Array.from({length:50},(_,i)=>getSuggestedPrincipalOption("J1",85,"student-"+i)?.id)).size > 1);
});

test("all report templates display the common academy contact and five-point behavioural rating key", () => {
  for (const template of ["bloom", "crest", "blaq", "classic"] as const) {
    const html = generateReportCardHtml({ ...params, schoolAddress: "Old branch address" }, template);
    assert.ok(html.includes("Asaba, Delta State"), template);
    assert.ok(html.includes("07062492861, 07030029151"), template);
    assert.ok(!html.includes("Old branch address"), template);
    assert.ok(html.includes("BEHAVIOURAL RATING KEY"), template);
    for (const [value,label] of [[5,"Excellent"],[4,"Very Good"],[3,"Good"],[2,"Fair"],[1,"Poor"]] as const) {
      assert.ok(html.includes("<b>" + value + "</b> – " + label), template);
    }
  }
});

test("school contact defaults, validation, blank fields and all four report headers", async () => {
  const { DEFAULT_REPORT_CONTACT, reportContactSchema, readReportContact } = await import("../../shared/report-contact");
  assert.equal(readReportContact().website, "www.southwesternacademy.com");
  assert.equal(readReportContact().email, "");
  assert.equal(readReportContact().phone1, "07062492861");
  assert.equal(readReportContact().phone2, "07030029151");
  assert.equal(reportContactSchema.safeParse({...DEFAULT_REPORT_CONTACT,email:"not-an-email"}).success,false);
  assert.equal(reportContactSchema.safeParse({...DEFAULT_REPORT_CONTACT,website:"javascript:alert(1)"}).success,false);
  assert.equal(reportContactSchema.safeParse({...DEFAULT_REPORT_CONTACT,phone1:"ABC"}).success,false);
  const contact = reportContactSchema.parse({...DEFAULT_REPORT_CONTACT,address:"New address & office",phone1:"08012345678",phone2:"",email:"office@example.com"});
  assert.deepEqual(readReportContact(JSON.stringify(contact)),contact);
  for (const template of ["bloom","crest","blaq","classic"] as const) {
    const original = generateReportCardHtml({...params, templateId:template}, template);
    assert.ok(original.includes("www.southwesternacademy.com"));
    assert.ok(!original.includes("office@example.com"));
    const html = generateReportCardHtml({...params,templateId:template,reportContact:contact},template);
    assert.ok(html.includes("New address &amp; office"));
    assert.ok(html.includes("08012345678"));
    assert.ok(html.includes("office@example.com"));
    assert.ok(!html.includes("07030029151"));
    const empty = generateReportCardHtml({...params,templateId:template,reportContact:{...contact,website:"",email:"",phone1:"",phone2:""}},template);
    assert.ok(!empty.includes("www.southwesternacademy.com"));
    assert.ok(!empty.includes("office@example.com"));
  }
  const routes = readFileSync("server/routes.ts","utf8");
  assert.ok(routes.includes("app.put('/api/report-contact', authenticate, requireMainAdmin"));
  assert.ok(readFileSync("client/src/lib/bulk-report-pdf.ts","utf8").includes("const contact = await loadReportContact()"));
});
