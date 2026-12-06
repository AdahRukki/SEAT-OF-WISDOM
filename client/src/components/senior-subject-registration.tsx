import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

interface SubjectOption { id: string; name: string; customName?: string | null }
interface Registration { studentId: string; subjectIds: string[] }
interface RegistrationResponse {
  availableSubjects: SubjectOption[];
  registrations: Registration[];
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
  const [studentId, setStudentId] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const queryKey = ["/api/admin/report-subjects", classId, session];
  const { data, isLoading } = useQuery<RegistrationResponse>({
    queryKey,
    queryFn: () => apiRequest(`/api/admin/report-subjects/${classId}/${encodeURIComponent(session)}`),
    enabled: !!classId && !!session,
  });

  useEffect(() => {
    if (!students.some(s => s.id === studentId)) {
      setStudentId(students[0]?.id || "");
    }
  }, [students, studentId]);

  const registration = data?.registrations.find(r => r.studentId === studentId);
  useEffect(() => {
    // Changing the student must never carry the previous student's choices over.
    setSelected(registration?.subjectIds || []);
  }, [studentId, data]);

  const save = useMutation({
    mutationFn: () => apiRequest(
      `/api/admin/report-subjects/${classId}/${encodeURIComponent(session)}/${studentId}`,
      { method: "PUT", body: { subjectIds: selected } },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      onSaved?.();
      toast({ title: "Subject registration saved" });
    },
    onError: () => toast({ title: "Unable to save subject registration", variant: "destructive" }),
  });

  const configuredCount = data?.registrations.filter(r => students.some(s => s.id === r.studentId)).length || 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">SS2 / SS3 Subject Registration</CardTitle>
        <CardDescription>
          Select the subjects each student actually studies for {session}. Unselected
          electives are excluded from report validation and results; zero scores in
          selected subjects remain valid. Register students before generating reports.
        </CardDescription>
        <div><Badge variant="outline">{configuredCount} / {students.length} students registered</Badge></div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <Label>Student</Label>
          <Select value={studentId} onValueChange={setStudentId}>
            <SelectTrigger><SelectValue placeholder="Choose student" /></SelectTrigger>
            <SelectContent>
              {students.map(student => (
                <SelectItem key={student.id} value={student.id}>
                  {student.user.firstName} {student.user.middleName || ""} {student.user.lastName}
                  {data?.registrations.some(r => r.studentId === student.id) ? " (Registered)" : " (Not registered)"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading available subjects...</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(data?.availableSubjects || []).map(subject => (
              <label key={subject.id} className="flex items-center gap-2 rounded-md border p-2 text-sm cursor-pointer">
                <Checkbox
                  checked={selected.includes(subject.id)}
                  onCheckedChange={checked => setSelected(current =>
                    checked === true
                      ? [...new Set([...current, subject.id])]
                      : current.filter(id => id !== subject.id)
                  )}
                />
                <span>{subject.customName || subject.name}</span>
              </label>
            ))}
          </div>
        )}
        <div className="flex justify-between gap-3 items-center flex-wrap">
          <p className="text-xs text-muted-foreground">
            {selected.length} selected. A blank elective is not a failed subject.
          </p>
          <Button
            onClick={() => save.mutate()}
            disabled={!studentId || selected.length === 0 || save.isPending || isLoading}
          >
            {save.isPending ? "Saving..." : "Save Student Subjects"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
