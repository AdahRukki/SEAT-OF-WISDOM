import { formatStudentName } from "@shared/student-name";
import { validAttendancePeriod, validTotalSchoolDays } from "@shared/attendance-total";
import { completionPercent } from "@shared/score-completion";
import { parsePresentDays, savedAttendance, fillEmptyAttendance, attendanceDraftEntries, matchesAttendanceStudent, type AttendanceDrafts, type AttendanceEntry } from "@shared/attendance-register";
import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { fetchWithTimeout } from "@/lib/request";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Check, Lock, Loader2, RefreshCw, Search, X } from "lucide-react";
import type { Class, StudentWithDetails } from "@shared/schema";

type AttendanceContext = { classId: string; className: string; term: string; session: string };
interface AttendanceManagementProps {
  selectedSchoolId?: string;
  teacherContext?: AttendanceContext;
  adminContext?: AttendanceContext;
  readOnly?: boolean;
}
const EMPTY_ATTENDANCE: AttendanceEntry[] = [];

// Drafts are in memory only, scoped to the authenticated user and academic period.
// Switching classes/tabs preserves work; a full reload/logout clears it.
const draftsByScope = new Map<string, AttendanceDrafts>();
const activeSaves = new Set<string>();
const draftListeners = new Set<() => void>();
const EMPTY_DRAFTS: AttendanceDrafts = {};
function subscribeDrafts(listener: () => void) { draftListeners.add(listener); return () => { draftListeners.delete(listener); }; }
function notifyDrafts() { for (const listener of draftListeners) listener(); }
let draftOwner: string | undefined;
function warnOnUnload(event: BeforeUnloadEvent) {
  if (draftsByScope.size) { event.preventDefault(); event.returnValue = ""; }
}
function rememberDraft(scope: string, value: AttendanceDrafts) {
  if (Object.keys(value).length) draftsByScope.set(scope, value);
  else draftsByScope.delete(scope);
  if (draftsByScope.size) window.addEventListener("beforeunload", warnOnUnload);
  else window.removeEventListener("beforeunload", warnOnUnload);
  notifyDrafts();
}

export function AttendanceManagement({ selectedSchoolId, teacherContext, adminContext, readOnly = false }: AttendanceManagementProps) {
  const shared = teacherContext ?? adminContext;
  const [classId, setClassId] = useState("");
  const [term, setTerm] = useState("");
  const [session, setSession] = useState("");
  const { user } = useAuth();
  const { data: classes = [] } = useQuery<Class[]>({
    queryKey: ["/api/admin/classes", selectedSchoolId],
    enabled: !!selectedSchoolId && !shared,
  });
  const { data: academicInfo } = useQuery<{ currentTerm: string | null; currentSession: string | null }>({
    queryKey: selectedSchoolId ? ["/api/current-academic-info", selectedSchoolId] : ["/api/current-academic-info"],
    queryFn: () => apiRequest(selectedSchoolId ? `/api/current-academic-info?schoolId=${selectedSchoolId}` : "/api/current-academic-info"),
    enabled: !shared,
  });
  useEffect(() => {
    if (academicInfo?.currentTerm) setTerm(previous => previous || academicInfo.currentTerm || "");
    if (academicInfo?.currentSession) setSession(previous => previous || academicInfo.currentSession || "");
  }, [academicInfo]);
  const context = shared ?? { classId, className: classes.find(c => c.id === classId)?.name ?? "", term, session };
  const owner = user?.id;
  if (draftOwner !== owner) { draftsByScope.clear(); draftOwner = owner; window.removeEventListener("beforeunload", warnOnUnload); }
  const scope = JSON.stringify([owner, selectedSchoolId, context.classId, context.term, context.session]);
  if (!selectedSchoolId || !owner) return <p className="p-4 text-sm text-muted-foreground">Select a school to manage attendance.</p>;
  return <div className="space-y-3">
    {!shared && <div className="grid gap-2 sm:grid-cols-3">
      <div><Label>Class</Label><Select value={classId} onValueChange={setClassId}><SelectTrigger><SelectValue placeholder="Select class"/></SelectTrigger><SelectContent>{classes.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Term</Label><Select value={term} onValueChange={setTerm}><SelectTrigger><SelectValue placeholder="Select term"/></SelectTrigger><SelectContent>{["First Term","Second Term","Third Term"].map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent></Select></div>
      <div><Label>Session</Label><Select value={session} onValueChange={setSession}><SelectTrigger><SelectValue placeholder="Select session"/></SelectTrigger><SelectContent>{Array.from(new Set(["2023/2024","2024/2025","2025/2026",academicInfo?.currentSession,session].filter((s): s is string => !!s))).map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select></div>
    </div>}
    {context.classId && validAttendancePeriod(context.term, context.session) ? <AttendanceRegister readOnly={readOnly} key={scope} scope={scope} context={context} teacher={!!teacherContext} adminShared={!!adminContext} owner={owner}/> : <p className="text-sm text-muted-foreground">Select a class, term and session.</p>}
  </div>;
}

function AttendanceRegister({ scope, context, teacher, adminShared, owner, readOnly }: { readOnly: boolean; scope: string; context: AttendanceContext; teacher: boolean; adminShared: boolean; owner: string }) {
  const { classId, term, session } = context;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const drafts = useSyncExternalStore(subscribeDrafts, () => draftsByScope.get(scope) ?? EMPTY_DRAFTS);
  const [onlyOutstanding, setOnlyOutstanding] = useState(false);
  const [studentSearch, setStudentSearch] = useState("");
  const saving = useSyncExternalStore(subscribeDrafts, () => activeSaves.has(scope));
  const [saveProgress, setSaveProgress] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const inputRefs = useRef(new Map<string, HTMLInputElement>());
  const attendanceKey = ["/api/admin/attendance/class", classId, term, session];
  const historyUrl = readOnly && adminShared
    ? "/api/admin/students/historical-by-class?" + new URLSearchParams({classId, term, session}) : "";
  const roster = useQuery<StudentWithDetails[]>({
    queryKey: historyUrl ? [historyUrl] : teacher ? ["/api/teacher/students", classId] : adminShared ? [`/api/admin/students/by-class/${classId}`] : ["/api/admin/classes", classId, "students"],
    queryFn: () => apiRequest(historyUrl ? historyUrl : teacher ? `/api/teacher/students?classId=${encodeURIComponent(classId)}` : adminShared ? `/api/admin/students/by-class/${classId}` : `/api/admin/classes/${classId}/students`),
  });
  const attendance = useQuery<AttendanceEntry[]>({
    queryKey: attendanceKey,
    queryFn: () => apiRequest(`/api/admin/attendance/class/${classId}?term=${encodeURIComponent(term)}&session=${encodeURIComponent(session)}`),
    staleTime: 0,
  });
  const { data: academyTotal, isLoading: totalLoading, isError: totalError, refetch: refreshTotal } = useQuery<{ totalDays: number | null }>({
    queryKey: ["/api/admin/attendance/total-days", term, session],
    queryFn: () => apiRequest(`/api/admin/attendance/total-days?term=${encodeURIComponent(term)}&session=${encodeURIComponent(session)}`),
    staleTime: 0, refetchOnWindowFocus: true,
  });
  const totalDaysForClass = academyTotal?.totalDays ?? 0;
  const students = [...(roster.data ?? [])].sort((a,b) => formatStudentName(a.user).localeCompare(formatStudentName(b.user)));
  const ids = students.map(s => s.id);
  const saved = savedAttendance(attendance.data ?? EMPTY_ATTENDANCE, ids, totalDaysForClass);
  const recorded = new Map((attendance.data ?? EMPTY_ATTENDANCE).map(record => [record.studentId, record]));
  const entries = attendanceDraftEntries(drafts, ids, totalDaysForClass);
  const invalid = entries.filter(row => row.presentDays === null);
  const eligibleRows = students.filter(s => !onlyOutstanding || !saved.has(s.id) || drafts[s.id] !== undefined);
  const rows = eligibleRows.filter(s => matchesAttendanceStudent(formatStudentName(s.user), s.studentId, studentSearch));
  const isSearching = studentSearch.trim().length > 0;
  const rowNumbers = new Map(students.map((student, index) => [student.id, index + 1]));
  const ready = !readOnly && !roster.isError && !attendance.isError && !totalError && !roster.isPending && !attendance.isPending && !totalLoading && validTotalSchoolDays(totalDaysForClass);
  const updateDrafts = (next: AttendanceDrafts) => { if (draftOwner === owner) rememberDraft(scope, next); };
  const edit = (id: string, value: string) => {
    const next = { ...drafts };
    if ((saved.has(id) && value === String(saved.get(id)!.presentDays)) || (!recorded.has(id) && value === "")) delete next[id];
    else next[id] = value;
    updateDrafts(next);
    setErrors(previous => { const nextErrors = {...previous}; delete nextErrors[id]; return nextErrors; });
  };
  const refresh = () => { void roster.refetch(); void attendance.refetch(); void refreshTotal(); };
  const saveAll = async () => {
    if (activeSaves.has(scope) || !ready || !entries.length || invalid.length) return;
    if (!navigator.onLine) { toast({ title: "Connect to the internet", description: "Your entries are still here. Reconnect to save attendance.", variant: "destructive" }); return; }
    const token = localStorage.getItem("auth_token");
    if (!token) { toast({ title: "Sign in again", variant: "destructive" }); return; }
    activeSaves.add(scope); notifyDrafts(); setSaveProgress(0); setErrors({});
    const remaining = { ...drafts };
    const failures: Record<string, string> = {};
    let confirmed = 0;
    try {
      // Reuse the existing validated endpoint with bounded concurrency. Never
      // queue a stale attendance write for later offline replay.
      for (let i = 0; i < entries.length; i += 3) {
        if (localStorage.getItem("auth_token") !== token || draftOwner !== owner || !navigator.onLine) break;
        const batch = entries.slice(i, i + 3);
        await Promise.all(batch.map(async entry => {
          const presentDays = entry.presentDays!;
          const body = { studentId: entry.studentId, classId, term, session, totalDays: totalDaysForClass, presentDays, absentDays: totalDaysForClass - presentDays };
          try {
            const response = await fetchWithTimeout("/api/admin/attendance", {
              method: "POST", credentials: "include", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
            }, 30000);
            const result = await response.json().catch(() => null);
            if (!response.ok) throw new Error(result?.error || `Save failed (${response.status})`);
            if (!result || result.studentId !== body.studentId || result.classId !== classId || result.term !== term || result.session !== session || result.totalDays !== body.totalDays || result.presentDays !== presentDays || result.absentDays !== body.absentDays) throw new Error("Save not confirmed. Refresh and retry.");
            if (draftOwner !== owner || localStorage.getItem("auth_token") !== token) return;
            confirmed++;
            delete remaining[entry.studentId];
            queryClient.setQueryData<AttendanceEntry[]>(attendanceKey, previous => [...(previous ?? []).filter(r => r.studentId !== entry.studentId), result]);
          } catch (error) { failures[entry.studentId] = error instanceof Error ? error.message : "Save not confirmed. Retry."; }
          finally { setSaveProgress(n => n + 1); }
        }));
        if (Object.values(failures).some(message => /total school days|total days have changed|session expired|attendance access denied/i.test(message))) break;
      }
      if (draftOwner === owner && localStorage.getItem("auth_token") === token) {
        updateDrafts(remaining); setErrors(failures);
        toast({ title: confirmed === entries.length ? "Attendance saved" : "Some entries not confirmed", description: `${confirmed} of ${entries.length} saved. ${confirmed < entries.length ? "Remaining entries are kept for retry." : ""}`, variant: confirmed === entries.length ? "default" : "destructive" });
        void queryClient.invalidateQueries({ queryKey: ["/api/admin/attendance"] });
        void queryClient.invalidateQueries({ queryKey: ["/api/admin/assessment-progress"] });
      }
    } finally { activeSaves.delete(scope); notifyDrafts(); }
  };

  return <div className="space-y-3" data-testid="attendance-register">
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{context.className} · {term} · {session}</span>
      <span className="flex items-center gap-1 font-semibold" data-testid="academy-total-school-days"><Lock className="h-3.5 w-3.5"/>{totalDaysForClass > 0 ? `${totalDaysForClass} school days` : "Total not set"}</span>
    </div>
    {roster.isPending || attendance.isPending || totalLoading ? <p role="status" className="flex gap-2 py-5 text-sm"><Loader2 className="h-4 w-4 animate-spin"/>Loading attendance…</p>
      : roster.isError || attendance.isError || totalError || !academyTotal ? <div role="alert" className="space-y-2 text-sm"><p>Could not load attendance. Your unsaved entries are retained.</p><Button variant="outline" onClick={refresh}><RefreshCw className="mr-2 h-4 w-4"/>Retry</Button></div>
      : totalDaysForClass <= 0 ? <p className="rounded-md border p-4 text-sm">Waiting for the main administrator to set total school days in General attendance.</p>
      : !students.length ? <p className="p-3 text-sm text-muted-foreground">No students in this class.</p>
      : <>
      <div className="rounded-lg border p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><strong>Saved: {saved.size} of {students.length}</strong><span>{completionPercent(saved.size, students.length)}%</span></div>
        <div role="progressbar" aria-label="Saved attendance" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completionPercent(saved.size,students.length)} className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-green-600" style={{width:`${completionPercent(saved.size,students.length)}%`}}/></div>
        <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground"><span>{students.length-saved.size} not recorded</span><span>{entries.length} unsaved changes</span></div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="outline" disabled={saving || !ready || !ids.some(id => !recorded.has(id) && (drafts[id] === undefined || drafts[id] === ""))} onClick={() => updateDrafts(fillEmptyAttendance(drafts, ids, recorded, totalDaysForClass))}>Fill empty with {totalDaysForClass} days</Button>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyOutstanding} onChange={event => setOnlyOutstanding(event.target.checked)}/>Unrecorded / unsaved only</label>
      </div>
      <div className="space-y-1">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true"/>
          <Input type="search" value={studentSearch} onChange={event => setStudentSearch(event.target.value)} placeholder="Search name or student ID" aria-label="Search attendance students" data-testid="attendance-student-search" className="min-h-11 pl-9 pr-10 [&::-webkit-search-cancel-button]:hidden"/>
          {studentSearch && <button type="button" aria-label="Clear attendance search" onClick={() => setStudentSearch("")} className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4"/></button>}
        </div>
        {isSearching && <p role="status" className="text-xs text-muted-foreground">Showing {rows.length} of {eligibleRows.length} students. Save attendance and bulk fill still apply to the whole class.</p>}
      </div>
      <div className="rounded-lg border overflow-hidden">
        <div className="grid grid-cols-[minmax(0,1fr)_4rem_3.2rem_2.7rem] sm:grid-cols-[minmax(0,1fr)_5rem_4rem_4rem] gap-2 bg-muted px-2 py-2 text-xs font-semibold"><span>Student</span><span>Present</span><span>Absent</span><span>%</span></div>
        {rows.map((student,index) => {
          const record = saved.get(student.id);
          const previousRecord = recorded.get(student.id);
          const dirty = drafts[student.id] !== undefined;
          const value = drafts[student.id] ?? (previousRecord ? String(previousRecord.presentDays) : "");
          const present = parsePresentDays(value,totalDaysForClass);
          const invalidValue = dirty && present === null;
          return <div key={student.id} className="border-t px-2 py-2">
            <div className="grid grid-cols-[minmax(0,1fr)_4rem_3.2rem_2.7rem] sm:grid-cols-[minmax(0,1fr)_5rem_4rem_4rem] gap-2 items-center">
              <div className="min-w-0"><p className="text-sm font-medium break-words">{rowNumbers.get(student.id)}. {formatStudentName(student.user)}</p><p className="text-[11px] text-muted-foreground break-words">{student.studentId} {dirty ? "· Unsaved" : record ? "· Saved" : previousRecord ? "· Review record" : "· Not recorded"}</p></div>
              <Input ref={el => { if(el) inputRefs.current.set(student.id,el); else inputRefs.current.delete(student.id); }} aria-label={`Present days for ${formatStudentName(student.user)}`} aria-invalid={invalidValue} data-testid={`attendance-present-${student.id}`} type="text" inputMode="numeric" className={`h-10 min-w-0 px-1 text-center tabular-nums ${invalidValue?"border-destructive":""}`} value={value} placeholder="—" readOnly={readOnly} disabled={saving} onChange={e => edit(student.id,e.target.value)} onKeyDown={e => { if(e.key==="Enter"){ e.preventDefault(); const next=rows[index+1]; if(next) inputRefs.current.get(next.id)?.focus(); else e.currentTarget.blur(); } }}/>
              <span className="text-center text-sm tabular-nums">{present === null ? "—" : totalDaysForClass-present}</span>
              <span className="text-center text-xs tabular-nums">{present === null ? "—" : Math.round(present/totalDaysForClass*100)+"%"}</span>
            </div>
            {previousRecord && !record && !dirty && <p className="text-xs text-amber-700 mt-1">Existing record needs review. Edit present days to save against the current total.</p>}
            {errors[student.id] && <p role="alert" className="text-xs text-destructive mt-1">{errors[student.id]}</p>}
            {invalidValue && <p className="text-xs text-destructive mt-1">Enter whole days from 0 to {totalDaysForClass}.</p>}
          </div>;
        })}
        {!rows.length && <p className="p-3 text-sm text-muted-foreground">{isSearching ? "No students match your search and filters." : "All attendance recorded."}</p>}
      </div>
      <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background p-2 shadow-sm">
        <span className="text-xs text-muted-foreground">{saving ? `Saving ${saveProgress} of ${entries.length}…` : `${entries.length} unsaved`}</span>
        <div className="flex gap-2"><Button variant="ghost" size="sm" disabled={saving || !Object.keys(drafts).length} onClick={() => { if(window.confirm("Discard unsaved attendance changes for this class?")) {updateDrafts({});setErrors({});} }}>Discard</Button><Button size="sm" disabled={saving || !ready || !entries.length || !!invalid.length} onClick={() => void saveAll()}><Check className="mr-1 h-4 w-4"/>{saving ? "Saving…" : "Save attendance"}</Button></div>
      </div>
      </>}
  </div>;
}
