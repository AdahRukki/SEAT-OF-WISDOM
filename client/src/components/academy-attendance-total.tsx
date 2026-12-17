import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { fetchWithTimeout } from "@/lib/request";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalendarCheck } from "lucide-react";
import { ATTENDANCE_TERMS, validAttendancePeriod, validTotalSchoolDays } from "@shared/attendance-total";
import type { School } from "@shared/schema";

export function AcademyAttendanceTotal({ schools }: { schools: School[] }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [term, setTerm] = useState("");
  const [session, setSession] = useState("");
  const [days, setDays] = useState("");
  useEffect(() => {
    if (!schools.length) return;
    const terms = new Set(schools.map(school => school.currentTerm));
    const sessions = new Set(schools.map(school => school.currentSession));
    if (terms.size === 1 && schools[0].currentTerm) setTerm(previous => previous || schools[0].currentTerm || "");
    if (sessions.size === 1 && schools[0].currentSession) setSession(previous => previous || schools[0].currentSession || "");
  }, [schools]);
  const validPeriod = validAttendancePeriod(term, session);
  const total = useQuery<{ totalDays: number | null }>({
    queryKey: ["/api/admin/attendance/total-days", term, session],
    queryFn: () => apiRequest(`/api/admin/attendance/total-days?term=${encodeURIComponent(term)}&session=${encodeURIComponent(session)}`),
    enabled: user?.role === "admin" && validPeriod,
    staleTime: 0,
  });
  useEffect(() => { setDays(total.data?.totalDays == null ? "" : String(total.data.totalDays)); }, [term, session, total.data?.totalDays]);
  const save = useMutation({
    mutationFn: async (input: { term: string; session: string; totalDays: number }): Promise<{ totalDays: number; updatedCount: number }> => {
      if (!navigator.onLine) throw new Error("Connect to the internet before updating all schools.");
      const token = localStorage.getItem("auth_token");
      if (!token) throw new Error("Please sign in again.");
      const response = await fetchWithTimeout("/api/admin/attendance/total-days", {
        method: "PUT", credentials: "include",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }, 30000);
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !validTotalSchoolDays(result.totalDays) || typeof result.updatedCount !== "number") throw new Error(result.error || "Could not confirm update.");
      return result;
    },
    onSuccess: result => toast({ title: "Total school days saved", description: `${result.totalDays} days for all schools. ${result.updatedCount} existing attendance records updated.` }),
    onError: (error: Error) => toast({ title: "Update not confirmed", description: error.message, variant: "destructive" }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/attendance/total-days"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/attendance/class"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/attendance/student"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/attendance"] });
    },
  });
  if (user?.role !== "admin") return null;
  const locked = save.isPending;
  return <Card>
    <CardHeader><CardTitle className="flex items-center gap-2"><CalendarCheck className="h-5 w-5" />Total Attendance — All Schools</CardTitle>
      <CardDescription>Set the total school days for every branch for the selected term and session. Teachers enter present days only.</CardDescription></CardHeader>
    <CardContent className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm">Term<select className="block min-h-11 w-full rounded-md border bg-background px-2" value={term} disabled={locked} onChange={event => setTerm(event.target.value)}>
          <option value="">Select term</option>{ATTENDANCE_TERMS.map(value => <option key={value}>{value}</option>)}</select></label>
        <label className="space-y-1 text-sm">Session<Input placeholder="2026/2027" value={session} disabled={locked} onChange={event => setSession(event.target.value)} /></label>
        <label className="space-y-1 text-sm">Total school days<Input type="number" min={1} max={200} step={1} value={days} disabled={locked || !validPeriod || total.isPending || total.isError} onChange={event => setDays(event.target.value)} /></label>
      </div>
      {validPeriod && total.isError && <p role="alert" className="text-sm text-destructive">Unable to load current total. <button type="button" className="underline" onClick={() => void total.refetch()}>Retry</button></p>}
      {validPeriod && total.isSuccess && <p className="text-sm text-muted-foreground">{total.data.totalDays === null ? "Not yet configured." : `Current total: ${total.data.totalDays} days.`} Existing present days remain unchanged; absent days will be recalculated. Issued report snapshots are not modified.</p>}
      <Button disabled={locked || !validPeriod || !total.isSuccess || !validTotalSchoolDays(Number(days))} onClick={() => {
        if (window.confirm(`Set ${days} school days for ALL schools for ${term}, ${session}? Existing absent days will be recalculated.`)) save.mutate({ term, session, totalDays: Number(days) });
      }}>{locked ? "Saving…" : "Apply to All Schools"}</Button>
    </CardContent>
  </Card>;
}
