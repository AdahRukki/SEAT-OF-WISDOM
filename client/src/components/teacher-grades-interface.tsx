import { schoolQueryUrl } from "@/lib/school-query-url";
import { RequestError } from "@/components/request-error";
import { formatStudentName } from "@shared/student-name";
import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { fetchWithTimeout } from "@/lib/request";
import { User, ChevronLeft, ChevronRight, Save, CheckCircle2 } from "lucide-react";
import type { StudentWithDetails, NonAcademicRating, UpdateNonAcademicRating, Class } from "@shared/schema";
import { getRatingText, updateNonAcademicRatingSchema } from "@shared/schema";
import { validRecordedRating, progressCount } from "@shared/assessment-progress";

const TRAITS = [
  { key: "attendancePunctuality", label: "Attendance & Punctuality" },
  { key: "neatnessOrganization", label: "Neatness & Organisation" },
  { key: "respectPoliteness", label: "Respect & Politeness" },
  { key: "participationTeamwork", label: "Participation & Teamwork" },
  { key: "responsibility", label: "Responsibility" },
] as const;
const RATING_OPTIONS = [2, 3, 4, 5] as const;
type Trait = typeof TRAITS[number]["key"];
type Draft = Record<Trait, number | null>;

function editableRating(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 2 && value <= 5 ? value : null;
}

function ratingDraft(rating?: NonAcademicRating): Draft {
  return {
    attendancePunctuality: editableRating(rating?.attendancePunctuality),
    neatnessOrganization: editableRating(rating?.neatnessOrganization),
    respectPoliteness: editableRating(rating?.respectPoliteness),
    participationTeamwork: editableRating(rating?.participationTeamwork),
    responsibility: editableRating(rating?.responsibility),
  };
}

interface TeacherGradesInterfaceProps {
  currentTerm: string;
  currentSession: string;
  userSchoolId?: string;
  sharedClassId?: string;
  teacherMode?: boolean;
  readOnly?: boolean;
}

export function TeacherGradesInterface({
  currentTerm, currentSession, userSchoolId, sharedClassId, teacherMode = false, readOnly = false
}: TeacherGradesInterfaceProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const editorRef = useRef<HTMLDivElement>(null);
  const [classChoice, setClassChoice] = useState("");
  const selectedClassId = sharedClassId ?? classChoice;
  const [selectedTerm, setSelectedTerm] = useState(currentTerm);
  const [selectedSession, setSelectedSession] = useState(currentSession);
  const [search, setSearch] = useState("");
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  useEffect(() => {
    if (currentTerm) setSelectedTerm(currentTerm);
    if (currentSession) setSelectedSession(currentSession);
  }, [currentTerm, currentSession]);

  const { data: classes = [] } = useQuery<Class[]>({
    queryKey: ["/api/admin/classes", userSchoolId],
    queryFn: () => apiRequest(schoolQueryUrl("/api/admin/classes", userSchoolId)),
    enabled: !!userSchoolId && !sharedClassId && !teacherMode,
  });
  const { data: academicSessions = [] } = useQuery<{id: string; sessionYear: string; isActive: boolean}[]>({
    queryKey: ["/api/admin/academic-sessions"],
    enabled: !sharedClassId && !teacherMode,
  });
  const rosterUrl = readOnly && !teacherMode
    ? "/api/admin/students/historical-by-class?" + new URLSearchParams({ classId: selectedClassId, term: selectedTerm, session: selectedSession })
    : teacherMode ? `/api/teacher/students?${new URLSearchParams({ classId: selectedClassId })}` : `/api/admin/students/by-class/${selectedClassId}`;
  const { data: classStudents = [], isLoading: studentsLoading, isError: studentsError, refetch: retryStudents } = useQuery<StudentWithDetails[]>({
    queryKey: [rosterUrl], queryFn: () => apiRequest(rosterUrl), enabled: !!selectedClassId,
  });
  const ratingsKey = ["/api/admin/non-academic-ratings", selectedClassId, selectedTerm, selectedSession];
  const periodReady = !!selectedClassId && !!selectedTerm && !!selectedSession;
  const { data: nonAcademicRatings = [], isLoading: ratingsLoading, isError: ratingsError, refetch: retryRatings } = useQuery<NonAcademicRating[]>({
    queryKey: ratingsKey,
    queryFn: () => apiRequest(`/api/admin/non-academic-ratings/${selectedClassId}/${encodeURIComponent(selectedTerm)}/${encodeURIComponent(selectedSession)}`),
    enabled: periodReady,
  });

  const scope = JSON.stringify([selectedClassId, selectedTerm, selectedSession]);
  const ratingsByStudent = new Map(nonAcademicRatings.map(r => [r.studentId, r]));
  const isRated = (studentId: string) => {
    const record = ratingsByStudent.get(studentId);
    return !!record && validRecordedRating(record);
  };
  const progress = progressCount(classStudents.filter(s => isRated(s.id)).length, classStudents.length);
  const filtered = classStudents.filter(student => {
    const matches = (formatStudentName(student.user) + " " + (student.studentId ?? "")).toLowerCase().includes(search.trim().toLowerCase());
    return matches && (!incompleteOnly || !isRated(student.id));
  });
  const selectedStudent = filtered.find(s => s.id === selections[scope]) ?? filtered[0];
  const selectedIndex = filtered.findIndex(s => s.id === selectedStudent?.id);
  const draftKey = JSON.stringify([scope, selectedStudent?.id]);
  const existing = selectedStudent ? ratingsByStudent.get(selectedStudent.id) : undefined;
  const draft = drafts[draftKey] ?? ratingDraft(existing);
  const legacyRating = !!existing && TRAITS.some(({key}) => existing[key] === 1);

  const saveNonAcademicRatingMutation = useMutation({
    mutationFn: async ({ data }: { data: UpdateNonAcademicRating; scope: string; draftKey: string; nextId?: string }): Promise<NonAcademicRating> => {
      // Never advance or count a rating that was merely queued offline.
      if (!navigator.onLine) throw new Error("Connect to the internet before saving ratings.");
      const token = localStorage.getItem("auth_token");
      if (!token) throw new Error("Please sign in again.");
      const response = await fetchWithTimeout('/api/admin/non-academic-ratings', {
        method: "POST", credentials: "include",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }, 30000);
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.id || result.studentId !== data.studentId || result.classId !== data.classId || result.term !== data.term || result.session !== data.session) {
        throw new Error(result?.error || "Rating save could not be confirmed. Refresh before retrying.");
      }
      return result;
    },
    onSuccess: (saved, variables) => {
      const { data, scope: savedScope, draftKey: savedKey, nextId } = variables;
      queryClient.setQueryData<NonAcademicRating[]>(["/api/admin/non-academic-ratings", data.classId, data.term, data.session], old => [
        ...(old ?? []).filter(record => record.studentId !== saved.studentId), saved,
      ]);
      setDrafts(old => {
        const next = { ...old };
        delete next[savedKey];
        return next;
      });
      if (nextId) setSelections(old => ({ ...old, [savedScope]: nextId }));
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/non-academic-ratings"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/assessment-progress"] });
      toast({ description: "Ratings saved successfully." });
    },
    onError: (error: Error) => toast({ description: error.message || "Failed to save ratings", variant: "destructive" }),
  });
  const pending = saveNonAcademicRatingMutation.isPending;
  const selectStudent = (studentId: string) => setSelections(old => ({ ...old, [scope]: studentId }));
  const setRating = (key: Trait, value: number) => setDrafts(old => ({ ...old, [draftKey]: { ...(old[draftKey] ?? draft), [key]: value } }));
  const setAll = (value: number) => setDrafts(old => ({
    ...old, [draftKey]: {
      attendancePunctuality: value, neatnessOrganization: value, respectPoliteness: value,
      participationTeamwork: value, responsibility: value,
    },
  }));
  const payload = updateNonAcademicRatingSchema.safeParse({
    studentId: selectedStudent?.id, classId: selectedClassId, term: selectedTerm, session: selectedSession, ...draft,
  });
  const save = (advance: boolean) => {
    if (readOnly || !payload.success || pending || !selectedStudent) return;
    saveNonAcademicRatingMutation.mutate({
      data: payload.data, scope, draftKey,
      nextId: advance ? filtered[selectedIndex + 1]?.id : undefined,
    });
  };

  return <div className="min-w-0 max-w-full space-y-4">
    {!sharedClassId && <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><User className="h-5 w-5 shrink-0" />Behavioural Ratings</CardTitle>
        <CardDescription>Rate each student's five behavioural traits from 2 to 5.</CardDescription>
      </CardHeader>
      <CardContent className="grid min-w-0 gap-3 sm:grid-cols-3">
        <div className="min-w-0"><Label>Term</Label>
          <Select value={selectedTerm} onValueChange={setSelectedTerm} disabled={pending}>
            <SelectTrigger data-testid="select-term"><SelectValue placeholder="Choose a term" /></SelectTrigger>
            <SelectContent>{["First Term", "Second Term", "Third Term"].map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="min-w-0"><Label>Session</Label>
          <Select value={selectedSession} onValueChange={setSelectedSession} disabled={pending}>
            <SelectTrigger data-testid="select-session"><SelectValue placeholder="Choose a session" /></SelectTrigger>
            <SelectContent>{[...new Set([...academicSessions.map(s => s.sessionYear), currentSession].filter(Boolean))].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="min-w-0"><Label>Class</Label>
          <Select value={selectedClassId} onValueChange={setClassChoice} disabled={pending}>
            <SelectTrigger data-testid="select-class"><SelectValue placeholder="Choose a class" /></SelectTrigger>
            <SelectContent>{classes.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </CardContent>
    </Card>}
    {!periodReady ? <p className="text-sm text-muted-foreground">Select a class, term and session.</p>
      : studentsError ? <RequestError message="Class students could not be loaded." retry={() => void retryStudents()} />
      : ratingsError ? <RequestError message="Ratings could not be loaded." retry={() => void retryRatings()} />
      : studentsLoading || ratingsLoading ? <Card><CardContent className="space-y-3 p-4">{Array.from({length: 5}, (_,i) => <Skeleton key={i} className="h-12 w-full" />)}</CardContent></Card>
      : <Card className="min-w-0" data-testid="student-ratings">
        <CardHeader className="space-y-2 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-lg">Student ratings</CardTitle>
            <span className="text-sm font-semibold tabular-nums">{progress.saved}/{progress.expected} rated</span>
          </div>
          <div role="progressbar" aria-label="Ratings recording progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} className="h-2.5 rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-full bg-green-600" style={{width: `${progress.percent}%`}} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground">{progress.percent}% complete</span>
            {progress.expected > 0 && progress.saved === progress.expected && <span className="flex items-center gap-1 text-green-700 dark:text-green-400"><CheckCircle2 className="h-4 w-4" />Class complete</span>}
          </div>
        </CardHeader>
        <CardContent className="min-w-0 space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Input className="w-full min-w-0 sm:max-w-xs" value={search} onChange={e => setSearch(e.target.value)} disabled={pending} placeholder="Search name or student ID" aria-label="Search students" />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={incompleteOnly} onChange={e => setIncompleteOnly(e.target.checked)} disabled={pending} />Incomplete students only</label>
          </div>
          {!selectedStudent ? <p className="py-4 text-center text-sm text-muted-foreground">{incompleteOnly && progress.saved === progress.expected && progress.expected > 0 ? "All students have saved ratings." : "No students match this view."}</p>
          : <div ref={editorRef} className="min-w-0 space-y-4 rounded-lg border p-3 sm:p-5" data-testid="student-rating-editor">
            <div className="flex min-w-0 items-center gap-2">
              <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" disabled={pending || selectedIndex <= 0} onClick={() => selectStudent(filtered[selectedIndex - 1].id)} aria-label="Previous student"><ChevronLeft className="h-5 w-5" /></Button>
              <div className="min-w-0 flex-1 text-center">
                <p className="break-words font-semibold">{formatStudentName(selectedStudent.user)}</p>
                <p className="text-xs text-muted-foreground">Student {selectedIndex + 1} of {filtered.length} · {isRated(selectedStudent.id) ? "Rated" : "Not rated"}</p>
              </div>
              <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" disabled={pending || selectedIndex >= filtered.length - 1} onClick={() => selectStudent(filtered[selectedIndex + 1].id)} aria-label="Next student"><ChevronRight className="h-5 w-5" /></Button>
            </div>
            <select className="min-h-11 w-full min-w-0 max-w-full rounded-md border bg-background px-2 text-sm" aria-label="Choose student" value={selectedStudent.id} disabled={pending} onChange={e => selectStudent(e.target.value)}>
              {filtered.map(s => <option key={s.id} value={s.id}>{formatStudentName(s.user)}{isRated(s.id) ? " — Rated" : ""}</option>)}
            </select>
            {legacyRating && <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">A saved rating of 1 is retained in the record. Choose a new rating from 2–5 for that category if you want to edit this record.</p>}
            <div className="space-y-2">
              <p className="text-sm font-medium">Quick select — apply to all five traits</p>
              <div className="grid grid-cols-4 gap-2">
                {RATING_OPTIONS.map(n => <Button key={n} variant="outline" className="min-h-11 min-w-0 px-1" disabled={readOnly || pending} onClick={() => setAll(n)} data-testid={`rating-all-${n}`}>All {n}</Button>)}
              </div>
            </div>
            <div className="grid min-w-0 gap-3 lg:grid-cols-2">
              {TRAITS.map(({key,label}) => <div key={key} className="min-w-0 space-y-1.5" role="group" aria-label={label}>
                <Label className="block text-sm">{label}</Label>
                <div className="grid grid-cols-4 gap-2">
                  {RATING_OPTIONS.map(n => <Button key={n} type="button" variant={draft[key] === n ? "default" : "outline"} aria-pressed={draft[key] === n} aria-label={`${label}: ${n} ${getRatingText(n)}`} className={`min-h-11 min-w-0 flex-col gap-0 px-0.5 py-1 ${draft[key] === n ? "bg-green-700 text-white hover:bg-green-800" : ""}`} disabled={readOnly || pending} onClick={() => setRating(key,n)} data-testid={`rating-${key}-${n}`}>
                    <span className="text-base font-semibold">{n}</span><span className="text-[10px] leading-tight">{getRatingText(n)}</span>
                  </Button>)}
                </div>
              </div>)}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="min-h-11 flex-1" disabled={readOnly || pending || !payload.success} onClick={() => save(false)} data-testid="button-save-ratings"><Save className="mr-1 h-4 w-4" />Save</Button>
              <Button className="min-h-11 flex-[2]" disabled={readOnly || pending || !payload.success} onClick={() => save(true)} data-testid="button-save-next-ratings">{pending ? "Saving…" : selectedIndex === filtered.length-1 ? "Save ratings" : "Save & Next Student"}<ChevronRight className="ml-1 h-4 w-4" /></Button>
            </div>
            {!payload.success && <p className="text-xs text-muted-foreground">Select all five ratings before saving.</p>}
          </div>}
          <div className="hidden xl:block min-w-0">
            <p className="mb-2 text-sm font-medium">Class overview</p>
            <Table className="w-full table-fixed">
              <TableHeader><TableRow>
                <TableHead className="w-[29%] whitespace-normal">Student</TableHead>
                {TRAITS.map(({key,label}) => <TableHead key={key} className="whitespace-normal break-words text-center text-xs">{label}</TableHead>)}
                <TableHead className="w-[12%] text-center">Action</TableHead>
              </TableRow></TableHeader>
              <TableBody>{filtered.map(student => {
                const record = ratingsByStudent.get(student.id);
                return <TableRow key={student.id} className={student.id === selectedStudent?.id ? "bg-muted/50" : ""}>
                  <TableCell className="whitespace-normal break-words font-medium">{formatStudentName(student.user)}</TableCell>
                  {TRAITS.map(({key}) => <TableCell key={key} className="text-center"><Badge variant="outline" title={record?.[key] == null ? "Not rated" : getRatingText(record[key]!)}>{record?.[key] ?? "—"}</Badge></TableCell>)}
                  <TableCell className="text-center"><Button size="sm" variant="outline" disabled={pending} onClick={() => { selectStudent(student.id); editorRef.current?.scrollIntoView({block:"start"}); }} data-testid={`rating-button-${student.id}`}>{isRated(student.id) ? "Edit" : "Rate"}</Button></TableCell>
                </TableRow>;
              })}</TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>}
  </div>;
}
