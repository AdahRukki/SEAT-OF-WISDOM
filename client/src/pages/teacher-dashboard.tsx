import { mayEditAcademicPeriod, periodReadOnlyMessage, type SchoolPeriod } from "@shared/academic-period-access";
import { useEffect, useState } from "react";
import type { ReportCardParams } from "@/lib/report-card-template";
import { ReportPreviewFrame } from "@/components/report-preview-frame";
import { saveOfficialReportsAsA4Pdf } from "@/lib/bulk-report-pdf";
import { useQuery } from "@tanstack/react-query";
import { ReportCommentSelector } from "@/components/report-comment-selector";
import { TeacherGradesInterface } from "@/components/teacher-grades-interface";
import { AttendanceManagement } from "@/components/attendance-management";
import { hasPermission } from "@shared/permissions";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScoreEntryGrid } from "@/components/score-entry-grid";
import { SCORE_FIELDS, recordedScoreText } from "@shared/score-completion";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BookOpen, Save, LogOut, CalendarCheck, MessageSquare, Star } from "lucide-react";

type TeacherTab = "scores" | "attendance" | "comments" | "ratings";

type ClassInfo = { id: string; name: string };
type StudentInfo = { id: string; firstName?: string; lastName?: string; studentId?: string; user?: { firstName?: string; lastName?: string } };
type SubjectInfo = { id: string; name: string; customName?: string | null };
type Assessment = { studentId: string; firstCA?: number | null; secondCA?: number | null; exam?: number | null; confirmedZeroMask?: number | null };

async function teacherRequest<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${response.status})`);
  }
  return response.json();
}

export default function TeacherDashboard() {
  const { user, logout } = useAuth();
  const [selectedTab, setSelectedTab] = useState<TeacherTab>("scores");
  const canEnterAttendance = hasPermission(user?.role, user?.permissions, "teacher_attendance_access");
  const canSelectComments = hasPermission(user?.role, user?.permissions, "report_comments_teacher_access");
  const tabs = [
    { id: "scores" as const, label: "Scores", icon: BookOpen },
    ...(canEnterAttendance ? [{ id: "attendance" as const, label: "Attendance", icon: CalendarCheck }] : []),
    ...(canSelectComments ? [{ id: "ratings" as const, label: "Ratings", icon: Star }, { id: "comments" as const, label: "Comments", icon: MessageSquare }] : []),
  ];
  const activeTab = tabs.find(tab => tab.id === selectedTab)?.id ?? "scores";
  const [loggingOut, setLoggingOut] = useState(false);
  const [assignedClasses, setAssignedClasses] = useState<ClassInfo[]>([]);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [rosterReady, setRosterReady] = useState("");
  const assignedClass = assignedClasses.find(cls => cls.id === selectedClassId) ?? null;
  const [students, setStudents] = useState<StudentInfo[]>([]);
  const [subjects, setSubjects] = useState<SubjectInfo[]>([]);
  const [error, setError] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [term, setTerm] = useState("");
  const [currentTerm, setCurrentTerm] = useState("");
  const [session, setSession] = useState("");
  const [scores, setScores] = useState<Record<string, { firstCA: string; secondCA: string; exam: string }>>({});
  const [busy, setBusy] = useState(false);
  const [originalScores, setOriginalScores] = useState<typeof scores>({});
  const [savedMessage, setSavedMessage] = useState("");
  const [loadedContext, setLoadedContext] = useState("");
  const token = localStorage.getItem("auth_token") || "";
  const [reportStudentId, setReportStudentId] = useState("");
  const [downloadingReport, setDownloadingReport] = useState(false);
  const teacherReport = useQuery<{payload: {params: ReportCardParams}; legacy: boolean}>({
    queryKey: ["/api/teacher/issued-report", assignedClass?.id, reportStudentId, term, session],
    queryFn: () => teacherRequest("/api/teacher/issued-report?" + new URLSearchParams({classId: selectedClassId, studentId: reportStudentId, term, session}), token),
    enabled: !!token && !!assignedClass && !!reportStudentId && !!term && !!session,
    retry: false, staleTime: 0, refetchOnMount: "always"
  });

  const calendar = useQuery<SchoolPeriod>({
    queryKey: ["/api/current-academic-info", user?.schoolId],
    queryFn: () => teacherRequest<SchoolPeriod>(`/api/current-academic-info?schoolId=${user?.schoolId}`, token),
    enabled: !!token && !!user?.schoolId,
    refetchOnWindowFocus: "always", refetchInterval: 60000,
  });
  useEffect(() => {
    // A refresh must never move a draft to a different term.
    const info = calendar.data;
    if (currentTerm || !info?.currentTerm || !info.currentSession) return;
    setTerm(info.currentTerm);
    setCurrentTerm(info.currentTerm);
    setSession(info.currentSession);
  }, [calendar.data, currentTerm]);
  const activePeriod = calendar.isError ? undefined : calendar.data;
  const scoresReadOnly = !mayEditAcademicPeriod(user?.role, activePeriod, term, session);
  const registerReadOnly = !mayEditAcademicPeriod(user?.role, activePeriod, currentTerm, session);

  useEffect(() => {
    if (!token || user?.role !== "teacher") return;
    let cancelled = false;
    setAssignedClasses([]);
    setSelectedClassId("");
    teacherRequest<ClassInfo[]>("/api/teacher/classes", token).then(list => {
      if (cancelled) return;
      setAssignedClasses(list);
      setSelectedClassId(list[0]?.id ?? "");
      if (!list.length) setError("No classes assigned. Contact your administrator.");
    }).catch(err => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [token, user?.id, user?.role]);

  useEffect(() => {
    setRosterReady("");
    setReportStudentId("");
    setStudents([]);
    setSubjects([]);
    setSubjectId("");
    setScores({});
    setOriginalScores({});
    setLoadedContext("");
    setSavedMessage("");
    if (!token || !selectedClassId) return;
    let cancelled = false;
    const query = new URLSearchParams({ classId: selectedClassId });
    Promise.all([
      teacherRequest<StudentInfo[]>(`/api/teacher/students?${query}`, token),
      teacherRequest<SubjectInfo[]>(`/api/teacher/subjects?${query}`, token),
    ]).then(([classStudents, classSubjects]) => {
      if (cancelled) return;
      setStudents(classStudents);
      setSubjects(classSubjects);
      setRosterReady(selectedClassId);
    }).catch(err => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [token, selectedClassId]);

  async function loadScores() {
    if (busy || !selectedClassId || rosterReady !== selectedClassId || !subjectId || !term || !session) return setError("Select a class, subject, term and session.");
    if (dirtyStudents.length && !window.confirm("Reload scores and discard unsaved changes?")) return;
    setBusy(true);
    setError("");
    setLoadedContext("");
    setSavedMessage("");
    try {
      const query = new URLSearchParams({ classId: selectedClassId, subjectId, term, session });
      const assessments = await teacherRequest<Assessment[]>(`/api/teacher/assessments?${query}`, token);
      const values: typeof scores = {};
      for (const score of assessments) {
        values[score.studentId] = {
          firstCA: recordedScoreText(score, "firstCA"),
          secondCA: recordedScoreText(score, "secondCA"),
          exam: recordedScoreText(score, "exam"),
        };
      }
      setScores(values);
      setOriginalScores(values);
      setLoadedContext([selectedClassId, subjectId, term, session].join("|"));
    } catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function saveScore(studentId: string) {
    if (scoresReadOnly) return setError(periodReadOnlyMessage);
    if (!assignedClass || !subjectId || !session) return setError("Select a class, subject and session first.");
    if (loadedContext !== [selectedClassId, subjectId, term, session].join("|")) return setError("Load scores for the selected subject, term and session before saving.");
    const values = scores[studentId];
    if (!values || [values.firstCA, values.secondCA, values.exam].every(value => value === "")) return setError("Enter at least one score before saving.");
    if ([["firstCA", 20], ["secondCA", 20], ["exam", 60]].some(([field, maximum]) => { const value = values[field as keyof typeof values]; return value !== "" && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > Number(maximum)); })) return setError("Scores must be within CA1 /20, CA2 /20, and Exam /60.");
    const value = scores[studentId] || { firstCA: "", secondCA: "", exam: "" };
    setBusy(true);
    setError("");
    setSavedMessage("");
    try {
      await teacherRequest("/api/teacher/assessments", token, {
        method: "POST",
        body: JSON.stringify({
          classId: assignedClass.id, studentId, subjectId, term, session,
          scoreEntryVersion: 2,
          ...Object.fromEntries(SCORE_FIELDS.filter(field => value[field] !== "" && value[field] !== (originalScores[studentId]?.[field] ?? "")).map(field => [field, Number(value[field])])),
        }),
      });
      setOriginalScores(prev => ({ ...prev, [studentId]: value }));
      setSavedMessage("Score saved successfully.");
    } catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }


  const context = [selectedClassId, subjectId, term, session].join("|");
  const dirtyStudents = students.filter(student => {
    const current = scores[student.id];
    if (!current) return false;
    const saved = originalScores[student.id];
    return SCORE_FIELDS.some(field => current[field] !== "" && current[field] !== (saved?.[field] ?? ""));
  });
  function allowContextChange() {
    return !busy && (!dirtyStudents.length || window.confirm("You have unsaved scores. Change selection without saving them?"));
  }
  function changeClass(classId: string) {
    if (!allowContextChange()) return;
    setRosterReady("");
    setLoadedContext("");
    setScores({});
    setOriginalScores({});
    setStudents([]);
    setSubjects([]);
    setSubjectId("");
    setSavedMessage("");
    setError("");
    setSelectedClassId(classId);
  }
  function handleLogout() {
    if (busy || loggingOut) return;
    if (dirtyStudents.length && !window.confirm("You have unsaved scores. Log out without saving them?")) return;
    setLoggingOut(true);
    logout();
  }
  async function saveAllScores() {
    if (scoresReadOnly) return setError(periodReadOnlyMessage);
    if (busy || !assignedClass || rosterReady !== selectedClassId || loadedContext !== context) return setError("Load scores for the selected subject and term before saving.");
    if (!dirtyStudents.length) return setSavedMessage("No changes to save.");
    for (const student of dirtyStudents) {
      const v = scores[student.id];
      if (([["firstCA",20],["secondCA",20],["exam",60]] as const).some(([field,max]) => v[field] !== "" && (!Number.isFinite(Number(v[field])) || Number(v[field]) < 0 || Number(v[field]) > max))) {
        return setError("Scores must be within CA1 /20, CA2 /20 and Exam /60.");
      }
    }
    setBusy(true);
    setError("");
    setSavedMessage("");
    let saved = 0;
    try {
      for (const student of dirtyStudents) {
        const v = scores[student.id];
        await teacherRequest("/api/teacher/assessments", token, {
          method: "POST",
          body: JSON.stringify({ classId: assignedClass?.id, studentId: student.id, subjectId, term, session,
            scoreEntryVersion: 2,
            ...Object.fromEntries(SCORE_FIELDS.filter(field => v[field] !== "" && v[field] !== (originalScores[student.id]?.[field] ?? "")).map(field => [field, Number(v[field])])) }),
        });
        setOriginalScores(prev => ({...prev, [student.id]: v}));
        saved++;
      }
      setSavedMessage(saved + " student scores saved.");
    } catch (err: any) {
      setError(saved + " saved before an error: " + err.message);
    } finally { setBusy(false); }
  }
  function changeScore(id: string, field: string, value: string) {
    if (scoresReadOnly) return;
    setScores(prev => ({
      ...prev,
      [id]: {
        firstCA: prev[id]?.firstCA ?? "",
        secondCA: prev[id]?.secondCA ?? "",
        exam: prev[id]?.exam ?? "",
        [field]: value,
      }
    }));
  }
  function handleKeyDown(event: any, studentId: string, field: string) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const fields = ["firstCA","secondCA","exam"];
    const index = students.findIndex(s => s.id === studentId);
    const nextField = fields.indexOf(field) < 2 ? fields[fields.indexOf(field)+1] : fields[0];
    const nextStudent = fields.indexOf(field) < 2 ? studentId : students[index+1]?.id;
    if (nextStudent) (document.querySelector(`[data-student-id="${nextStudent}"][data-field="${nextField}"]`) as HTMLElement | null)?.focus();
  }
  const assessments = students.filter(student => originalScores[student.id]).map(student => ({
    studentId: student.id,
    confirmedZeroMask: 7, // originalScores contains only verified values returned by the server
    ...Object.fromEntries((["firstCA","secondCA","exam"] as const).map(field => [field, originalScores[student.id][field] === "" ? null : Number(originalScores[student.id][field])])),
  }));
  if (!token) return <p className="p-6">Please sign in again.</p>;
  return <main className="max-w-6xl mx-auto p-4 sm:p-6 space-y-4 pb-28 sm:pb-28" style={{ paddingBottom: "calc(7rem + env(safe-area-inset-bottom, 0px))" }}>
    <header className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold">{tabs.find(tab => tab.id === activeTab)?.label}</h1>
        <p className="text-sm text-muted-foreground">{assignedClasses.length} assigned {assignedClasses.length === 1 ? "class" : "classes"}{assignedClass ? " · " + assignedClass.name : ""}</p>
      </div>
      <Button type="button" variant="outline" size="sm" className="shrink-0 min-h-11" onClick={handleLogout} disabled={busy || loggingOut} data-testid="teacher-logout">
        <LogOut className="mr-2 h-4 w-4" />{loggingOut ? "Logging out…" : "Logout"}
      </Button>
    </header>
    <div className="rounded-lg border bg-card p-3">
      <label className="block space-y-1 text-sm font-medium">Assigned class
        <select aria-label="Assigned class" className="block w-full min-w-0 border rounded min-h-11 px-2 text-sm bg-background" value={selectedClassId} disabled={busy || !assignedClasses.length} onChange={e => changeClass(e.target.value)}>
          <option value="" disabled>Select class</option>
          {assignedClasses.map(cls => <option key={cls.id} value={cls.id}>{cls.name}</option>)}
        </select>
      </label>
    </div>
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {!calendar.isPending && (activeTab === "scores" ? scoresReadOnly : registerReadOnly) &&
      <p role="status" className="rounded-md border bg-muted p-3 text-sm">{periodReadOnlyMessage}</p>}
    <section hidden={activeTab !== "scores"} aria-label="Score entry">
    {savedMessage && <p role="status" className="text-green-700">{savedMessage}</p>}
    <Card><CardHeader><CardTitle className="text-base">Published report cards</CardTitle><CardDescription>Read-only reports for your assigned class. Uses the academy's selected design.</CardDescription></CardHeader><CardContent className="space-y-3">
      <select aria-label="Choose student report" className="w-full rounded border bg-background p-2" value={reportStudentId} onChange={e=>setReportStudentId(e.target.value)}><option value="">Choose student</option>{students.map(s=><option key={s.id} value={s.id}>{[s.user?.firstName||s.firstName,s.user?.lastName||s.lastName].filter(Boolean).join(" ")} ({s.studentId||""})</option>)}</select>
      {reportStudentId && (teacherReport.isError ? <p role="alert" className="text-sm">{teacherReport.error instanceof Error ? teacherReport.error.message : "Report unavailable"}</p> : teacherReport.data ? <>
        {teacherReport.data.legacy && <p className="text-xs text-muted-foreground">Legacy report: based on recorded results, not an archived original.</p>}
        <ReportPreviewFrame title="Published student report" className="w-full h-[70vh] border bg-white" params={teacherReport.data.payload.params} template={"blaq"} />
        <Button disabled={downloadingReport} onClick={async()=>{ const p=teacherReport.data?.payload.params; if(!p)return; setDownloadingReport(true); try{const result=await saveOfficialReportsAsA4Pdf([{reportId:'',studentName:p.studentName,className:p.className,term:p.term,session:p.session,version:0,params:p}],"Report_"+p.studentName,undefined,"blaq");if(result.smallPrint.length)setError("PDF downloaded. Review print readability; some text may be below 8 pt.");}catch(e:any){setError(e?.message||"Report download failed");}finally{setDownloadingReport(false);}}}>{downloadingReport?"Preparing PDF…":"Download A4 PDF"}</Button>
      </> : <p className="text-sm">Loading report…</p>)}
    </CardContent></Card>
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base sm:text-lg"><BookOpen className="h-5 w-5 text-primary" />Score Entry</CardTitle>
        <CardDescription>CA1 /20 · CA2 /20 · Exam /60 · Total /100</CardDescription>
      </CardHeader>
      <CardContent className="px-3 sm:px-6 pt-0 pb-4">
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3 mb-4">
          <label className="space-y-1 text-xs">Term
            <select aria-label="Term" className="block w-full border rounded h-9 p-2 text-sm" value={term} disabled={busy} onChange={e => {if (!allowContextChange()) return; setTerm(e.target.value);setLoadedContext("");setScores({});setOriginalScores({});setSavedMessage("");}}>
              {["First Term","Second Term","Third Term"].map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-xs">Session
            <Input className="h-9" value={session} readOnly aria-label="Session" />
          </label>

          <label className="space-y-1 text-xs">Subject
            <select aria-label="Subject" className="block w-full border rounded h-9 p-2 text-sm" value={subjectId} disabled={busy || rosterReady !== selectedClassId || !selectedClassId} onChange={e => {if (!allowContextChange()) return; setSubjectId(e.target.value);setLoadedContext("");setScores({});setOriginalScores({});setSavedMessage("");}}>
              <option value="">Select subject</option>
              {subjects.map(subject => <option key={subject.id} value={subject.id}>{subject.customName || subject.name}</option>)}
            </select>
          </label>
        </div>
        <Button className="mb-4" variant="outline" onClick={loadScores} disabled={!selectedClassId || rosterReady !== selectedClassId || !subjectId || !term || !session || busy}>Load scores</Button>
        {loadedContext === context && selectedClassId && rosterReady === selectedClassId && subjectId ? <>
          <div className="rounded-xl border border-border overflow-hidden">
            <div className="flex justify-between px-3 py-2 bg-muted/40 border-b text-xs">
              <span>{students.length} students</span>
              <span>{students.filter(student => {
                const v = scores[student.id];
                return v && (v.firstCA !== "" || v.secondCA !== "" || v.exam !== "");
              }).length} / {students.length} scored</span>
            </div>
            <ScoreEntryGrid readOnly={scoresReadOnly}
              filteredStudents={[...students].sort((a,b) => (a.studentId || "").localeCompare(b.studentId || ""))}
              classAssessments={assessments}
              scoreInputs={scores}
              handleScoreChange={changeScore}
              handleKeyDown={handleKeyDown}
              calculateGrade={(total) => ({grade: total >= 70 ? "A" : total >= 60 ? "B" : total >= 50 ? "C" : total >= 40 ? "D" : "F"})}
            />
            <div className="flex justify-end px-3 py-3 bg-muted/40 border-t">
              <Button onClick={saveAllScores} disabled={scoresReadOnly || busy || dirtyStudents.length === 0}><Save className="h-4 w-4 mr-2" />{busy ? "Saving…" : "Save All Scores"}</Button>
            </div>
          </div>
        </> : <div className="py-12 text-center border-2 border-dashed rounded-xl text-muted-foreground">Select a subject and load scores for your assigned class.</div>}
      </CardContent>
    </Card>
    </section>
    {canSelectComments && <section hidden={activeTab !== "ratings"} aria-label="Student ratings">
      {assignedClass && currentTerm && session ? <TeacherGradesInterface readOnly={registerReadOnly} key={`ratings-${assignedClass.id}-${currentTerm}-${session}`} currentTerm={currentTerm} currentSession={session} sharedClassId={assignedClass.id} userSchoolId={user?.schoolId} teacherMode /> : <p className="p-4 text-sm text-muted-foreground">Select an assigned class and current academic period.</p>}
    </section>}
    {canSelectComments && <section hidden={activeTab !== "comments"} aria-label="Teacher comments">
    {assignedClass && currentTerm && session ? (
      <ReportCommentSelector readOnly={registerReadOnly} key={`comments-${assignedClass.id}-${currentTerm}-${session}`}
        classId={assignedClass.id} term={currentTerm} session={session} mode="teacher" defaultExpanded />
    ) : <p className="p-4 text-sm text-muted-foreground">Select an assigned class. The current academic term and session must be configured.</p>}
    </section>}
    {canEnterAttendance && <section hidden={activeTab !== "attendance"} aria-label="Attendance">
    {assignedClass && currentTerm && session ? (
      <Card>
        <CardHeader><CardTitle>Attendance</CardTitle><CardDescription>{assignedClass.name} · {currentTerm} · {session}</CardDescription></CardHeader>
        <CardContent>
          <AttendanceManagement readOnly={registerReadOnly} key={`attendance-${assignedClass.id}-${currentTerm}-${session}`}
            selectedSchoolId={user?.schoolId} teacherContext={{ classId: assignedClass.id, className: assignedClass.name, term: currentTerm, session }} />
        </CardContent>
      </Card>
    ) : <p className="p-4 text-sm text-muted-foreground">Select an assigned class. The current academic term and session must be configured.</p>}
    </section>}
    <nav aria-label="Teacher navigation" data-testid="teacher-bottom-navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background shadow-sm print:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
      <div className="mx-auto flex max-w-6xl items-stretch">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" data-testid={`teacher-tab-${id}`}
            aria-current={activeTab === id ? "page" : undefined}
            onClick={() => { setSelectedTab(id); window.scrollTo({ top: 0 }); }}
            className={`flex min-h-16 flex-1 flex-col items-center justify-center gap-1 px-2 py-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${activeTab === id ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted"}`}>
            <Icon className="h-5 w-5" aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </nav>
  </main>;
}
