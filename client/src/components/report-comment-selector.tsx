import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";

type CommentOption = { id: string; text: string; band: string; classCode: string; role: "teacher" | "principal" };
type StudentComment = {
  studentId: string;
  rollNumber: string;
  name: string;
  teacherCommentId: string | null;
  principalCommentId: string | null;
  principalSuggestedId: string | null;
  savedPrincipalComment?: CommentOption | null;
};
type CommentsResponse = {
  classCode: string;
  teacherOptions: CommentOption[];
  principalOptions: CommentOption[];
  students: StudentComment[];
  historical: boolean;
};

type CommentRole = "teacher" | "principal";

export function ReportCommentSelector({
  classId, term, session, mode = "teacher", canEditPrincipal = false, readOnly = false, defaultExpanded = false, onSaved,
}: {
  classId: string;
  term: string;
  session: string;
  mode?: "teacher" | "principal" | "both";
  canEditPrincipal?: boolean;
  readOnly?: boolean;
  defaultExpanded?: boolean;
  onSaved?: () => void;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [search, setSearch] = useState("");
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const queryKey = ["/api/admin/report-comments", classId, term, session];
  const { data, isLoading, isError } = useQuery<CommentsResponse>({
    queryKey,
    queryFn: () => apiRequest(`/api/admin/report-comments/${encodeURIComponent(classId)}/${encodeURIComponent(term)}/${encodeURIComponent(session)}`),
    enabled: !!classId && !!term && !!session && expanded,
    staleTime: 10000,
  });
  const [submitting, setSubmitting] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: async (value: { studentId: string; role: CommentRole; commentId: string | null }) => {
      setSubmitting(`${value.studentId}-${value.role}`);
      return apiRequest(`/api/admin/report-comments/${encodeURIComponent(classId)}/${encodeURIComponent(term)}/${encodeURIComponent(session)}/${value.studentId}`, {
        method: "PUT", body: { role: value.role, commentId: value.commentId },
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      // New comments can change report-issuance readiness. Already issued
      // report snapshots remain unchanged until a main-admin revision.
      onSaved?.();
      toast({ title: "Report comment saved" });
    },
    onError: (error: Error) => toast({
      title: "Comment was not saved",
      description: error.message,
      variant: "destructive",
    }),
    onSettled: () => setSubmitting(null),
  });

  const filtered = useMemo(() => (data?.students ?? []).filter(student =>
    `${student.name} ${student.rollNumber}`.toLowerCase().includes(search.toLowerCase())
  ), [data, search]);
  const showTeacher = mode !== "principal";
  const showPrincipal = mode !== "teacher";
  const allOptions = useMemo(
    () => new Map<string, CommentOption>(
      [...(data?.teacherOptions ?? []), ...(data?.principalOptions ?? [])]
        .map((option): [string, CommentOption] => [option.id, option])
    ),
    [data],
  );
  const saveChoice = (studentId: string, role: CommentRole, id: string) => {
    if (readOnly || mutation.isPending) return;
    mutation.mutate({ studentId, role, commentId: id === "__none__" ? null : id });
  };
  const renderSelection = (student: StudentComment, role: CommentRole) => {
    const value = role === "teacher" ? student.teacherCommentId : student.principalCommentId;
    const options = role === "teacher" ? data?.teacherOptions ?? [] : data?.principalOptions ?? [];
    const suggestion = role === "principal" && !value
      ? allOptions.get(student.principalSuggestedId || "") : null;
    const chosen = value ? allOptions.get(value) ?? (role === "principal" ? student.savedPrincipalComment : null) : null;
    const disabled = readOnly || mutation.isPending || (role === "principal" && !canEditPrincipal);
    return (
      <div className="min-w-0 space-y-1.5">
        <Select value={value || "__none__"} onValueChange={id => saveChoice(student.studentId, role, id)}
          disabled={disabled}>
          <SelectTrigger className="h-9 w-full text-xs" aria-label={role === "teacher" ? "Teacher comment" : "Principal remark"}>
            <SelectValue placeholder={role === "teacher" ? "Select teacher comment" : "Select principal remark"} />
          </SelectTrigger>
          <SelectContent className="max-h-72 max-w-[min(95vw,610px)]">
            <SelectItem value="__none__">{role === "principal" ? "Automatic — based on average" : "Not selected"}</SelectItem>
            {chosen && !options.some(option => option.id === chosen.id) && <SelectItem value={chosen.id}><span className="text-xs">Previously saved — {chosen.text}</span></SelectItem>}
            {options.map(option => (
              <SelectItem key={option.id} value={option.id}>
                <span className="text-xs">{role === "teacher" ? option.id + " · " : ""}{option.band} — {option.text}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {chosen ? (
          <p className="text-[11px] text-muted-foreground leading-relaxed">{chosen.text}</p>
        ) : suggestion ? (
          <p className="text-[11px] text-muted-foreground">
            Automatic remark: {suggestion.text}
            <span className="block">Used on the report unless a manual remark is selected.</span>
          </p>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            {role === "teacher" ? "Teacher observation not selected yet" : "Automatic remark will appear when scores are available"}
          </p>
        )}
        {submitting === `${student.studentId}-${role}` && (
          <p className="text-[11px] text-muted-foreground">Saving…</p>
        )}
      </div>
    );
  };

  if (!classId || !term || !session) return null;
  const total = data?.students.length ?? 0;
  const teacherSelected = data?.students.filter(s => !!s.teacherCommentId).length ?? 0;
  const principalSelected = data?.students.filter(s => !!s.principalCommentId).length ?? 0;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap justify-between gap-2 items-center">
          <div>
            <CardTitle className="text-base">Report Card Comments</CardTitle>
            <CardDescription className="text-xs">
              Approved class-specific comments for {term}, {session}
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => setExpanded(v => !v)}>
            {expanded ? "Hide comments" : "Manage comments"}
          </Button>
        </div>
        {expanded && data && (
          <div className="flex gap-2 flex-wrap">
            {showTeacher && <Badge variant="outline">{teacherSelected} teacher comments selected</Badge>}
            {showPrincipal && <Badge variant="outline">{principalSelected} manual principal overrides</Badge>}
          </div>
        )}
      </CardHeader>
      {expanded && (
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Teacher comments reflect class learning, effort and conduct. Nursery and KG remarks focus on development.
            Principal remarks are automatic for all classes based on recorded averages. Main Admin can override them.
            Approved report versions never change automatically when comments are edited.
          </p>
          {isLoading ? <p className="text-sm">Loading approved comments…</p>
            : isError ? <p className="text-sm text-red-600">Could not load comments for this class.</p>
            : <>
              <Input className="h-9" placeholder="Search students by name or ID"
                value={search} onChange={e => setSearch(e.target.value)} />
              {total === 0 && <p className="text-sm text-muted-foreground">No students found for this class and period.</p>}
              <div className="max-h-[550px] space-y-3 overflow-y-auto pr-1">
                {filtered.map(student => (
                  <div key={student.studentId} className="rounded-lg border p-3 space-y-3">
                    <div>
                      <p className="text-sm font-medium">{student.name}</p>
                      <p className="text-xs text-muted-foreground">{student.rollNumber}</p>
                    </div>
                    <div className={showTeacher && showPrincipal ? "grid grid-cols-1 lg:grid-cols-2 gap-3" : "grid grid-cols-1 gap-3"}>
                      {showTeacher && <div><p className="text-xs font-semibold mb-1">Class Teacher's Comment</p>{renderSelection(student, "teacher")}</div>}
                      {showPrincipal && <div><p className="text-xs font-semibold mb-1">Principal's Remark</p>{renderSelection(student, "principal")}</div>}
                    </div>
                  </div>
                ))}
              </div>
            </>}
        </CardContent>
      )}
    </Card>
  );
}
