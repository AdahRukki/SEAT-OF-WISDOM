import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { fetchWithTimeout } from "@/lib/request";
import { Button } from "@/components/ui/button";

export function EnableAllTeacherReportAccessButton({ disabled = false }: { disabled?: boolean }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const enableAllTeacherReportAccess = useMutation({
    mutationFn: async (): Promise<{ count: number }> => {
      // Permission grants must never be silently queued for offline replay.
      if (!navigator.onLine) throw new Error("Connect to the internet before changing access.");
      const token = localStorage.getItem("auth_token");
      if (!token) throw new Error("Please sign in again.");
      const response = await fetchWithTimeout('/api/admin/teachers/enable-report-access', {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, credentials: 'include',
      }, 30000);
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not confirm access update.");
      if (typeof result.count !== "number") throw new Error("Could not confirm access update.");
      return result;
    },
    onSuccess: result => {
      toast({ title: "Teacher access updated", description: `Ratings, comments and attendance enabled for ${result.count} teacher account(s) across all schools.` });
    },
    onError: (error: Error) => toast({ title: "Access update not confirmed", description: error.message + " Refresh before retrying.", variant: "destructive" }),
    onSettled: () => { void queryClient.invalidateQueries({ queryKey: ['/api/admin/users?adminOnly=true'] }); },
  });

  if (user?.role !== "admin") return null;
  return (
<Button
                  type="button"
                  data-testid="enable-all-teacher-report-access"
                  disabled={enableAllTeacherReportAccess.isPending || disabled}
                  onClick={() => enableAllTeacherReportAccess.mutate()}
                  className="h-auto min-h-11 whitespace-normal text-center"
                  title="Enable ratings, report card comments and attendance for every teacher across all schools, regardless of filters"
                >
                  {enableAllTeacherReportAccess.isPending ? "Enabling access…" : "Enable Ratings, Comments & Attendance for All Teachers"}
                </Button>
  );
}
