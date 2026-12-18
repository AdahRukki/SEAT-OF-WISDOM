import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Lock, Unlock } from "lucide-react";
import { validAttendancePeriod } from "@shared/attendance-total";
import { formatStudentName } from "@shared/student-name";
import type { StudentWithDetails } from "@shared/schema";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";

type Props = {
  schoolId: string; schoolName: string; classId: string; className: string;
  term: string; session: string; students: StudentWithDetails[]; busy: boolean;
};
type Result = {
  enabled: boolean;
  outcomes: {className: string; count: number; skipped: string[]; error?: string}[];
};

export function StudentReportAccess({ schoolId, schoolName, classId, className, term, session, students, busy }: Props) {
  const [studentId, setStudentId] = useState("");
  const [confirm, setConfirm] = useState<boolean | null>(null);
  const student = students.find(s => s.id === studentId);
  const target = [schoolName, classId ? className : "All classes",
    student && formatStudentName(student.user), term, session].filter(Boolean).join(" · ");
  const action = useMutation<Result, Error, boolean>({
    mutationFn: enabled => apiRequest("/api/admin/student-report-access", {
      method: "POST", timeoutMs: 90000, onlineOnly: true,
      body: {
        schoolId, term, session, enabled,
        ...(studentId ? { scope: "student", classId, studentId }
          : classId ? { scope: "class", classId } : { scope: "school" }),
      },
    }),
    retry: false, networkMode: "always",
  });
  const blocked = busy || action.isPending || !schoolId || !validAttendancePeriod(term, session)
    || Boolean(studentId && !student) || Boolean(classId && !className);
  const result = action.data;
  const count = result?.outcomes.reduce((n, row) => n + row.count, 0) ?? 0;
  const skipped = result?.outcomes.reduce((n, row) => n + row.skipped.length, 0) ?? 0;
  const failed = result?.outcomes.filter(r=>r.error).length ?? 0;

  return <section className="rounded-lg border p-4 space-y-3" aria-label="Student report access">
    <h3 className="font-semibold">Student report access</h3>
    {schoolId ? <>
      <p className="text-sm text-muted-foreground">{target}</p>
      {classId && <label className="block text-sm">Student
        <select className="block w-full mt-1 rounded-md border bg-background p-2" value={studentId}
          disabled={busy || action.isPending} onChange={e => { setStudentId(e.target.value); action.reset(); }}>
          <option value="">All students in this class</option>
          {students.map(s => <option key={s.id} value={s.id}>{formatStudentName(s.user)} · {s.studentId}</option>)}
        </select>
      </label>}
      <div className="flex gap-2 flex-wrap">
        <Button disabled={blocked} onClick={()=>setConfirm(true)} className="bg-green-700 hover:bg-green-800 text-white">
          <Unlock className="w-4 h-4 mr-2" />{action.isPending ? "Updating access…" : studentId ? "Give student access" : "Give students access"}
        </Button>
        <Button variant="outline" disabled={blocked} onClick={()=>setConfirm(false)}>
          <Lock className="w-4 h-4 mr-2" />Hide {studentId ? "report" : "reports"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Students can view and download their own reports. No batch generation or term change is needed.</p>
      <AlertDialog open={confirm !== null} onOpenChange={open=>{ if (!open) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm ? "Give report access?" : "Hide reports from students?"}</AlertDialogTitle>
            <AlertDialogDescription>
              <strong className="block mb-2">{target}</strong>
              {confirm ? "Each student sees their own issued report. Where none exists, the portal shows complete results, including later edits. Students with missing marks or required comments are skipped."
                : "Students in this selection will lose portal access to these reports until you give access again. Existing records and downloaded copies are unchanged."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={blocked} onClick={()=>{ if (confirm !== null) action.mutate(confirm); }}>
              {confirm ? "Give access" : "Hide from students"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {action.isError && <p role="alert" className="text-sm text-destructive">Could not confirm the update. Check your connection and retry the same selection.</p>}
      {result && <div role="status" className="rounded-md bg-muted p-3 text-sm space-y-1">
        <strong>{result.enabled ? "Access granted" : "Reports hidden"} · {count}</strong>
        {skipped > 0 && <p>{skipped} skipped. Complete the missing records and give access again.</p>}
        {failed > 0 && <p className="text-destructive">{failed} class updates failed.</p>}
        <details open={skipped + failed > 0}>
          <summary className="cursor-pointer">Class details</summary>
          <div className="max-h-56 overflow-auto mt-2">
            {result.outcomes.map((r,i)=><div key={i} className="py-1">
              <b>{r.className}</b> · {r.error || r.count}
              {r.skipped.map((s,j)=><p key={j} className="text-xs">{s}</p>)}
            </div>)}
          </div>
        </details>
      </div>}
    </> : <p className="text-sm text-muted-foreground">Choose one school above to manage report access.</p>}
  </section>;
}
