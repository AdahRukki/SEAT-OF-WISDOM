import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

interface SubjectOption {
  id: string;
  name: string;
  customName?: string | null;
  isOptional: boolean;
}
interface Registration { studentId: string; subjectIds: string[] }
interface ExistingScoreEvidence {
  studentId: string;
  subjectId: string;
  hasPositiveMark: boolean;
  terms: string[];
}
interface RegistrationResponse {
  readOnlyReason?: string | null;
  availableSubjects: SubjectOption[];
  registrations: Registration[];
  existingScores: ExistingScoreEvidence[];
}
interface StudentOption { id: string; user: { firstName: string; lastName: string; middleName?: string | null } }

export function SeniorSubjectRegistration({
  classId, session, students, onSaved,
}: {
  classId: string;
  session: string;
  students: StudentOption[];
  onSaved?: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const queryKey = ["/api/admin/report-subjects", classId, session];
  const { data, isLoading, isError, refetch } = useQuery<RegistrationResponse>({
    queryKey,
    queryFn: () => apiRequest(`/api/admin/report-subjects/${classId}/${encodeURIComponent(session)}`),
    enabled: !!classId && !!session,
  });
  const readOnly = !!data?.readOnlyReason;
  const subjects = data?.availableSubjects || [];
  const mandatory = subjects.filter(subject => !subject.isOptional);
  const optional = subjects.filter(subject => subject.isOptional);
  const [selectedSubject, setSelectedSubject] = useState("");
  const [selectedStudents, setSelectedStudents] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [showCategories, setShowCategories] = useState(false);
  const selected = optional.find(s => s.id === selectedSubject);
  const existingSelection = useMemo(() => {
    const classStudentIds = new Set(students.map(st => st.id));
    return data?.registrations
      .filter(row => classStudentIds.has(row.studentId) && row.subjectIds.includes(selectedSubject))
      .map(row => row.studentId) || [];
  }, [data, selectedSubject, students]);
  const evidence = useMemo(() => {
    const rows = data?.existingScores || [];
    return new Map(rows.filter(row => row.subjectId === selectedSubject)
      .map(row => [row.studentId, row]));
  }, [data, selectedSubject]);
  const markedStudentIds = useMemo(
    () => [...evidence.values()].filter(row => row.hasPositiveMark).map(row => row.studentId),
    [evidence],
  );
  const zeroOnlyCount = [...evidence.values()].filter(row => !row.hasPositiveMark).length;
  const markedNotSelected = markedStudentIds.filter(id => !selectedStudents.includes(id));
  const changed = [...selectedStudents].sort().join(",") !== [...existingSelection].sort().join(",");
  const filteredStudents = students.filter(st => (
    `${st.user.firstName} ${st.user.middleName || ""} ${st.user.lastName}`.toLowerCase().includes(search.toLowerCase())
  ));

  useEffect(() => {
    if (!optional.some(s => s.id === selectedSubject)) setSelectedSubject(optional[0]?.id || "");
  }, [data, selectedSubject, classId, session]);

  useEffect(() => {
    setSelectedStudents(existingSelection);
  }, [existingSelection, classId, session]);

  const save = useMutation({
    mutationFn: () => apiRequest(
      `/api/admin/report-subjects/${classId}/${encodeURIComponent(session)}/optional/${selectedSubject}`,
      { method: "PUT", body: { studentIds: selectedStudents } },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      onSaved?.();
      toast({ title: "Optional subject registration saved" });
    },
    onError: (error: Error) => toast({
      title: "Unable to save optional subject registration",
      description: error.message, variant: "destructive",
    }),
  });
  const classification = useMutation({
    mutationFn: (input: { subjectId: string; isOptional: boolean }) => apiRequest(
      `/api/admin/report-subjects/${classId}/${encodeURIComponent(session)}/optional/${input.subjectId}`,
      { method: "PATCH", body: { isOptional: input.isOptional } },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      onSaved?.();
      toast({ title: "Subject category updated" });
    },
    onError: (error: Error) => toast({ title: "Unable to change subject category", description: error.message, variant: "destructive" }),
  });
  const toggleStudent = (id: string, checked: boolean) => {
    setSelectedStudents(current => checked ? [...new Set([...current, id])] : current.filter(s => s !== id));
  };
  if (isLoading) return (
    <div role="status" aria-label="Loading subject register" className="space-y-3 rounded-lg border p-4">
      {[0, 1, 2].map(i => <div key={i} className="h-6 rounded bg-muted animate-pulse motion-reduce:animate-none" />)}
    </div>
  );
  if (isError || !data) return (
    <div role="alert" className="rounded-lg border p-4 text-sm">
      Unable to load subject registration.
      <Button variant="outline" size="sm" className="ml-2" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">SS2 / SS3 Subject Register</CardTitle>
        {readOnly && <p role="status" className="text-sm">{data.readOnlyReason}</p>}
        <CardDescription>
          Mandatory subjects automatically apply to everyone in this session. Choose an optional subject and tick
          only the students offering it for {session}. Other classes are unaffected.
        </CardDescription>
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline">{mandatory.length} mandatory</Badge>
          <Badge variant="outline">{optional.length} optional</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="rounded-md border p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Subject categories</p>
            <Button variant="outline" size="sm" onClick={() => setShowCategories(v => !v)}>
              {showCategories ? "Hide categories" : "Set optional subjects"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            All subjects start as mandatory. Only mark subjects that students choose as optional.
            Classifications apply to this academic session only, not earlier or future sessions.
          </p>
          {showCategories && (
            <div className="space-y-2">
              {subjects.map(subject => (
                <div key={subject.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                  <span className="text-sm">{subject.customName || subject.name}</span>
                  <Button
                    size="sm"
                    disabled={readOnly || classification.isPending || save.isPending || changed}
                    variant={subject.isOptional ? "secondary" : "outline"}
                    onClick={() => {
                      const nextType = subject.isOptional ? "mandatory" : "optional";
                      if (window.confirm(`Change ${subject.customName || subject.name} to ${nextType}? This classification will affect reports for the selected academic session. Check existing marks first.`)) {
                        classification.mutate({ subjectId: subject.id, isOptional: !subject.isOptional });
                      }
                    }}
                  >
                    {subject.isOptional ? "Optional — make mandatory" : "Mandatory — make optional"}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
        {optional.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No optional subjects are configured. Mandatory subjects apply automatically.
          </p>
        ) : (
          <>
            <div className="space-y-1">
              <Label>Optional subject</Label>
              <Select value={selectedSubject} onValueChange={setSelectedSubject}>
                <SelectTrigger><SelectValue placeholder="Choose optional subject" /></SelectTrigger>
                <SelectContent>
                  {optional.map(subject => (
                    <SelectItem key={subject.id} value={subject.id}>{subject.customName || subject.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap justify-between gap-2 items-center">
              <p className="text-sm font-medium">{selectedStudents.length} / {students.length} students selected for {selected?.customName || selected?.name || "this subject"}</p>
              <Input value={search} onChange={e => setSearch(e.target.value)}
                placeholder="Search student" className="w-full sm:w-56" />
            </div>
            <div className="rounded-md border p-3 space-y-2">
              <p className="text-sm font-medium">Previously recorded marks</p>
              <p className="text-xs text-muted-foreground">
                {markedStudentIds.length} student(s) have positive marks in this subject; {zeroOnlyCount}
                have zero-only records that may be placeholders or genuine zero results.
                No scores will be changed by subject registration.
              </p>
              {markedNotSelected.length > 0 && (
                <p className="text-xs text-amber-700">
                  {markedNotSelected.length} student(s) with recorded marks are unchecked.
                  Saving is blocked until they are included or their scores are reviewed.
                </p>
              )}
              <Button variant="outline" size="sm"
                disabled={readOnly || markedStudentIds.length === 0 || save.isPending || classification.isPending}
                onClick={() => setSelectedStudents(current => [...new Set([...current, ...markedStudentIds])])}>
                Suggest students from existing marks
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm"
                disabled={readOnly || save.isPending || classification.isPending || filteredStudents.length === 0}
                onClick={() => setSelectedStudents(current => [
                  ...new Set([...current, ...filteredStudents.map(st => st.id)]),
                ])}>Select all visible</Button>
              <Button variant="outline" size="sm"
                disabled={readOnly || save.isPending || classification.isPending || filteredStudents.length === 0}
                onClick={() => {
                  const visible = new Set(filteredStudents.map(st => st.id));
                  setSelectedStudents(current => current.filter(id => !visible.has(id)));
                }}>Clear visible</Button>
            </div>
            <div className="max-h-72 overflow-y-auto border rounded-md divide-y">
              {isLoading ? (
                <p className="p-3 text-sm">Loading students and subjects...</p>
              ) : filteredStudents.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">No matching students.</p>
              ) : filteredStudents.map(student => (
                <label key={student.id} className="flex gap-3 items-center p-3 text-sm cursor-pointer">
                  <Checkbox checked={selectedStudents.includes(student.id)}
                    disabled={readOnly || save.isPending || classification.isPending}
                    onCheckedChange={v => toggleStudent(student.id, v === true)} />
                  <span className="flex-1">{student.user.firstName} {student.user.middleName || ""} {student.user.lastName}</span>
                  {evidence.get(student.id)?.hasPositiveMark ? (
                    <Badge variant="outline">Existing marks</Badge>
                  ) : evidence.has(student.id) ? (
                    <Badge variant="outline">Zero-only: review</Badge>
                  ) : null}
                </label>
              ))}
            </div>
            <div className="flex gap-2 flex-wrap justify-between items-center">
              <p className="text-xs text-muted-foreground">
                Unchecked students do not offer this optional subject. A recorded zero mark remains valid for selected students.
              </p>
              <Button disabled={readOnly || !selectedSubject || !changed || markedNotSelected.length > 0 || save.isPending || classification.isPending || isLoading}
                onClick={() => save.mutate()}>
                {save.isPending ? "Saving..." : "Save Subject Registration"}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
