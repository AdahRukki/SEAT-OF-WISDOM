import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ATTENDANCE_TERMS, validAttendancePeriod } from "@shared/attendance-total";
import { validNextTermDate } from "@shared/next-term-date";
import type { School } from "@shared/schema";

export function AcademyNextTermDate({schools}: {schools: School[]}) {
  const {toast} = useToast();
  const qc = useQueryClient();
  const [term,setTerm] = useState("");
  const [session,setSession] = useState("");
  const [date,setDate] = useState("");
  useEffect(() => {
    if (schools.length && new Set(schools.map(s=>s.currentTerm)).size===1) setTerm(old=>old || schools[0].currentTerm || "");
    if (schools.length && new Set(schools.map(s=>s.currentSession)).size===1) setSession(old=>old || schools[0].currentSession || "");
  },[schools]);
  const valid = validAttendancePeriod(term,session);
  const saved = useQuery<{date:string|null}>({
    queryKey:["/api/admin/next-term-date",term,session],
    queryFn:()=>apiRequest("/api/admin/next-term-date?"+new URLSearchParams({term,session})),
    enabled:valid, staleTime:0,
  });
  useEffect(()=>setDate(saved.data?.date || ""),[term,session,saved.data?.date]);
  const save = useMutation({
    mutationFn:(input:{term:string;session:string;date:string})=>apiRequest("/api/admin/next-term-date",{method:"PUT",body:input}),
    onSuccess:()=>{
      void qc.invalidateQueries({queryKey:["/api/admin/next-term-date"]});
      void qc.invalidateQueries({queryKey:["/api/admin/report-card-preview"]});
      toast({title:"Next term date saved",description:"Applies to all schools for the selected reporting period."});
    },
    onError:(error:Error)=>toast({title:"Date not saved",description:error.message,variant:"destructive"}),
  });
  return <Card data-testid="academy-next-term-date">
    <CardHeader><CardTitle>Next Term Begins — All Schools</CardTitle><CardDescription>Choose the term and session whose report cards will display this resumption date. Saving does not publish results or advance the calendar.</CardDescription></CardHeader>
    <CardContent className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm">Reporting term<select className="block min-h-11 w-full rounded-md border bg-background px-2" value={term} disabled={save.isPending} onChange={e=>setTerm(e.target.value)}><option value="">Select term</option>{ATTENDANCE_TERMS.map(t=><option key={t}>{t}</option>)}</select></label>
        <label className="space-y-1 text-sm">Academic session<Input value={session} placeholder="2026/2027" disabled={save.isPending} onChange={e=>setSession(e.target.value)} /></label>
        <label className="space-y-1 text-sm">Next term begins<Input type="date" value={date} disabled={!valid || !saved.isSuccess || saved.isFetching || save.isPending} onChange={e=>setDate(e.target.value)} /></label>
      </div>
      {valid && saved.isError && <p role="alert" className="text-sm text-destructive">Could not load saved date. <button type="button" className="underline" onClick={()=>void saved.refetch()}>Retry</button></p>}
      {valid && saved.isSuccess && <p className="text-sm text-muted-foreground">{saved.data.date ? "Saved date: " + saved.data.date : "No shared date saved yet."} Previously issued report snapshots remain unchanged.</p>}
      <Button disabled={!valid || !saved.isSuccess || saved.isFetching || save.isPending || !validNextTermDate(date)} onClick={()=>save.mutate({term,session,date})}>{save.isPending ? "Saving…" : "Save for All Schools"}</Button>
    </CardContent>
  </Card>;
}
