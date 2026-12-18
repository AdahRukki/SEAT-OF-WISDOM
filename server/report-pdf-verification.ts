// PDF page count alone cannot detect a page whose lower half was clipped.
export type ExpectedReportPage = {
  studentId: string;
  requireNextTerm?: boolean;
  requirePromotion?: boolean;
  // Used by the synthetic benchmark to check long comments as well.
  extraText?: string[];
};
export type ExtractedPdfPage = { num: number; text: string };

function compact(value: string): string {
  return value.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
}

export function assertCompleteReportPdfPages(pages: ExtractedPdfPage[], expected: ExpectedReportPage[]): void {
  if (pages.length !== expected.length) throw new Error("PDF page count does not match selection");
  for (let i=0;i<expected.length;i++) {
    const page=pages[i], report=expected[i];
    if (!page || page.num !== i+1 || typeof page.text !== "string") throw new Error("Invalid PDF page order");
    const text=compact(page.text), studentId=compact(report.studentId);
    const requires=["behaviouralratingkey","gradingkey"];
    if (studentId) requires.push(studentId);
    if (report.requireNextTerm) requires.push("nexttermbegins");
    if (report.requirePromotion && !text.includes("promotiondecision") && !text.includes("finaldecision")) {
      throw new Error("PDF page "+(i+1)+" is missing its promotion decision");
    }
    for (const marker of report.extraText ?? []) {
      const value=compact(marker);
      if (value) requires.push(value);
    }
    // All four templates have a principal comment heading and a separate
    // Principal label under the stamp at the bottom of the report.
    if (requires.some(marker=>!text.includes(marker)) || (text.match(/principal/g) ?? []).length<2) {
      throw new Error("PDF page "+(i+1)+" has missing report text or footer content");
    }
  }
}
