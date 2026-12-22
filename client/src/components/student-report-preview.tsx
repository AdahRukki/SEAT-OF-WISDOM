import type { ReportCardParams } from "@/lib/report-card-template";

const ratingLabels = [
  ["Attendance / Punctuality", "attendancePunctuality"],
  ["Neatness / Organisation", "neatnessOrganization"],
  ["Respect / Politeness", "respectPoliteness"],
  ["Participation / Teamwork", "participationTeamwork"],
  ["Responsibility", "responsibility"],
] as const;

const gradeKey = [
  "A1: 75–100", "B2: 70–74", "B3: 65–69", "C4: 60–64",
  "C5: 55–59", "C6: 50–54", "D7: 45–49", "E8: 40–44", "F9: 0–39",
];

// Text-first preview. The separate PDF renderer retains the printable A4 layout.
export function StudentReportPreview({ report }: { report: ReportCardParams }) {
  const total = report.subjects.reduce((sum, subject) => sum + subject.total, 0);
  const average = report.subjects.length ? total / report.subjects.length : 0;
  const nextTerm = report.nextTermDate
    ? new Date(report.nextTermDate).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })
    : "TBA";
  return (
    <article className="bg-white text-slate-900 p-3 sm:p-6 space-y-5 text-sm">
      <header className="border-b pb-3 space-y-1">
        <h2 className="font-bold text-lg">Seat of Wisdom Academy</h2>
        <p>{report.term} · {report.session}</p>
        <p className="font-semibold">{report.studentName}</p>
        <p>{report.studentId} · {report.className}</p>
        <p>Age: {report.ageDisplay} · Gender: {report.gender}</p>
        <p>Next term begins: {nextTerm}</p>
      </header>
      <section>
        <h3 className="font-bold text-base mb-2">Academic performance</h3>
        <div className="space-y-2">
          {report.subjects.map((subject, index) => (
            <div key={index} className="border rounded p-3">
              <div className="flex flex-wrap justify-between gap-2 font-semibold">
                <span>{subject.name}</span>
                <span>{subject.total}/100 · {subject.grade}</span>
              </div>
              <p>CA1: {subject.firstCA} · CA2: {subject.secondCA} · Exam: {subject.exam}</p>
              <p>{subject.remark}</p>
              {subject.classAverage != null && <p>Class average: {subject.classAverage}</p>}
              {subject.position != null && <p>Subject position: {subject.position}</p>}
            </div>
          ))}
        </div>
      </section>
      <section className="space-y-1">
        <h3 className="font-bold text-base">Summary</h3>
        <p>Total: {total}/{report.subjects.length * 100}</p>
        <p>Average: {average.toFixed(1)}%</p>
        {report.attendanceDays && <p>Attendance: {report.attendanceDays.present}/{report.attendanceDays.total} days</p>}
      </section>
      {report.behavioralRating && (
        <section className="space-y-1">
          <h3 className="font-bold text-base">Behavioural assessment</h3>
          {ratingLabels.map(([label, key]) => (
            <p key={key}>{label}: {report.behavioralRating?.[key] ?? "—"}</p>
          ))}
          {report.behavioralInterpretation && <p>{report.behavioralInterpretation}</p>}
        </section>
      )}
      <section className="space-y-1">
        <h3 className="font-bold text-base">Principal’s comment</h3>
        <p>{report.principalComment}</p>
        {report.promotionText && <p className="font-semibold">{report.promotionText}</p>}
      </section>
      <section>
        <h3 className="font-bold text-base">Grading key</h3>
        <p>{gradeKey.join(" · ")}</p>
      </section>
      <p className="text-xs text-slate-600">Download the PDF for the printable A4 report.</p>
    </article>
  );
}
