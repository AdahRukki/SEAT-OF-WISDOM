import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { RefreshCw } from "lucide-react";
import { ATTENDANCE_TERMS, validAttendancePeriod } from "@shared/attendance-total";
import { aggregateProgress, type ProgressCount, type AssessmentProgressReport } from "@shared/assessment-progress";
import type { School } from "@shared/schema";

function CompletionBar({ label, count }: { label: string; count: ProgressCount | null }) {
  if (!count || !count.expected) return <span className="text-sm text-muted-foreground">N/A</span>;
  return <div className="min-w-0 space-y-1">
    <div className="flex justify-between gap-2 text-xs tabular-nums"><span>{count.saved}/{count.expected}</span><strong>{count.percent}%</strong></div>
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={count.percent} className="h-2.5 overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-green-600" style={{ width: `${count.percent}%` }} />
    </div>
  </div>;
}
export function AcademyAssessmentProgress({ schools, userId, standalone = false }: { schools: School[]; userId: string; standalone?: boolean }) {
  const sessions = useQuery<{id: string; sessionYear: string}[]>({ queryKey: ["/api/admin/academic-sessions"] });
  const [chosenTerm, setTerm] = useState("");
  const [chosenSession, setSession] = useState("");
  const [schoolId, setSchoolId] = useState("");
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  const [opened, setOpened] = useState(standalone);
  const currentTerms = [...new Set(schools.map(s => s.currentTerm))];
  const currentSessions = [...new Set(schools.map(s => s.currentSession))];
  const term = chosenTerm || (currentTerms.length === 1 ? currentTerms[0] ?? "" : "");
  const session = chosenSession || (currentSessions.length === 1 ? currentSessions[0] ?? "" : "");
  const availableSessions = [...new Set([...(sessions.data ?? []).map(s => s.sessionYear), ...currentSessions.filter((s): s is string => !!s), session].filter(Boolean))].sort().reverse();
  const valid = validAttendancePeriod(term, session);
  const report = useQuery<AssessmentProgressReport>({
    queryKey: ["/api/admin/assessment-progress", userId, term, session],
    queryFn: () => apiRequest(`/api/admin/assessment-progress?${new URLSearchParams({term, session})}`),
    enabled: opened && valid,
    staleTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false,
  });
  const branches = report.data?.schools.filter(s => !schoolId || s.schoolId === schoolId) ?? [];
  const allClasses = branches.flatMap(s => s.classes);
  const complete = (c: typeof allClasses[number]) => c.studentCount > 0 && c.scores.expected > 0 && c.scores.percent === 100 && (!c.attendance || c.attendance.percent === 100) && c.comments.percent === 100 && c.ratings?.percent === 100;
  const metrics = [
    {label: "Scores", count: aggregateProgress(allClasses.map(c => c.scores))},
    {label: "Attendance", count: aggregateProgress(allClasses.map(c => c.attendance))},
    {label: "Teacher comments", count: aggregateProgress(allClasses.map(c => c.comments))},
    {label: "Ratings", count: aggregateProgress(allClasses.map(c => c.ratings ?? null))},
  ];
  return <Card data-testid="academy-assessment-progress" className="min-w-0">
    <CardHeader>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><CardTitle>Assessment Recording Progress</CardTitle><CardDescription>Track saved scores, attendance, teacher comments and ratings for every class in every school.</CardDescription></div>
        {!standalone && <Button variant="outline" onClick={() => setOpened(v => !v)}>{opened ? "Hide progress" : "View progress"}</Button>}
      </div>
    </CardHeader>
    {opened && <CardContent className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium">Term<select className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2" value={term} onChange={e => setTerm(e.target.value)}><option value="">Select term</option>{ATTENDANCE_TERMS.map(t => <option key={t}>{t}</option>)}</select></label>
        <label className="text-sm font-medium">Session<select className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2" value={session} onChange={e => setSession(e.target.value)}><option value="">Select session</option>{availableSessions.map(s => <option key={s}>{s}</option>)}</select></label>
        <label className="text-sm font-medium">School<select className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2" value={schoolId} onChange={e => setSchoolId(e.target.value)}><option value="">All schools</option>{schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={incompleteOnly} onChange={e => setIncompleteOnly(e.target.checked)} />Incomplete classes only</label>
        <Button variant="outline" disabled={!valid || report.isFetching} onClick={() => void report.refetch()}><RefreshCw className="mr-2 h-4 w-4" />Refresh progress</Button>
      </div>
      {!valid && <p className="text-sm text-muted-foreground">Select the term and academic session to view progress.</p>}
      {sessions.isError && <p className="text-sm text-destructive">Could not load session list. <button className="underline" onClick={() => void sessions.refetch()}>Retry</button></p>}
      {valid && report.isFetching && <p role="status" className="text-sm">Calculating saved records across schools…</p>}
      {report.isError && <p role="alert" className="text-sm text-destructive">Could not load recording progress. Use Refresh progress to retry.</p>}
      {report.data && !report.isError && <>
        <p className="text-xs text-muted-foreground">Updated {new Date(report.data.generatedAt).toLocaleString("en-NG", { timeZone: "Africa/Lagos" })} WAT. {report.data.totalSchoolDays === null ? "General attendance total is not set; valid existing attendance records are counted." : `General attendance total: ${report.data.totalSchoolDays} days.`}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{metrics.map(m => <div key={m.label} className="rounded-lg border p-3"><p className="mb-2 text-sm font-semibold">{m.label}</p><CompletionBar label={m.label + " overall"} count={m.count}/></div>)}</div>
        <p className="text-sm font-medium">{allClasses.filter(complete).length} of {allClasses.length} classes fully recorded</p>
        {allClasses.some(c => c.historical) && <p className="text-xs text-amber-700 dark:text-amber-400">Historical periods use the available historical roster; students without surviving assessment/enrolment evidence may be missing.</p>}
        {branches.map(branch => {
          const rows = branch.classes.filter(c => !incompleteOnly || !complete(c));
          return <section key={branch.schoolId} className="rounded-lg border p-3 space-y-3">
            <h3 className="font-semibold">{branch.schoolName}</h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{(["scores","attendance","comments","ratings"] as const).map(key => <div key={key}><p className="text-xs capitalize text-muted-foreground mb-1">{key}</p><CompletionBar label={branch.schoolName + " " + key} count={aggregateProgress(branch.classes.map(c => c[key] ?? null))}/></div>)}</div>
            <div className="space-y-2">
              <div className="hidden md:grid md:grid-cols-[1.1fr_.5fr_1fr_1fr_1fr_1fr] gap-3 text-xs font-semibold text-muted-foreground"><span>Class</span><span>Students</span><span>Scores</span><span>Attendance</span><span>Comments</span><span>Ratings</span></div>
              {rows.map(c => <div key={c.classId} className="grid gap-3 rounded-md border p-3 md:grid-cols-[1.1fr_.5fr_1fr_1fr_1fr_1fr] md:items-center">
                <div><p className="font-medium text-sm">{c.className}</p>{!c.commentLibraryAvailable && <p className="text-xs text-amber-700">Comment library unavailable</p>}</div>
                <p className="text-sm tabular-nums"><span className="md:hidden">Students: </span>{c.studentCount}</p>
                {([["Scores",c.scores],["Attendance",c.attendance],["Comments",c.comments],["Ratings",c.ratings ?? null]] as const).map(([label,count]) => <div key={label}><p className="mb-1 text-xs md:hidden">{label}</p><CompletionBar label={c.className + " " + label} count={count}/></div>)}
              </div>)}
              {!rows.length && <p className="text-sm text-muted-foreground">No classes match this view.</p>}
            </div>
          </section>;
        })}
        <p className="text-xs text-muted-foreground">Scores count confirmed CA1, CA2 and exam components for eligible subjects. Attendance counts valid saved student records, excluding exempt classes. Comments count saved, valid teacher selections, not automatic principal suggestions. Ratings count students with saved valid ratings in all five behavioural traits. N/A means no required records. Overall percentages are weighted by required records.</p>
      </>}
    </CardContent>}
  </Card>;
}
