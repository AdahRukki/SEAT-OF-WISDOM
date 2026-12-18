import { mayEditAcademicPeriod, periodReadOnlyMessage, type SchoolPeriod } from "@shared/academic-period-access";
import { StudentReportAccess } from "./student-report-access";
import { REPORT_TEMPLATES, reportTemplateId, isReportTemplateId, type SectionReportTemplates } from "@shared/report-templates";
import { useReportTemplate, SECTION_REPORT_TEMPLATE_QUERY } from "@/lib/use-report-template";
import { RequestError } from "@/components/request-error";
import { formatStudentName, matchesStudentDisplayNameOrId } from "@shared/student-name";
import { compareStudentIdNumbers } from "@shared/student-id-order";
import { validAttendancePeriod } from "@shared/attendance-total";
import { validNextTermDate } from "@shared/next-term-date";
import { Link } from "wouter";
import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { format } from "date-fns";
import {
  FileText,
  AlertTriangle,
  CheckCircle,
  Trash2,
  Eye,
  Download,
  Printer,
  Calendar,
  School,
  ArrowRight,
  RefreshCw,
  BookOpen,
  ChevronDown,
  ChevronRight,
  UserX,
} from "lucide-react";
import { hasPermission } from "@shared/permissions";
import { ReportCommentSelector } from "./report-comment-selector";
import { ReportPreviewFrame } from "./report-preview-frame";
import { ReportPreviewNavigator, ReportPreviewActions } from "./report-preview-controls";
import { AcademicBroadsheet } from "./academic-broadsheet";
import { DraftReportPreview } from "./draft-report-preview";
import { ReportPrintQueue } from "./report-print-queue";
import { updateDraftPrintQueue, type DraftPrintEntry } from "@shared/report-print-queue";
import { openBatchReportPrintWindow, saveOfficialReportsAsA4Pdf, exportReportBatches, type OfficialReportExport } from "@/lib/bulk-report-pdf";
import { requestReportExport } from "@/lib/report-export-request";
import { tryServerReportPdf } from "@/lib/server-report-pdf";
import { orderReportBatch, streamReportBatches } from "@shared/report-export-batches";

interface ReportCardManagementProps {
  classes: any[];
  user: any;
  selectedSchoolId?: string;
  schools?: any[];
}

interface ValidationResult {
  hasAllScores: boolean;
  hasAttendance: boolean;
  missingSubjects: string[];
}

interface SkippedStudent {
  studentId: string;
  studentName: string;
  classId: string;
  className: string;
  missingSubjects: string[];
  hasAttendance: boolean;
}

interface GeneratedReportCard {
  id: string;
  studentId: string;
  displayId?: string;
  classId: string;
  term: string;
  session: string;
  studentName: string;
  className: string;
  totalScore?: string;
  averageScore?: string;
  attendancePercentage?: string;
  generatedAt: string;
  generatedBy: string;
  issuedVersion?: number | null;
}

export function ReportCardManagement({
  classes: parentClasses,
  user,
  selectedSchoolId: initialSchoolId = "",
  schools = [],
}: ReportCardManagementProps) {
  const [activeSchoolId, setActiveSchoolId] = useState(initialSchoolId);
  const {data:classes = parentClasses} = useQuery<any[]>({
    queryKey:["/api/admin/classes",activeSchoolId],
    queryFn:()=>apiRequest("/api/admin/classes?schoolId="+encodeURIComponent(activeSchoolId)),
    enabled:!!activeSchoolId,
  });
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedTerm, setSelectedTerm] = useState("");
  const [selectedSession, setSelectedSession] = useState("");

  // Sync if parent changes the school selection
  useEffect(() => {
    setActiveSchoolId(initialSchoolId);
    setSelectedClass("");
  }, [initialSchoolId]);

  const [batchResumptionDate, setBatchResumptionDate] = useState("");
  const [isBatchGenerating, setIsBatchGenerating] = useState(false);
  const [generatingReports, setGeneratingReports] = useState<Set<string>>(
    new Set(),
  );

  const { toast } = useToast();
  const queryClient = useQueryClient();
  const sectionTemplates = useReportTemplate();
  const [editedTemplates, setEditedTemplates] = useState<SectionReportTemplates | null>(null);
  const templateSettings = editedTemplates ?? sectionTemplates.data;
  const saveTemplateSettings = useMutation({
    mutationFn: (settings: SectionReportTemplates) => apiRequest("/api/report-template/selection", { method: "PUT", body: settings }),
    onSuccess: (settings: SectionReportTemplates) => {
      queryClient.setQueryData(SECTION_REPORT_TEMPLATE_QUERY, settings);
      setEditedTemplates(null);
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/report-card-preview"] });
      toast({ title: "Report templates saved", description: "Primary and Secondary settings now apply to all schools." });
    },
    onError: (error: Error) => toast({ title: "Unable to save report templates", description: error.message, variant: "destructive" }),
  });

  // Fetch generated report cards (filtered by school)
  const { data: generatedReports = [], isLoading: isLoadingReports } = useQuery<
    GeneratedReportCard[]
  >({
    queryKey: ["/api/admin/generated-reports", activeSchoolId],
    queryFn: () => apiRequest(activeSchoolId ? `/api/admin/generated-reports?schoolId=${activeSchoolId}` : "/api/admin/generated-reports"),
  });

  // Use same academic info query as Settings for synchronization (school-aware)
  const { data: academicInfo, isError: calendarError } = useQuery<SchoolPeriod>({
    refetchOnWindowFocus: "always", refetchInterval: user?.role === "sub-admin" ? 60000 : false,
    queryKey: activeSchoolId ? ["/api/current-academic-info", activeSchoolId] : ["/api/current-academic-info"],
    queryFn: () => apiRequest(activeSchoolId ? `/api/current-academic-info?schoolId=${activeSchoolId}` : "/api/current-academic-info"),
  });

  // Task #198: has the one-time bulk promotion already run for the session being
  // VIEWED/GENERATED (not just the school's current session)? After promotion the
  // school advances to a new session, so the status must be tied to the selected
  // session or regeneration of the old session would wrongly use current rosters.
  const promotionStatusSession = selectedSession || academicInfo?.currentSession || "";
  const { data: promotionStatus } = useQuery<{ promoted: boolean; promotedAt: string | null; session: string | null }>({
    queryKey: ["/api/admin/promotion-status", activeSchoolId, promotionStatusSession],
    queryFn: () => apiRequest(`/api/admin/promotion-status?schoolId=${activeSchoolId}${promotionStatusSession ? `&session=${encodeURIComponent(promotionStatusSession)}` : ""}`),
    enabled: !!activeSchoolId,
  });

  const canEditReportPeriod = (term: string, session: string) => mayEditAcademicPeriod(
    user?.role, !calendarError && activeSchoolId && activeSchoolId === user?.schoolId ? academicInfo : undefined,
    term, session,
  );
  const periodReadOnly = !canEditReportPeriod(selectedTerm, selectedSession);
  const historicalRoster = (promotionStatus?.promoted && promotionStatus.session === selectedSession)
    || academicInfo?.currentTerm !== selectedTerm || academicInfo?.currentSession !== selectedSession;
  const { data: students = [], isError: studentsError, refetch: retryStudents } = useQuery<any[]>({
    queryKey: [`/api/admin/students/class/${selectedClass}`,selectedTerm,selectedSession,historicalRoster],
    queryFn: () => apiRequest(historicalRoster
      ? "/api/admin/students/historical-by-class?" + new URLSearchParams({classId:selectedClass,term:selectedTerm,session:selectedSession})
      : `/api/admin/students/class/${selectedClass}`),
    enabled: !!selectedClass && !!academicInfo && !!selectedSession && !!selectedTerm,
  });

  // Fetch academic sessions
  const { data: academicSessions = [] } = useQuery<{ id: string; sessionYear: string; isActive: boolean }[]>({
    queryKey: ['/api/admin/academic-sessions'],
  });

  // Fetch academic terms
  const { data: academicTerms = [] } = useQuery<{ id: string; termName: string; sessionId: string; isActive: boolean }[]>({
    queryKey: ['/api/admin/academic-terms'],
  });

  // Initialize with current term/session on first load only
  useEffect(() => {
    if (academicInfo?.currentTerm && !selectedTerm) {
      setSelectedTerm(academicInfo.currentTerm);
    }
    if (academicInfo?.currentSession && !selectedSession) {
      setSelectedSession(academicInfo.currentSession);
    }
  }, [academicInfo]);

  // School-wide bulk validation mutation
  const schoolValidateMutation = useMutation({
    mutationFn: async (data: { term: string; session: string; schoolId?: string }) => {
      return await apiRequest("/api/admin/validate-report-data-school", {
        method: "POST",
        body: data,
      });
    },
  });

  // Delete report mutation
  const deleteMutation = useMutation({
    mutationFn: async (reportId: string) => {
      return await apiRequest(`/api/admin/generated-reports/${reportId}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["/api/admin/generated-reports", activeSchoolId],
      });
      toast({
        title: "Success",
        description: "Report card deleted successfully",
      });
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: "Failed to delete report card",
        variant: "destructive",
      });
    },
  });

  // A revision is a new immutable official copy, not an edit of the old report.
  const reviseReportMutation = useMutation({
    mutationFn: (input: { reportId: string; reason: string }) =>
      apiRequest(`/api/admin/report-versions/${input.reportId}/revise`, {
        method: "POST", body: { reason: input.reason },
      }),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/generated-reports", activeSchoolId] });
      setRevisionReport(null);
      setRevisionReason("");
      toast({ title: "Revised report approved", description: `Issued version ${result.version}. Earlier versions are preserved.` });
    },
    onError: (error: Error) => toast({
      title: "Revision failed", description: error.message || "Could not issue revised report",
      variant: "destructive",
    }),
  });

  const archiveLegacyMutation = useMutation({
    mutationFn: (input: { reportId: string; reason: string }) =>
      apiRequest(`/api/admin/report-versions/${input.reportId}/archive-legacy`, {
        method: "POST", body: { reason: input.reason },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/generated-reports", activeSchoolId] });
      setLegacyArchiveReport(null);
      setLegacyArchiveReason("");
      toast({ title: "Existing report archived", description: "This baseline preserves current results, not necessarily the originally published scores." });
    },
    onError: (error: Error) => toast({
      title: "Archive failed", description: error.message, variant: "destructive",
    }),
  });

  // Bulk clear reports mutation
  const clearReportsMutation = useMutation({
    mutationFn: async (opts: { schoolId: string; classId?: string; term?: string; session?: string }) => {
      return await apiRequest("/api/admin/generated-reports/clear", {
        method: "POST",
        body: opts,
      });
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/generated-reports", activeSchoolId] });
      setIsClearDialogOpen(false);
      toast({
        title: "Reports Cleared",
        description: result.message || "Report cards removed successfully",
      });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to clear report cards", variant: "destructive" });
    },
  });

  // Create report card record mutation
  const createReportMutation = useMutation({
    mutationFn: async (data: any) => {
      return await apiRequest("/api/admin/generated-reports", {
        method: "POST",
        body: data,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["/api/admin/generated-reports", activeSchoolId],
      });
      toast({
        title: "Success",
        description: "Report card record created successfully",
      });
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: "Failed to create report card record",
        variant: "destructive",
      });
    },
  });

  const [showResumptionDateDialog, setShowResumptionDateDialog] =
    useState(false);
  const nextTermDate = useQuery<{date:string|null}>({
    queryKey:["/api/admin/next-term-date",selectedTerm,selectedSession],
    queryFn:()=>apiRequest("/api/admin/next-term-date?"+new URLSearchParams({term:selectedTerm,session:selectedSession})),
    enabled: validAttendancePeriod(selectedTerm,selectedSession),
    staleTime:0,
  });
  const generationLock = useRef(false);
  const [isGeneratingReports, setIsGeneratingReports] = useState(false);

  // Task #198: explicit promotion step state — set after third-term generation
  const [showPromotionPrompt, setShowPromotionPrompt] = useState(false);
  const [promotionPeriod, setPromotionPeriod] = useState<{schoolId: string; term: string; session: string} | null>(null);
  const [pendingSkippedIds, setPendingSkippedIds] = useState<Set<string>>(new Set());
  const [isPromoting, setIsPromoting] = useState(false);

  // Skipped students state (populated after bulk generation)
  const [skippedStudents, setSkippedStudents] = useState<SkippedStudent[]>([]);
  const [generationSummary, setGenerationSummary] = useState<{ generated: number; skipped: number } | null>(null);
  const [skippedPanelOpen, setSkippedPanelOpen] = useState(true);
  const [individualValidating, setIndividualValidating] = useState<Set<string>>(new Set());
  const [individualValidationResults, setIndividualValidationResults] = useState<Record<string, ValidationResult>>({});
  const [individuallyGenerated, setIndividuallyGenerated] = useState<Set<string>>(new Set());

  // Filter state for generated reports list
  const [filterSearch, setFilterSearch] = useState("");
  // Scope queues to the selected school and reporting period, never the class filter.
  const printScope = JSON.stringify([user?.id,activeSchoolId,selectedTerm,selectedSession]);
  const [officialQueue,setOfficialQueue] = useState<{scope:string;ids:Set<string>}>({scope:"",ids:new Set()});
  const selectedPrintIds = officialQueue.scope === printScope ? officialQueue.ids : new Set<string>();
  const setSelectedPrintIds = (next: Set<string> | ((previous:Set<string>)=>Set<string>)) => setOfficialQueue(previous=>({
    scope:printScope, ids:typeof next === "function" ? next(previous.scope===printScope?previous.ids:new Set()) : next,
  }));
  const [draftQueue,setDraftQueue] = useState<{scope:string;entries:DraftPrintEntry[]}>({scope:"",entries:[]});
  const draftSelectedRows = draftQueue.scope === printScope ? draftQueue.entries : [];
  const updateDraftQueue = (entries:DraftPrintEntry[],checked:boolean) => setDraftQueue(previous=>({
    scope:printScope, entries:updateDraftPrintQueue(previous.scope===printScope?previous.entries:[],entries,checked),
  }));
  const clearDraftQueue = () => setDraftQueue({scope:printScope,entries:[]});
  const [isDraftPrinting,setIsDraftPrinting] = useState(false);
  const batchPrintLock = useRef(false);
  // Do not restore previous selections if the user returns to a former period.
  useEffect(() => {
    setOfficialQueue({scope:printScope,ids:new Set()});
    setDraftQueue({scope:printScope,entries:[]});
  },[printScope]);
  const [isDownloadingA4, setIsDownloadingA4] = useState(false);
  const [a4DownloadProgress, setA4DownloadProgress] = useState("");

  // Clear reports dialog state
  const [isClearDialogOpen, setIsClearDialogOpen] = useState(false);
  const [clearScope, setClearScope] = useState<"class" | "all">("class");
  const [clearClassId, setClearClassId] = useState("");
  const [clearTerm, setClearTerm] = useState("__all__");
  const [clearSession, setClearSession] = useState("__all__");

  // Tab state — resets on navigation away (component unmount/remount)
  const [activeTab, setActiveTab] = useState("validate");
  const [draftStudentId, setDraftStudentId] = useState("");
  const [revisionReport, setRevisionReport] = useState<GeneratedReportCard | null>(null);
  const [revisionReason, setRevisionReason] = useState("");
  const [legacyArchiveReport, setLegacyArchiveReport] = useState<GeneratedReportCard | null>(null);
  const [legacyArchiveReason, setLegacyArchiveReason] = useState("");
  const [historyReport, setHistoryReport] = useState<GeneratedReportCard | null>(null);
  const [previewReport, setPreviewReport] = useState<OfficialReportExport | null>(null);
  const [previewDownloading, setPreviewDownloading] = useState(false);
  const [previewFocused, setPreviewFocused] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewHistoricalVersion, setPreviewHistoricalVersion] = useState(false);
  const previewRequestInFlight = useRef(false);
  const { data: versionHistory, isLoading: loadingVersionHistory } = useQuery<{
    history: Array<{ id: string; version: number; reason: string; issuedAt: string; issuedBy: string; isCurrent: boolean }>;
    legacy: boolean;
  }>({
    queryKey: ['/api/admin/report-versions', historyReport?.id],
    queryFn: () => apiRequest(`/api/admin/report-versions/${historyReport?.id}`),
    enabled: !!historyReport,
  });

  // Per-student validation list status filter
  const [studentStatusFilter, setStudentStatusFilter] = useState<"all" | "ready" | "incomplete">("all");

  // Read-only validation runs automatically in the validation tab. Query keys
  // isolate results by school, class and period so a late response cannot replace
  // another school's results. Poll only while the validation tab is visible.
  type SchoolValidation = {
    classes: Record<string, {className:string; totalStudents:number; validatedStudents:number; issues:string[]}>;
    studentResults: Record<string, ValidationResult>;
    summary: {totalStudents:number; readyStudents:number};
  };
  const schoolValidationKey = ["/api/admin/validate-report-data-school", user?.id, activeSchoolId, selectedTerm, selectedSession];
  const canAutoValidate = activeTab === "validate" && validAttendancePeriod(selectedTerm,selectedSession) &&
    (user?.role === "admin" || user?.role === "sub-admin") && !isGeneratingReports && !isPromoting;
  const schoolValidation = useQuery<SchoolValidation>({
    queryKey:schoolValidationKey,
    queryFn:()=>apiRequest("/api/admin/validate-report-data-school",{method:"POST",body:{schoolId:activeSchoolId || undefined,term:selectedTerm,session:selectedSession}}),
    enabled:canAutoValidate, staleTime:0, refetchInterval:60000, refetchOnWindowFocus:"always",
  });
  // The selected class gets its own result, including for historical rosters.
  const classValidation = useQuery<{results:Record<string,ValidationResult>}>({
    queryKey:["/api/admin/validate-report-data-bulk",user?.id,activeSchoolId,selectedClass,selectedTerm,selectedSession],
    queryFn:()=>apiRequest("/api/admin/validate-report-data-bulk",{method:"POST",body:{classId:selectedClass,term:selectedTerm,session:selectedSession}}),
    enabled:canAutoValidate && !!selectedClass, staleTime:0, refetchInterval:60000, refetchOnWindowFocus:"always",
  });
  const schoolValidationResults = schoolValidation.data?.classes ?? {};
  const validationResults = selectedClass ? classValidation.data?.results ?? {} : schoolValidation.data?.studentResults ?? {};
  const isAllStudentsValidated = !!schoolValidation.data && schoolValidation.data.summary.totalStudents > 0 &&
    schoolValidation.data.summary.readyStudents === schoolValidation.data.summary.totalStudents;
  const isValidating = schoolValidation.isFetching || (!!selectedClass && classValidation.isFetching);
  const validationError = schoolValidation.isError || (!!selectedClass && classValidation.isError);
  const refreshValidation = () => {
    void queryClient.invalidateQueries({queryKey:["/api/admin/validate-report-data-school"]});
    void queryClient.invalidateQueries({queryKey:["/api/admin/validate-report-data-bulk"]});
  };

  const [reportTarget, setReportTarget] = useState<{id:string; name:string; classId:string} | null>(null);
  const [generationIssues, setGenerationIssues] = useState<string[]>([]);
  useEffect(() => {
    setGenerationIssues([]);
    setSkippedStudents([]);
    setGenerationSummary(null);
    setShowResumptionDateDialog(false);
    setReportTarget(null);
  }, [activeSchoolId,selectedClass,selectedTerm,selectedSession]);
  const handleGenerateAllReports = async () => {
    if (user?.role !== "admin" || generationLock.current) return;
    generationLock.current = true;
    setIsGeneratingReports(true);
    setShowResumptionDateDialog(false);
    setSkippedStudents([]);
    setGenerationIssues([]);
    setShowPromotionPrompt(false);
    setGenerationSummary(null);
    setIndividuallyGenerated(new Set());

    try {
      // Use selected term/session from dropdown (prioritize user selection)
      const currentTerm = selectedTerm || academicInfo?.currentTerm;
      const currentSession = selectedSession || academicInfo?.currentSession;
      const isThirdTerm = currentTerm === "Third Term";
      if (!activeSchoolId || !currentTerm || !currentSession) throw new Error("Select a school and academic period.");
      const period = { schoolId: activeSchoolId, term: currentTerm, session: currentSession };
      const dateResult = await nextTermDate.refetch();
      const resumptionDateStr = dateResult.data?.date;
      if (dateResult.isError || !validNextTermDate(resumptionDateStr)) throw new Error("Set the Next Term Begins date in General School before generating reports.");

      const currentClasses: any[] = await apiRequest("/api/admin/classes?schoolId="+encodeURIComponent(activeSchoolId));
      const targets = currentClasses.filter(c => (c.schoolId === activeSchoolId || c.school?.id === activeSchoolId)
        && (!selectedClass || c.id === selectedClass));
      if (!targets.length || (reportTarget && reportTarget.classId !== selectedClass))
        throw new Error("Check the selected school and class.");
      const issues: string[] = [];
      const participating = new Set<string>();
      const newSkippedStudents: SkippedStudent[] = [];
      let generatedCount = 0;
      const reason = (e:unknown) => e instanceof Error ? e.message : "Request failed";
      for (const cls of targets) {
        const classId = cls.id;
        const body = {classId, term:currentTerm, session:currentSession};
        try {
          // Validate each class independently. Never reuse another class's result for a transferred student.
          const {results}: {results:Record<string,ValidationResult>} =
            await apiRequest("/api/admin/validate-report-data-bulk",{method:"POST",body});
          const historical = (promotionStatus?.promoted && promotionStatus.session === currentSession)
            || academicInfo?.currentTerm !== currentTerm || academicInfo?.currentSession !== currentSession;
          const roster: any[] = historical
            ? await apiRequest("/api/admin/students/historical-by-class?" + new URLSearchParams(body))
            : await apiRequest(`/api/admin/students/class/${classId}`);
          const members = roster.filter(student => !reportTarget || student.id === reportTarget.id);
          if (reportTarget && !members.length) throw new Error("Student missing from this period’s roster.");
          if (!reportTarget && Object.keys(results).some(id => !members.some(s=>s.id===id)))
            issues.push(cls.name + " — Some validated students are absent from the roster.");
          const ready = [];
          for (const student of members) {
            const validation = results[student.id];
            const studentName = formatStudentName(student.user);
            if (!validation) {
              issues.push(cls.name + " · " + studentName + " — No validation record for this period.");
            } else if (!validation.hasAllScores) {
              newSkippedStudents.push({studentId:student.id,studentName,classId,className:cls.name,
                missingSubjects:validation.missingSubjects || [],hasAttendance:validation.hasAttendance});
            } else ready.push({studentId:student.id,studentName});
          }
          if (!ready.length) continue;
          await apiRequest("/api/admin/publish-scores",{method:"POST",body:{...body,nextTermResumes:resumptionDateStr}});
          participating.add(classId);
          for (const student of ready) {
            try {
              await apiRequest("/api/admin/generated-reports",{method:"POST",body:{...body,...student,
                className:cls.name,resumptionDate:resumptionDateStr}});
              generatedCount++;
            } catch (error) {
              issues.push(cls.name + " · " + student.studentName + " — " + reason(error));
            }
          }
        } catch (error) {
          issues.push(cls.name + " — " + reason(error));
        }
      }
      setGenerationIssues(issues);
      void queryClient.invalidateQueries({queryKey:["/api/admin/generated-reports",activeSchoolId]});
      refreshValidation();

      setSkippedStudents(newSkippedStudents);
      setGenerationSummary({ generated: generatedCount, skipped: newSkippedStudents.length });
      setSkippedPanelOpen(true);

      toast({
        title: issues.length ? "Generation incomplete" : "Generation complete",
        description: `${generatedCount} generated · ${newSkippedStudents.length} skipped · ${issues.length} errors`,
      });

      // Only a successful current-period generation may advance the calendar.
      if (!selectedClass && !reportTarget && !issues.length && generatedCount > 0 && academicInfo?.currentTerm === currentTerm &&
          academicInfo?.currentSession === currentSession) {
        if (isThirdTerm) {
          setPendingSkippedIds(new Set(newSkippedStudents.filter(s => participating.has(s.classId)).map(s => s.studentId)));

          setPromotionPeriod(period);
          setShowPromotionPrompt(true);
        } else {
          await advanceAcademicTerm.mutateAsync(period);
        }
      }
    } catch (error) {
      console.error("Report generation process failed:", error);
      toast({
        title: "Process Failed",
        description:
          error instanceof Error ? error.message : "Failed to complete report generation.",
        variant: "destructive",
      });
    } finally {
      generationLock.current = false;
      setIsGeneratingReports(false);
    }
  };

  // Task #198: explicit "Promote & Advance" handler — the ONLY place promotion runs.
  const handlePromoteAndAdvance = async () => {
    if (!promotionPeriod || promotionPeriod.schoolId !== activeSchoolId || promotionPeriod.term !== 'Third Term' || promotionPeriod.session !== selectedSession || selectedTerm !== 'Third Term') return;
    const period = promotionPeriod;
    setIsPromoting(true);
    try {
      await promoteStudentsToNextClass(pendingSkippedIds, period.session);
      toast({
        title: "Students Promoted",
        description: pendingSkippedIds.size > 0
          ? `Validated students promoted. ${pendingSkippedIds.size} skipped student${pendingSkippedIds.size !== 1 ? "s were" : " was"} not promoted.`
          : "All students have been promoted to their next classes.",
      });
      await advanceAcademicTerm.mutateAsync(period);
      setShowPromotionPrompt(false);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/promotion-status", activeSchoolId] });
    } catch (error: any) {
      if (error?.alreadyPromoted) {
        // Promotion already ran (possibly a prior attempt where advance-term failed).
        // If the school is still stuck on Third Term, finish the advance now.
        if (academicInfo?.currentTerm === "Third Term" && academicInfo?.currentSession === period.session) {
          try {
            await advanceAcademicTerm.mutateAsync(period);
            toast({
              title: "Term Advanced",
              description: "Students were already promoted; the term has now been advanced.",
            });
          } catch {
            toast({
              title: "Term Advance Failed",
              description: "Students were already promoted, but advancing the term failed. Retry to advance the term.",
              variant: "destructive",
            });
            return; // keep prompt open so the user can retry the advance
          }
        } else {
          toast({
            title: "Already Promoted",
            description: "Students were already promoted for this session. No changes were made.",
          });
        }
        setShowPromotionPrompt(false);
        queryClient.invalidateQueries({ queryKey: ["/api/admin/promotion-status", activeSchoolId] });
      } else {
        console.error("Promote & advance failed:", error);
        toast({
          title: "Promotion Failed",
          description: error?.message || "Student promotion or term advancement failed. You can retry safely.",
          variant: "destructive",
        });
      }
    } finally {
      setIsPromoting(false);
    }
  };

  // Student promotion logic for third term — skippedIds are excluded from promotion
  const promoteStudentsToNextClass = async (skippedIds: Set<string>, expectedSession: string) => {
    console.log("Starting student promotion process...");

    try {
      const status = await apiRequest("/api/admin/promotion-status?" + new URLSearchParams({ schoolId: activeSchoolId, session: expectedSession }));
      if (status.promoted) throw Object.assign(new Error("Students were already promoted for this session"), { alreadyPromoted: true });
      const fresh = await schoolValidateMutation.mutateAsync({ schoolId: activeSchoolId, term: "Third Term", session: expectedSession });
      const reports: GeneratedReportCard[] = await apiRequest("/api/admin/generated-reports?schoolId=" + encodeURIComponent(activeSchoolId));
      const issued = reports.filter(report => report.term === "Third Term" && report.session === expectedSession);
      if (!issued.length) throw new Error("Generate this session's Third Term reports before promoting.");
      const issuedStudents = new Set(issued.map(report => report.classId + ":" + report.studentId));
      const validatedClasses = fresh.classes as typeof schoolValidationResults;
      const validatedStudents = fresh.studentResults as Record<string, ValidationResult>;
      // Snapshot original classes before any writes; reloads use fresh validation.
      const snapshot: Record<string, string[]> = {};
      for (const classId in validatedClasses) {
        if (validatedClasses[classId].validatedStudents > 0) {
          const classStudents = await apiRequest(`/api/admin/students/class/${classId}`);
          snapshot[classId] = classStudents
            .filter((s: any) => !skippedIds.has(s.id) && validatedStudents[s.id]?.hasAllScores && issuedStudents.has(classId + ':' + s.id))
            .map((s: any) => s.id);
        }
      }

      // Phase 2: classes that ARE in schoolValidationResults but have validatedStudents === 0
      // (finance-only / no subjects / SS3 with no scores). These are already in
      // schoolValidationResults so Phase 1 skipped them — fetch & include their students now.
      for (const classId in validatedClasses) {
        if (validatedClasses[classId].validatedStudents === 0 && !(classId in snapshot)) {
          const classStudents = await apiRequest(`/api/admin/students/class/${classId}`);
          const ids = classStudents
            .filter((s: any) => !skippedIds.has(s.id))
            .map((s: any) => s.id);
          if (ids.length > 0) {
            snapshot[classId] = ids;
          }
        }
      }

      // PROMOTE: one atomic, server-guarded bulk request (Task #198).
      // The server rejects a second bulk promotion for the same school+session.
      const promotions: { currentClassId: string; nextClassId: string; studentIds: string[] }[] = [];
      for (const classId in snapshot) {
        const studentIds = snapshot[classId];
        if (studentIds.length === 0) continue;
        const { nextClassId, isGraduation } = getNextClass(classId);
        if (isGraduation) {
          promotions.push({ currentClassId: classId, nextClassId: "graduated", studentIds });
        } else if (nextClassId) {
          promotions.push({ currentClassId: classId, nextClassId, studentIds });
        }
      }

      if (promotions.length === 0) throw new Error("No eligible students found. Verify report generation and promotion eligibility.");

      const result = await apiRequest("/api/admin/promote-students/bulk", {
        method: "POST",
        body: { schoolId: activeSchoolId, promotions, expectedSession },
      });
      console.log(`Promotion complete: ${result.totalPromoted} promoted, ${result.totalGraduated} graduated`);
    } catch (error: any) {
      console.error("Error promoting students:", error);
      if (error?.alreadyPromoted || /already promoted/i.test(error?.message || "")) {
        throw Object.assign(new Error("Students were already promoted for this session"), { alreadyPromoted: true });
      }
      throw new Error(error?.message || "Failed to promote students to next classes");
    }
  };

  // Helper function to determine next class using admin-configured sortOrder
  const getNextClass = (currentClassId: string): { nextClassId: string | null; nextClassName: string | null; isGraduation: boolean } => {
    const current = classes.find((c: any) => c.id === currentClassId);
    if (!current) return { nextClassId: null, nextClassName: null, isGraduation: false };

    const sameSchoolClasses = [...classes]
      .filter((c: any) => c.schoolId === current.schoolId)
      .sort((a: any, b: any) => {
        const diff = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
        return diff !== 0 ? diff : (a.name || "").localeCompare(b.name || "");
      });

    const index = sameSchoolClasses.findIndex((c: any) => c.id === currentClassId);
    if (index === -1) return { nextClassId: null, nextClassName: null, isGraduation: false };

    const isGraduation = index === sameSchoolClasses.length - 1;
    if (isGraduation) return { nextClassId: null, nextClassName: "Graduated", isGraduation: true };

    const next = sameSchoolClasses[index + 1];
    return { nextClassId: next.id, nextClassName: next.name, isGraduation: false };
  };

  // Helper function to get promotion message for report cards
  const getPromotionMessage = (studentClassId: string): string => {
    const { nextClassName, isGraduation } = getNextClass(studentClassId);
    if (isGraduation) return "Congratulations! You have successfully graduated.";
    if (nextClassName) return `Promoted to ${nextClassName}`;
    return "Continue to next session";
  };

  // Term progression system
  const advanceAcademicTerm = useMutation({
    mutationFn: async (period: { schoolId: string; term: string; session: string }) => {
      return await apiRequest("/api/admin/advance-term", {
        method: "POST",
        body: { schoolId: period.schoolId, expectedTerm: period.term, expectedSession: period.session },
      });
    },
    onSuccess: (response) => {
      toast({
        title: response.unchanged ? "Academic period unchanged" : "Term Advanced Successfully",
        description: response.unchanged ? `School is already at ${response.newTerm} ${response.newSession}. No additional advancement occurred.` : `School has been advanced to ${response.newTerm} ${response.newSession}`,
      });
      // Refresh current academic info for this school
      queryClient.invalidateQueries({
        queryKey: ["/api/current-academic-info", activeSchoolId],
      });
      // Recheck the selected period after the academic calendar advances.
      refreshValidation();
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: "Failed to advance academic term",
        variant: "destructive",
      });
    },
  });

  // Handle individual validate & generate for a skipped student
  const handleIndividualValidateAndGenerate = async (skipped: SkippedStudent) => {
    setIndividualValidating((prev) => new Set(prev).add(skipped.studentId));
    try {
      const result = await apiRequest("/api/admin/validate-report-data-bulk", {
        method: "POST",
        body: {
          classId: skipped.classId,
          term: selectedTerm || academicInfo?.currentTerm,
          session: selectedSession || academicInfo?.currentSession,
        },
      });
      const studentResult: ValidationResult = result.results?.[skipped.studentId] || {
        hasAllScores: false,
        hasAttendance: false,
        missingSubjects: skipped.missingSubjects,
      };
      setIndividualValidationResults((prev) => ({
        ...prev,
        [skipped.studentId]: studentResult,
      }));
    } catch {
      toast({
        title: "Validation Error",
        description: `Failed to validate ${skipped.studentName}. Please try again.`,
        variant: "destructive",
      });
    } finally {
      setIndividualValidating((prev) => {
        const next = new Set(prev);
        next.delete(skipped.studentId);
        return next;
      });
    }
  };

  const handleForceGenerateSkipped = async (skipped: SkippedStudent) => {
    try {
      const currentTerm = selectedTerm || academicInfo?.currentTerm;
      const currentSession = selectedSession || academicInfo?.currentSession;
      const resumptionDateStr = nextTermDate.data?.date || undefined;

      await createReportMutation.mutateAsync({
        studentId: skipped.studentId,
        classId: skipped.classId,
        term: currentTerm,
        session: currentSession,
        studentName: skipped.studentName,
        className: skipped.className,
        totalScore: "0",
        averageScore: "0",
        attendancePercentage: "0",
        ...(resumptionDateStr ? { resumptionDate: resumptionDateStr } : {}),
      });

      // Remove from skipped list
      setSkippedStudents((prev) => prev.filter((s) => s.studentId !== skipped.studentId));
      setIndividuallyGenerated((prev) => new Set(prev).add(skipped.studentId));
      setIndividualValidationResults((prev) => {
        const next = { ...prev };
        delete next[skipped.studentId];
        return next;
      });
      setGenerationSummary((prev) => prev ? { ...prev, skipped: prev.skipped - 1, generated: prev.generated + 1 } : prev);

      toast({
        title: "Report Generated",
        description: `Report card generated for ${skipped.studentName}.`,
      });
    } catch {
      toast({
        title: "Generation Failed",
        description: `Could not generate report for ${skipped.studentName}. Please try again.`,
        variant: "destructive",
      });
    }
  };

  const getValidationStatus = (studentId: string) => {
    const validation = validationResults[studentId];
    if (!validation) return null;

    if (validation.hasAllScores) {
      return { status: "complete", color: "bg-green-500", text: "Complete" };
    } else if (validation.missingSubjects && validation.missingSubjects.length > 0) {
      return { status: "partial", color: "bg-yellow-500", text: "Partial" };
    } else {
      return { status: "incomplete", color: "bg-red-500", text: "Incomplete" };
    }
  };

  const canGenerateReport = (studentId: string) => {
    if (periodReadOnly) return false;
    const validation = validationResults[studentId];
    return validation && validation.hasAllScores;
  };

  const handleViewReportCard = async (report: GeneratedReportCard) => {
    if (previewRequestInFlight.current || previewDownloading) return;
    previewRequestInFlight.current = true;
    setPreviewLoading(true);
    try {
      setPreviewHistoricalVersion(false);
      // Issued snapshots and legacy records use the same server payload builder
      // and selected renderer as the student dashboard.
      // A failed version lookup must NOT silently fall back to live scores.
      // Batch-print preview objects use student.id as a temporary report ID.
      const previewOnly = report.id === report.studentId;
      const issued = !previewOnly && report.id
        ? await apiRequest(`/api/admin/report-versions/${report.id}`)
        : null;
      if (issued?.current?.snapshot?.params) {
        setPreviewReport({
          reportId: report.id, studentName: report.studentName, className: report.className,
          term: report.term, session: report.session, version: issued.current.version,
          params: { ...issued.current.snapshot.params, templateId: reportTemplateId(issued.current.snapshot.params.templateId) },
        });
        return;
      }

      const params = issued?.legacyPayload?.params || (previewOnly
        ? (await apiRequest('/api/admin/report-card-preview?' + new URLSearchParams({ classId: report.classId, studentId: report.studentId, term: report.term, session: report.session })))?.params
        : null);
      if (!params) throw new Error("No verified report payload is available");
      setPreviewReport({ reportId: report.id, studentName: report.studentName, className: report.className, term: report.term, session: report.session, version: 0, params: { ...params, templateId: reportTemplateId(params.templateId) } });
    } catch (error) {
      console.error("Error loading report card data:", error);
      toast({
        title: "Error",
        description: "Failed to load report card data. Please try again.",
        variant: "destructive",
      });
    } finally {
      previewRequestInFlight.current = false;
      setPreviewLoading(false);
    }
  };

  const handleGenerateReportCard = (student: any) => {
    if (!selectedClass || !canGenerateReport(student.id)) return;
    if (user?.role === "sub-admin") {
      createReportMutation.mutate({studentId:student.id, classId:selectedClass, term:selectedTerm, session:selectedSession});
      return;
    }
    setReportTarget({id:student.id, name:formatStudentName(student.user), classId:selectedClass});
    setShowResumptionDateDialog(true);
  };

  // Batch generation function
  const handleBatchGenerateReports = async (readyStudents: any[]) => {
    if (!batchResumptionDate) {
      toast({
        title: "Missing Information",
        description: "Please select a next term resumption date",
        variant: "destructive",
      });
      return;
    }

    setIsBatchGenerating(true);
    let successCount = 0;
    let failureCount = 0;

    try {
      for (const student of readyStudents) {
        try {
          // Create report card record for each student
          await createReportMutation.mutateAsync({
            studentId: student.id,
            classId: selectedClass,
            term: selectedTerm,
            session: selectedSession,
            studentName: formatStudentName(student.user),
            className: classes.find((c) => c.id === selectedClass)?.name || "",
            totalScore: "0", // This would be calculated from actual scores
            averageScore: "0", // This would be calculated from actual scores
            attendancePercentage: "0", // This would be calculated from attendance data
          });

          // Use the generated reports list for previews and A4 exports.
          successCount++;
        } catch (error) {
          console.error(
            `Failed to generate report for ${formatStudentName(student.user)}:`,
            error,
          );
          failureCount++;
        }
      }

      toast({
        title: "Batch Generation Complete",
        description: `Successfully generated ${successCount} reports${failureCount > 0 ? `, ${failureCount} failed` : ""}`,
        variant: successCount > 0 ? "default" : "destructive",
      });
    } catch (error) {
      console.error("Batch generation error:", error);
      toast({
        title: "Batch Generation Failed",
        description: "An error occurred during batch generation",
        variant: "destructive",
      });
    } finally {
      setIsBatchGenerating(false);
    }
  };

  // Build unique classes from generated reports for the filter
  const reportClasses = Array.from(
    new Set(generatedReports.map((r) => r.classId))
  ).map((cid) => {
    const found = generatedReports.find((r) => r.classId === cid);
    return { classId: cid, className: found?.className || cid };
  });

  // Apply filters ("__all__" is the sentinel for "no filter")
  const periodReports = generatedReports.filter(report => !!selectedTerm && !!selectedSession && report.term === selectedTerm && report.session === selectedSession)
    .sort((a,b) => compareStudentIdNumbers(a.displayId,b.displayId) || a.studentName.localeCompare(b.studentName) || a.id.localeCompare(b.id));
  const contextReports = periodReports.filter(report => !selectedClass || report.classId === selectedClass);
  const filteredReports = contextReports.filter(report => matchesStudentDisplayNameOrId(report.studentName, report.displayId, filterSearch));
  const printableReports = filteredReports.filter(report => !!report.issuedVersion);
  const selectedPrintReports = periodReports.filter(report => !!report.issuedVersion && selectedPrintIds.has(report.id));
  const missingQueuedReports = selectedPrintIds.size - selectedPrintReports.length;
  const togglePrintReport = (id: string, checked: boolean) => setSelectedPrintIds(previous => { const next = new Set(previous); if (checked) next.add(id); else next.delete(id); return next; });

  const previewNavigationRows = previewHistoricalVersion ? [] : filteredReports.map(report => ({id: report.id, label: [report.displayId, report.studentName, report.className].filter(Boolean).join(" · ")}));
  const closeReportPreview = () => {
    if (previewLoading || previewDownloading) return;
    setPreviewReport(null);
    setPreviewFocused(false);
    setPreviewHistoricalVersion(false);
  };
  const navigateReportPreview = (id: string) => {
    const report = filteredReports.find(item => item.id === id);
    if (report) void handleViewReportCard(report);
  };
  const downloadPreviewReport = async () => {
    if (!previewReport || previewLoading || previewDownloading) return;
    setPreviewDownloading(true);
    try {
      const result = await saveOfficialReportsAsA4Pdf([previewReport], "Report_" + previewReport.studentName + "_" + previewReport.term + "_" + previewReport.session, undefined, reportTemplateId(previewReport.params.templateId));
      if (result.smallPrint.length) toast({ title: "Review print readability", description: "This report fits one A4 page, but some text may be below 8 pt." });
    } catch (error: any) {
      toast({ title: "PDF download failed", description: error?.message || "Try again", variant: "destructive" });
    } finally { setPreviewDownloading(false); }
  };

  // Download the approved reports visible under the current school/class/term
  // filters. No regeneration: only official archived versions are exported.
  const handleDownloadAllA4Reports = async (requestedReports: GeneratedReportCard[] = filteredReports, print = false) => {
    if (batchPrintLock.current || !requestedReports.length) return;
    const legacy = requestedReports.filter(report => !report.issuedVersion);
    if (legacy.length) {
      toast({
        title: "Review older reports first",
        description: `${legacy.length} report(s) have no official saved version. Archive the legacy reports before downloading them together.`,
        variant: "destructive",
      });
      return;
    }

    batchPrintLock.current = true;
    setIsDownloadingA4(true);
    setA4DownloadProgress("Loading reports…");
    let printWindow: Window | undefined;
    try {
      if (print) printWindow = openBatchReportPrintWindow();
      const ordered = [...requestedReports].sort((a,b) => compareStudentIdNumbers(a.displayId,b.displayId) || a.studentName.localeCompare(b.studentName) || a.id.localeCompare(b.id));
      const batches = streamReportBatches(ordered, async batch => {
        const response = await requestReportExport<{ reports: OfficialReportExport[] }>(
          "/api/admin/generated-reports/export-snapshots", { reportIds: batch.map(report => report.id) }
        );
        return orderReportBatch(batch.map(report => report.id), response.reports ?? [], report => report.reportId);
      });
      const classNames = new Set(ordered.map(report => report.className));
      const periods = new Set(ordered.map(report => `${report.term}_${report.session}`));
      const classLabel = classNames.size === 1 ? ordered[0].className : "All_Classes";
      const periodLabel = periods.size === 1
        ? `${ordered[0].term}_${ordered[0].session}` : "Selected_Terms";
      const filename = `Seat_of_Wisdom_Reports_${classLabel}_${periodLabel}_A4`;
      const fast = await tryServerReportPdf({kind:"official",reportIds:ordered.map(report=>report.id)},
        {filename,count:ordered.length,printWindow,onProgress:setA4DownloadProgress});
      const smallPrintCount = fast ? fast.smallPrintCount : (await exportReportBatches(batches, ordered.length, filename, {
        onProgress: setA4DownloadProgress, useReportTemplates: true, printWindow,
      })).smallPrint.length;
      toast({
        title: print ? "A4 reports ready to print" : "A4 reports downloaded",
        description: `${ordered.length} official reports ${print ? (fast ? "ready in the combined PDF viewer" : "prepared for browser printing") : "saved in one PDF"}, with a separate A4 page for each student.${smallPrintCount ? ` Review ${smallPrintCount} scaled report(s) for small text before printing.` : ""}`,
      });
    } catch (error: any) {
      if (printWindow && !printWindow.closed) printWindow.close();
      toast({
        title: print ? "Could not print reports" : "Could not download all reports",
        description: error?.message || "Please try again or filter to one class.",
        variant: "destructive",
      });
    } finally {
      batchPrintLock.current = false;
      setIsDownloadingA4(false);
      setA4DownloadProgress("");
    }
  };

  // Counts for headers
  const readyCount = students.filter((s: any) => {
    const v = validationResults[s.id];
    return v && v.hasAllScores;
  }).length;
  const incompleteCount = students.filter((student:any) => validationResults[student.id] && !validationResults[student.id].hasAllScores).length;

  // Filtered students list based on status filter
  const filteredStudents = students.filter((s: any) => {
    if (studentStatusFilter === "all") return true;
    const v = validationResults[s.id];
    const isReady = v && v.hasAllScores;
    if (studentStatusFilter === "ready") return isReady;
    if (studentStatusFilter === "incomplete") return !isReady;
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="rounded-lg border p-4 space-y-3">
        <div><p className="text-sm font-semibold">Universal report card templates</p><p className="text-xs text-muted-foreground">One Primary template and one Secondary template across all four schools.</p></div>
        {sectionTemplates.isError ? <RequestError message="Unable to load template settings." retry={() => void sectionTemplates.refetch()} /> :
          !templateSettings ? <p className="text-sm text-muted-foreground">Loading template settings…</p> : <>
            {(["primary", "secondary"] as const).map(section => <div key={section} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <div><label htmlFor={"report-template-" + section} className="text-sm font-semibold capitalize">{section}</label>
                <p className="text-xs text-muted-foreground">{section === "primary" ? "Playgroup, Nursery, KG and Basic 1–6" : "JSS 1–3 and SS 1–3"}</p></div>
              {user?.role === "admin" ? <select id={"report-template-" + section} value={templateSettings[section]}
                className="rounded-md border bg-background px-3 py-2 text-sm"
                disabled={saveTemplateSettings.isPending || isBatchGenerating || isGeneratingReports || generatingReports.size > 0 || createReportMutation.isPending}
                onChange={event => { const value = event.target.value; if (isReportTemplateId(value)) setEditedTemplates({ ...templateSettings, [section]: value }); }}>
                {REPORT_TEMPLATES.map(template => <option key={template.id} value={template.id}>{template.name}</option>)}
              </select> : <span className="text-sm font-medium">{REPORT_TEMPLATES.find(template => template.id === templateSettings[section])?.name}</span>}
            </div>)}
            {user?.role === "admin" && <Button size="sm" disabled={!editedTemplates || saveTemplateSettings.isPending || isBatchGenerating || isGeneratingReports || generatingReports.size > 0 || createReportMutation.isPending}
              onClick={() => { if (editedTemplates) saveTemplateSettings.mutate(editedTemplates); }}>{saveTemplateSettings.isPending ? "Saving…" : "Save template settings"}</Button>}
            <p className="text-xs text-muted-foreground">New reports automatically use their section's saved design. Previously issued reports retain their original saved template.</p>
          </>}
      </div>
      <div className="rounded-lg border p-3 flex flex-wrap items-center justify-between gap-2" data-testid="report-next-term-date"><div><p className="text-sm font-semibold">Next Term Begins</p><p className="text-sm text-muted-foreground">{nextTermDate.isError ? "Could not load date" : nextTermDate.data?.date || "No shared date set for this reporting period"}</p></div>{user?.role === "admin" && <Button size="sm" variant="outline" asChild><Link href="/admin/general">Set date in General School</Link></Button>}</div>
      {selectedClass && studentsError && <RequestError message="Report card student list could not be loaded." retry={() => void retryStudents()} />}
      <Dialog open={!!previewReport} onOpenChange={open => { if (!open) closeReportPreview(); }}>
        <DialogContent className={previewFocused
          ? "flex h-[100dvh] max-h-none w-[100vw] max-w-none flex-col gap-2 overflow-hidden rounded-none p-3 sm:rounded-none sm:p-4"
          : "flex h-[92dvh] w-[96vw] max-w-4xl flex-col gap-2 overflow-hidden p-3 sm:p-4"}>
          <DialogHeader className="shrink-0 pr-9">
            <DialogTitle>Report card preview</DialogTitle>
            <DialogDescription>{previewReport?.studentName} · {previewReport?.className} · {previewReport?.term} {previewReport?.session} · {previewReport?.version ? 'Version ' + previewReport.version : 'Legacy / draft – not an archived original'}</DialogDescription>
          </DialogHeader>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
            {previewReport && <ReportPreviewNavigator students={previewNavigationRows} selectedId={previewReport.reportId} onSelect={navigateReportPreview} disabled={previewLoading || previewDownloading} />}
            <ReportPreviewActions focused={previewFocused} onToggleFocus={() => setPreviewFocused(value => !value)} onDownload={() => void downloadPreviewReport()} downloading={previewDownloading} downloadDisabled={!previewReport || previewLoading} />
          </div>
          {previewLoading ? <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground" role="status">Loading student report…</div>
            : previewReport ? <ReportPreviewFrame title="Official student report card" params={previewReport.params} template={reportTemplateId(previewReport.params.templateId)} className="w-full min-h-0 flex-1 rounded border bg-white" />
            : <p>Loading report template…</p>}
        </DialogContent>
      </Dialog>
      {/* Date Selection Dialog — lives outside tabs so it can open from either tab */}
      <Dialog open={!!historyReport} onOpenChange={(open) => { if (!open) setHistoryReport(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Issued report history</DialogTitle>
            <DialogDescription>{historyReport?.studentName}: earlier official versions are read-only.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {loadingVersionHistory ? <p className="text-sm">Loading versions…</p> : (
              versionHistory?.history.map(version => (
                <div key={version.id} className="border rounded-md p-3 flex justify-between items-start gap-2">
                  <div className="text-xs">
                    <p className="font-semibold">Version {version.version} {version.isCurrent ? "(Current)" : "(Superseded)"}</p>
                    <p className="text-muted-foreground">{new Date(version.issuedAt).toLocaleString()}</p>
                    <p className="mt-1 break-words">{version.reason}</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={async () => {
                    if (!historyReport) return;
                    try {
                      const result = await apiRequest(`/api/admin/report-versions/${historyReport.id}/history/${version.id}`);
                      setPreviewHistoricalVersion(true);
                      setPreviewReport({ reportId: historyReport.id, studentName: historyReport.studentName, className: historyReport.className, term: historyReport.term, session: historyReport.session, version: result.version.version, params: { ...result.version.snapshot.params, templateId: reportTemplateId(result.version.snapshot.params.templateId) } });
                      setHistoryReport(null);
                    } catch (error: any) {
                      toast({ title: "Unable to open archived version", description: error?.message || "Please try again", variant: "destructive" });
                    }
                  }}>View</Button>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!legacyArchiveReport} onOpenChange={(open) => { if (!open && !archiveLegacyMutation.isPending) setLegacyArchiveReport(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Archive an existing report</DialogTitle>
            <DialogDescription>
              This old report was issued before snapshots existed. Archiving it will save
              today's recorded grades as the first baseline, NOT claim they were the original
              scores. Check the historical records carefully before approving.
            </DialogDescription>
          </DialogHeader>
          <Label htmlFor="legacy-archive-reason">Reason and verification notes</Label>
          <Textarea id="legacy-archive-reason" rows={4}
            value={legacyArchiveReason} onChange={e => setLegacyArchiveReason(e.target.value)}
            placeholder="I reviewed the student's existing scores and approved this baseline…" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setLegacyArchiveReport(null)}
              disabled={archiveLegacyMutation.isPending}>Cancel</Button>
            <Button disabled={!legacyArchiveReport || legacyArchiveReason.trim().length < 15 || archiveLegacyMutation.isPending}
              onClick={() => legacyArchiveReport && archiveLegacyMutation.mutate({
                reportId: legacyArchiveReport.id, reason: legacyArchiveReason.trim(),
              })}>
              {archiveLegacyMutation.isPending ? "Archiving…" : "Approve baseline archive"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!revisionReport} onOpenChange={(open) => { if (!open && !reviseReportMutation.isPending) setRevisionReport(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Issue a revised report card</DialogTitle>
            <DialogDescription>
              {revisionReport?.studentName} · {revisionReport?.term} · {revisionReport?.session}.
              This creates a new official version using the currently corrected scores.
              Previously issued versions will remain in the audit history.
            </DialogDescription>
          </DialogHeader>
          <Label htmlFor="report-revision-reason">Reason for correction (required)</Label>
          <Textarea id="report-revision-reason" value={revisionReason}
            onChange={(e) => setRevisionReason(e.target.value)}
            placeholder="Describe the score or information corrected and who approved it."
            rows={4} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevisionReport(null)}
              disabled={reviseReportMutation.isPending}>Cancel</Button>
            <Button disabled={!revisionReport || revisionReason.trim().length < 10 || reviseReportMutation.isPending}
              onClick={() => revisionReport && reviseReportMutation.mutate({ reportId: revisionReport.id, reason: revisionReason.trim() })}>
              {reviseReportMutation.isPending ? "Issuing…" : "Approve revised version"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showResumptionDateDialog} onOpenChange={setShowResumptionDateDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{reportTarget ? "Generate Student Report" : selectedClass ? "Generate Class Reports" : "Generate School Report Cards"}</DialogTitle>
            <DialogDescription>
              {schools.find(s=>s.id===activeSchoolId)?.name} · {classes.find(c=>c.id===selectedClass)?.name || "All classes"} · {selectedTerm} {selectedSession}.
              {reportTarget ? " Issue only the report for " + reportTarget.name + ". Scores are published for the whole class." :
                " Publish class scores and issue reports for eligible students."}
              {selectedClass ? " The academic term will stay unchanged." : " A successful school run can advance the term or prompt for promotion."}
            </DialogDescription></DialogHeader>

          <p className="text-sm">Next term begins: <strong>{nextTermDate.data?.date || "Not configured"}</strong></p>
          <DialogFooter className="flex gap-2">
            <Button variant="outline" onClick={()=>setShowResumptionDateDialog(false)}>Cancel</Button>
            <Button onClick={()=>void handleGenerateAllReports()} disabled={!nextTermDate.data?.date || isGeneratingReports}>Validate &amp; Generate</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Card>
        <CardContent className="pt-4 space-y-3">
          {/* Step 1: Context selectors */}
          {/* School selector — shown for main admin only */}
          {user?.role === 'admin' && schools.length > 0 && (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground uppercase tracking-wide">School</Label>
              <Select
                value={activeSchoolId || "__all__"}
                disabled={isGeneratingReports || isBatchGenerating || generatingReports.size > 0 || isDownloadingA4 || isDraftPrinting}
                onValueChange={(v) => {
                  setActiveSchoolId(v === "__all__" ? "" : v);
                  setSelectedClass("");

                }}
              >
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue placeholder="Select school" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All Schools</SelectItem>
                  {schools.map((school) => (
                    <SelectItem key={school.id} value={school.id}>
                      {school.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground uppercase tracking-wide">Class</Label>
              <Select value={selectedClass || "__all__"} disabled={isGeneratingReports || isBatchGenerating || generatingReports.size > 0 || isDownloadingA4 || isDraftPrinting} onValueChange={(value) => setSelectedClass(value === "__all__" ? "" : value)}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue placeholder="Choose a class" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All classes</SelectItem>
                  {(activeSchoolId
                    ? classes.filter((c) => c.schoolId === activeSchoolId || c.school?.id === activeSchoolId)
                    : classes
                  ).map((classItem) => (
                    <SelectItem key={classItem.id} value={classItem.id}>
                      {classItem.name}{!activeSchoolId && (classItem.school?.name || schools.find(s => s.id === classItem.schoolId)?.name) ? ` · ${classItem.school?.name || schools.find(s => s.id === classItem.schoolId)?.name}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground uppercase tracking-wide">Term & Session</Label>
              <Select
                value={`${selectedTerm}|${selectedSession}`}
                disabled={isGeneratingReports || isBatchGenerating || generatingReports.size > 0 || isDownloadingA4 || isDraftPrinting}
                onValueChange={(value) => {
                  const [term, session] = value.split("|");
                  setSelectedTerm(term);
                  setSelectedSession(session);
                }}
              >
                <SelectTrigger className="h-9 text-sm" data-testid="select-reports-session">
                  <SelectValue placeholder="Select term and session" />
                </SelectTrigger>
                <SelectContent>
                  {academicTerms.map((term) => {
                    const session = academicSessions.find(
                      (s) => s.id === term.sessionId
                    );
                    if (!session) return null;
                    return (
                      <SelectItem
                        key={term.id}
                        value={`${term.termName}|${session.sessionYear}`}
                      >
                        {term.termName}, {session.sessionYear}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          </div>

        </CardContent>
      </Card>
      {periodReadOnly && selectedTerm && selectedSession &&
        <p role="status" className="rounded-md border bg-muted p-3 text-sm">{periodReadOnlyMessage}</p>}
      {user?.role === "admin" && <StudentReportAccess
        key={JSON.stringify([activeSchoolId, selectedClass, selectedTerm, selectedSession])}
        schoolId={activeSchoolId} schoolName={schools.find(s=>s.id===activeSchoolId)?.name || ""}
        classId={selectedClass} className={classes.find(c=>c.id===selectedClass && (c.schoolId === activeSchoolId || c.school?.id === activeSchoolId))?.name || ""}
        term={selectedTerm} session={selectedSession} students={students}
        busy={isGeneratingReports || isPromoting || isBatchGenerating || createReportMutation.isPending}
      />}
      <Tabs value={activeTab} onValueChange={value => { if (!isDraftPrinting && !isDownloadingA4) setActiveTab(value); }}>
        <TabsList className="w-full sm:w-auto h-auto flex-wrap justify-start">
          <TabsTrigger value="validate" className="flex-1 sm:flex-none text-xs sm:text-sm">
            Validation &amp; Generate
          </TabsTrigger>
          <TabsTrigger value="reports" className="flex-1 sm:flex-none text-xs sm:text-sm">
            Generated Reports
            {generatedReports.length > 0 && (
              <Badge className="ml-1.5 text-[10px] px-1.5 py-0 bg-primary/15 text-primary border-0">
                {generatedReports.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="broadsheet" className="flex-1 sm:flex-none text-xs sm:text-sm">Broadsheet</TabsTrigger>
          <TabsTrigger value="preview" className="flex-1 sm:flex-none text-xs sm:text-sm">Report Card Preview</TabsTrigger>
        </TabsList>
        <TabsContent value="broadsheet" className="mt-4">
          <AcademicBroadsheet key={JSON.stringify([activeSchoolId, selectedClass, selectedTerm, selectedSession])}
            classId={selectedClass} term={selectedTerm} session={selectedSession} onPreview={id => { setDraftStudentId(id); setActiveTab("preview"); }} />
        </TabsContent>
        <TabsContent value="preview" className="mt-4">
          <DraftReportPreview key={JSON.stringify([activeSchoolId, selectedClass, selectedTerm, selectedSession])}
            classId={selectedClass} term={selectedTerm} session={selectedSession} initialStudentId={draftStudentId}
            selectedRows={draftSelectedRows} updateQueue={updateDraftQueue} clearQueue={clearDraftQueue} onBusyChange={setIsDraftPrinting} />
        </TabsContent>

        {/* ── Tab 1: Validate & Generate ── */}
        <TabsContent value="validate" className="space-y-4 mt-4">
          {/* Report Generation Controls */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
                <FileText className="w-5 h-5 text-primary" />
                Report Card Management
              </CardTitle>
              <CardDescription className="text-xs">
                Use Student report access above for online results. Generate reports here to archive official copies.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
          {/* Principal chooses approved remarks; teacher comments can also be
              reviewed from the report-management screen before issuing. */}
          {selectedClass && selectedTerm && selectedSession &&
            hasPermission(user?.role, user?.permissions, "report_comments_teacher_access") && (
            <ReportCommentSelector
              key={`${selectedClass}-${selectedTerm}-${selectedSession}`}
              classId={selectedClass}
              term={selectedTerm}
              session={selectedSession}
              mode={user?.role === "admin" ? "both" : "teacher"}
              canEditPrincipal={user?.role === "admin"}
              readOnly={periodReadOnly}
              onSaved={() => {
                refreshValidation();
                void queryClient.invalidateQueries({queryKey:["/api/admin/report-card-preview"]});
              }}
            />
          )}

          {/* Step 2 & 3: Actions */}
          <div className="rounded-lg border bg-muted/30 p-3 space-y-3">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Actions</p>
            <div className="flex flex-wrap gap-2">
              <div className="w-full space-y-1 text-sm" data-testid="automatic-report-validation" aria-live="polite">
                {!validAttendancePeriod(selectedTerm,selectedSession) ? <p>Select a term and session to check report readiness.</p> :
                  validationError ? <p className="text-destructive">Could not load validation results. The system will retry automatically. <button type="button" className="underline" onClick={refreshValidation}>Retry now</button></p> :
                  isValidating && !schoolValidation.data ? <p>Checking records automatically…</p> :
                  selectedClass && classValidation.data ? <p>{readyCount} of {students.length} students ready in this class</p> : schoolValidation.data ? <><p className="font-medium">{schoolValidation.data.summary.readyStudents} of {schoolValidation.data.summary.totalStudents} students ready</p><p className="text-xs text-muted-foreground">{isValidating ? "Updating…" : "Automatically checked · refreshes every minute while this tab is open."}</p></> :
                  <p>Checking report readiness…</p>}
              </div>
              <Button
                onClick={() => { setReportTarget(null); setShowResumptionDateDialog(true); }}
                disabled={user?.role !== "admin" || !activeSchoolId || !selectedTerm || !selectedSession || !nextTermDate.data?.date || nextTermDate.isError || isGeneratingReports}
                size="sm"
                className="h-8 text-xs bg-green-600 hover:bg-green-700 text-white disabled:opacity-50"
                data-testid="button-generate-all-reports"
              >
                <BookOpen className="w-3.5 h-3.5 mr-1.5" />
                {isGeneratingReports ? "Validating & generating…" : selectedClass ? "Generate Class Reports" : "Generate All Report Cards"}
              </Button>
            </div>

            {isAllStudentsValidated && (
              <div className="flex items-center gap-2 text-xs text-green-700 bg-green-50 border border-green-200 rounded px-2.5 py-1.5">
                <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                All students validated — ready to generate report cards.
              </div>
            )}
            {!isAllStudentsValidated && (schoolValidation.data?.summary.readyStudents ?? 0) > 0 && (
              <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                Some students have incomplete data. Fully-validated students will be generated; incomplete ones will be listed for individual handling.
              </div>
            )}
            {selectedTerm === "Third Term" && Object.keys(schoolValidationResults).length > 0 && (
              <div className="flex items-center gap-2 text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded px-2.5 py-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span><strong>Third Term:</strong> Generating reports does <strong>not</strong> move anyone. Afterwards you'll get a separate "Promote Students &amp; Advance Term" step — promotion can only run <strong>once per session</strong>, so regenerating reports is always safe.</span>
              </div>
            )}
            {selectedTerm === "Third Term" && promotionStatus?.promoted && (
              <div className="flex items-center gap-2 text-xs text-green-700 bg-green-50 border border-green-200 rounded px-2.5 py-1.5" data-testid="promotion-already-done">
                <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Students were already promoted for the {promotionStatus.session} session{promotionStatus.promotedAt ? ` on ${format(new Date(promotionStatus.promotedAt), "PPP")}` : ""}. Regenerating reports will not move them again.</span>
              </div>
            )}
            {showPromotionPrompt && promotionPeriod?.schoolId === activeSchoolId && promotionPeriod?.session === selectedSession && (
              <div className="rounded-lg border border-blue-300 bg-blue-50 p-3 space-y-2" data-testid="promotion-prompt">
                <div className="flex items-center gap-2 text-sm font-semibold text-blue-800">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Reports generated — ready to promote students?
                </div>
                <p className="text-xs text-blue-700">
                  This will move all validated students to their next class, graduate final-year students, and advance the school to the next term/session. It can only be done <strong>once per session</strong> and cannot be repeated by regenerating reports.
                  {pendingSkippedIds.size > 0 && ` ${pendingSkippedIds.size} skipped student${pendingSkippedIds.size !== 1 ? "s" : ""} will NOT be promoted.`}
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white"
                    onClick={handlePromoteAndAdvance}
                    disabled={isPromoting}
                    data-testid="button-promote-and-advance"
                  >
                    {isPromoting ? "Promoting…" : "Promote Students & Advance Term"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => setShowPromotionPrompt(false)}
                    disabled={isPromoting}
                    data-testid="button-promote-later"
                  >
                    Not now
                  </Button>
                </div>
              </div>
            )}
            {selectedTerm === "Third Term" && !showPromotionPrompt && generatedReports.some(report => report.term === "Third Term" && report.session === selectedSession) && academicInfo?.currentTerm === "Third Term" && academicInfo?.currentSession === selectedSession && (
              <div className="flex items-center justify-between gap-2 text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded px-2.5 py-1.5" data-testid="promotion-pending-reminder">
                <span>{promotionStatus?.promoted ? 'Promotion already completed. Finish advancing the academic calendar.' : 'Third-term reports exist. Confirm promotion for this session.'}</span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs border-blue-300 text-blue-700"
                  onClick={() => { if (activeSchoolId && selectedSession && selectedTerm === "Third Term") { setPromotionPeriod({ schoolId: activeSchoolId, term: selectedTerm, session: selectedSession }); setShowPromotionPrompt(true); } }}
                >
                  {promotionStatus?.promoted ? 'Finish advancement' : 'Promote now'}
                </Button>
              </div>
            )}
          </div>
            </CardContent>
          </Card>

          {/* School-wide Validation Results */}
          {Object.keys(schoolValidationResults).length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">School Validation Results</CardTitle>
                <CardDescription className="text-xs">Automatically checked status across all classes</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {Object.entries(schoolValidationResults).map(([classId, result]) => {
                    const isComplete = result.validatedStudents === result.totalStudents;
                    const { isGraduation } = getNextClass(classId);
                    const isThirdTermView = (selectedTerm || academicInfo?.currentTerm) === "Third Term";
                    return (
                      <div key={classId} className={`rounded-lg border p-3 ${isComplete ? 'border-green-200 bg-green-50/50' : 'border-border'}`}>
                        <div className="flex items-center justify-between mb-1">
                          <div className="flex items-center gap-2">
                            <p className="font-medium text-sm">{result.className}</p>
                            <Badge className={`text-[10px] px-1.5 py-0 ${isComplete ? 'bg-green-500' : result.validatedStudents > 0 ? 'bg-yellow-500' : 'bg-red-500'} text-white`}>
                              {isComplete ? "Complete" : result.validatedStudents > 0 ? "Partial" : "Incomplete"}
                            </Badge>
                            {isThirdTermView && isGraduation && (
                              <Badge className="text-[10px] px-1.5 py-0 bg-purple-600 text-white">
                                🎓 Graduating
                              </Badge>
                            )}
                            {isThirdTermView && !isGraduation && (
                              <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-blue-600 border-blue-300">
                                → Promoted
                              </Badge>
                            )}
                          </div>
                          <span className="text-xs text-muted-foreground">{result.validatedStudents}/{result.totalStudents}</span>
                        </div>
                        {result.issues.length > 0 && (
                          <div className="space-y-0.5 mt-1.5">
                            {result.issues.slice(0, 3).map((issue, i) => (
                              <p key={i} className="text-[11px] text-red-600 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3 shrink-0" />{issue}
                              </p>
                            ))}
                            {result.issues.length > 3 && (
                              <p className="text-[11px] text-muted-foreground pl-4">+{result.issues.length - 3} more issues</p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}
          {generationIssues.length > 0 && <div role="alert" className="rounded-lg border border-red-300 p-3 text-sm">
            <strong>Generation incomplete · {generationIssues.length} issues</strong>
            <ul className="max-h-60 overflow-auto list-disc pl-5">{generationIssues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>
            <p>Correct the issues and retry the affected class or student.</p>
          </div>}
          {/* Generation Summary Banner */}
          {generationSummary && (
            <div className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2.5 text-sm ${!generationIssues.length && generationSummary.skipped === 0 ? 'border-green-200 bg-green-50 text-green-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span className="flex-1">
                Reports generated for <strong>{generationSummary.generated}</strong> student{generationSummary.generated !== 1 ? "s" : ""}.
                {generationSummary.skipped > 0 && (
                  <> <strong>{generationSummary.skipped}</strong> student{generationSummary.skipped !== 1 ? "s were" : " was"} skipped due to incomplete data.</>
                )}
              </span>
              {generationSummary.generated > 0 && (
                <Button type="button" size="sm" variant="outline"
                  className="h-8 text-xs border-green-700 text-green-800"
                  onClick={() => {
                    setFilterSearch("");
                    setSelectedClass("");
                    setActiveTab("reports");
                  }}>
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Go to A4 Download
                </Button>
              )}
            </div>
          )}

          {/* Skipped Students Panel */}
          {skippedStudents.length > 0 && (
            <Card className="border-amber-200">
              <CardHeader className="pb-2">
                <button
                  onClick={() => setSkippedPanelOpen((o) => !o)}
                  className="flex items-center justify-between w-full text-left"
                >
                  <div className="flex items-center gap-2">
                    <UserX className="w-4 h-4 text-amber-600" />
                    <CardTitle className="text-sm font-semibold text-amber-800">
                      Skipped Students ({skippedStudents.length})
                    </CardTitle>
                  </div>
                  {skippedPanelOpen ? (
                    <ChevronDown className="w-4 h-4 text-amber-600" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-amber-600" />
                  )}
                </button>
                <CardDescription className="text-xs mt-1">
                  These students had incomplete data and were skipped during bulk generation. Validate and generate their reports individually below.
                </CardDescription>
              </CardHeader>
              {skippedPanelOpen && (
                <CardContent>
                  {(() => {
                    const byClass: Record<string, SkippedStudent[]> = {};
                    skippedStudents.forEach((s) => {
                      if (!byClass[s.classId]) byClass[s.classId] = [];
                      byClass[s.classId].push(s);
                    });
                    return Object.entries(byClass).map(([classId, skippedGroup]) => (
                      <div key={classId} className="mb-4 last:mb-0">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                          {skippedGroup[0].className}
                        </p>
                        <div className="divide-y divide-border rounded-lg border overflow-hidden">
                          {skippedGroup.map((skipped) => {
                            const indivResult = individualValidationResults[skipped.studentId];
                            const isSkippedValidating = individualValidating.has(skipped.studentId);
                            const isGenerating = createReportMutation.isPending;
                            return (
                              <div key={skipped.studentId} className="px-3 py-2.5 bg-background">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm font-medium truncate">{skipped.studentName}</p>
                                    {!indivResult && (
                                      <div className="flex flex-wrap gap-x-3 mt-0.5">
                                        {skipped.missingSubjects.length > 0 && (
                                          <span className="text-[11px] text-red-600">
                                            Missing records: {skipped.missingSubjects.slice(0, 3).join(", ")}{skipped.missingSubjects.length > 3 ? ` +${skipped.missingSubjects.length - 3}` : ""}
                                          </span>
                                        )}
                                        {!skipped.hasAttendance && (
                                          <span className="text-[11px] text-orange-600">No attendance</span>
                                        )}
                                      </div>
                                    )}
                                    {indivResult && (
                                      <div className="mt-1.5 rounded border border-border bg-muted/40 p-2 space-y-1">
                                        <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Validation Result</p>
                                        {indivResult.hasAllScores ? (
                                          <p className="text-[11px] text-green-700 flex items-center gap-1">
                                            <CheckCircle className="w-3 h-3" /> All data complete — ready to generate.
                                          </p>
                                        ) : (
                                          <>
                                            {!indivResult.hasAllScores && indivResult.missingSubjects.length > 0 && (
                                              <p className="text-[11px] text-red-600 flex items-center gap-1">
                                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                                Missing records: {indivResult.missingSubjects.join(", ")}
                                              </p>
                                            )}
                                            {!indivResult.hasAllScores && indivResult.missingSubjects.length === 0 && (
                                              <p className="text-[11px] text-red-600 flex items-center gap-1">
                                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                                Missing scores
                                              </p>
                                            )}
                                            {!indivResult.hasAttendance && (
                                              <p className="text-[11px] text-orange-600 flex items-center gap-1">
                                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                                No attendance recorded
                                              </p>
                                            )}
                                          </>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                  <div className="flex flex-col gap-1.5 shrink-0 items-end">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => handleIndividualValidateAndGenerate(skipped)}
                                      disabled={isSkippedValidating || isGenerating}
                                      className="h-7 px-2 text-xs border-amber-300 text-amber-800 hover:bg-amber-50"
                                    >
                                      {isSkippedValidating ? (
                                        <><RefreshCw className="w-3 h-3 mr-1 animate-spin" />Validating…</>
                                      ) : (
                                        <><CheckCircle className="w-3 h-3 mr-1" />Validate &amp; Generate</>
                                      )}
                                    </Button>
                                    {indivResult && (
                                      <Button
                                        size="sm"
                                        onClick={() => handleForceGenerateSkipped(skipped)}
                                        disabled={isGenerating}
                                        className="h-7 px-2 text-xs bg-amber-600 hover:bg-amber-700 text-white"
                                      >
                                        {isGenerating ? (
                                          <><RefreshCw className="w-3 h-3 mr-1 animate-spin" />Generating…</>
                                        ) : (
                                          <><Download className="w-3 h-3 mr-1" />Generate Report Anyway</>
                                        )}
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ));
                  })()}
                </CardContent>
              )}
            </Card>
          )}

          {/* Per-student Validation Results */}
          {selectedClass && selectedTerm && selectedSession && Object.keys(validationResults).length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <CardTitle className="text-sm font-semibold">
                      Students
                      {Object.keys(validationResults).length > 0 && (
                        <span className="ml-2 font-normal text-muted-foreground">
                          — <span className="text-green-700 font-medium">{readyCount} Ready</span>
                          {incompleteCount > 0 && (
                            <> · <span className="text-red-600 font-medium">{incompleteCount} Incomplete</span></>
                          )}
                        </span>
                      )}
                    </CardTitle>
                  </div>
                  {/* Status filter */}
                  <div className="flex items-center gap-1 rounded-lg border bg-muted/30 p-0.5">
                    {(["all", "ready", "incomplete"] as const).map((f) => (
                      <button
                        key={f}
                        onClick={() => setStudentStatusFilter(f)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors capitalize ${
                          studentStatusFilter === f
                            ? "bg-background shadow-sm text-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {f === "all" ? `All (${students.length})` : f === "ready" ? `Ready (${readyCount})` : `Incomplete (${incompleteCount})`}
                      </button>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {filteredStudents.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4 text-center">No students match this filter.</p>
                ) : (
                  <div className="divide-y divide-border rounded-lg border overflow-hidden">
                    {filteredStudents.map((student: any) => {
                      const status = getValidationStatus(student.id);
                      const validation = validationResults[student.id];
                      const isReady = validation?.hasAllScores;
                      return (
                        <div key={student.id} className={`flex items-center justify-between px-3 py-2 gap-3 ${isReady ? 'bg-background' : 'bg-red-50/30 dark:bg-red-900/10'}`}>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-medium break-words whitespace-normal">{formatStudentName(student.user)}</p>
                              {status && (
                                <Badge className={`text-[10px] px-1.5 py-0 shrink-0 ${status.color} text-white`}>{status.text}</Badge>
                              )}
                            </div>
                            {validation && !isReady && (
                              <div className="flex flex-wrap gap-x-3 mt-0.5">
                                {!validation.hasAllScores && validation.missingSubjects.length > 0 && (
                                  <span className="text-[11px] text-red-600">Missing: {validation.missingSubjects.slice(0,2).join(", ")}{validation.missingSubjects.length > 2 ? ` +${validation.missingSubjects.length-2}` : ""}</span>
                                )}
                                {!validation.hasAllScores && validation.missingSubjects.length === 0 && (
                                  <span className="text-[11px] text-red-600">Missing scores</span>
                                )}
                                {!validation.hasAttendance && (
                                  <span className="text-[11px] text-orange-600">No attendance</span>
                                )}
                              </div>
                            )}
                          </div>
                          <Button
                            size="sm"
                            variant={isReady ? "default" : "outline"}
                            disabled={(user?.role === "admin" && !activeSchoolId) || !canGenerateReport(student.id) || isGeneratingReports || (user?.role === "admin" && (!nextTermDate.data?.date || nextTermDate.isError)) || generatingReports.has(student.id)}
                            onClick={() => handleGenerateReportCard(student)}
                            className="h-7 px-2 text-xs shrink-0"
                          >
                            {generatingReports.has(student.id) ? (
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <><Download className="w-3.5 h-3.5 sm:mr-1" /><span className="inline">Generate</span></>
                            )}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ── Tab 2: Generated Reports ── */}
        <TabsContent value="reports" className="mt-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                    <Eye className="w-4 h-4 text-primary" />
                    Generated Report Cards
                  </CardTitle>
                  <CardDescription className="text-xs mt-0.5">
                    {filteredReports.length} of {generatedReports.length} reports
                  </CardDescription>
                </div>
                {generatedReports.length > 0 && activeSchoolId && !periodReadOnly && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700 shrink-0"
                    onClick={() => {
                      setClearScope("class");
                      setClearClassId(selectedClass || (reportClasses[0]?.classId ?? ""));
                      setClearTerm(user?.role === "admin" ? "__all__" : selectedTerm);
                      setClearSession(user?.role === "admin" ? "__all__" : selectedSession);
                      setIsClearDialogOpen(true);
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-1" />
                    Clear Reports
                  </Button>
                )}
              </div>
            </CardHeader>

            {/* Clear Reports Dialog */}
            <Dialog open={isClearDialogOpen} onOpenChange={setIsClearDialogOpen}>
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-red-600">
                    <Trash2 className="w-4 h-4" />
                    Clear Report Cards
                  </DialogTitle>
                  <DialogDescription>
                    Remove generated report cards so students can no longer view them. This cannot be undone.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                  {/* Scope */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium">Scope</Label>
                    <Select value={clearScope} onValueChange={(v) => setClearScope(v as "class" | "all")}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="class">Selected class only</SelectItem>
                        <SelectItem value="all">All classes in this school</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Class selector — only shown when scope = class */}
                  {clearScope === "class" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium">Class</Label>
                      <Select value={clearClassId} onValueChange={setClearClassId}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="Select a class" />
                        </SelectTrigger>
                        <SelectContent>
                          {reportClasses.map((c) => (
                            <SelectItem key={c.classId} value={c.classId}>{c.className}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {/* Term */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium">Term</Label>
                    <Select disabled={user?.role !== "admin"} value={clearTerm} onValueChange={setClearTerm}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">All terms</SelectItem>
                        {Array.from(new Set(generatedReports.map((r) => r.term))).sort().map((t) => (
                          <SelectItem key={t} value={t}>{t}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Session */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium">Session</Label>
                    <Select disabled={user?.role !== "admin"} value={clearSession} onValueChange={setClearSession}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">All sessions</SelectItem>
                        {Array.from(new Set(generatedReports.map((r) => r.session))).sort().map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Summary */}
                  <div className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                    {(() => {
                      const scopeLabel = clearScope === "all"
                        ? "all classes"
                        : (reportClasses.find((c) => c.classId === clearClassId)?.className || "selected class");
                      const termLabel = clearTerm === "__all__" ? "all terms" : clearTerm;
                      const sessionLabel = clearSession === "__all__" ? "all sessions" : clearSession;
                      const matchCount = generatedReports.filter((r) => {
                        const matchClass = clearScope === "all" || r.classId === clearClassId;
                        const matchTerm = clearTerm === "__all__" || r.term === clearTerm;
                        const matchSession = clearSession === "__all__" || r.session === clearSession;
                        return matchClass && matchTerm && matchSession;
                      }).length;
                      return `This will delete ${matchCount} report card${matchCount !== 1 ? "s" : ""} for ${scopeLabel}, ${termLabel}, ${sessionLabel}.`;
                    })()}
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" size="sm" onClick={() => setIsClearDialogOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    className="bg-red-600 hover:bg-red-700 text-white"
                    disabled={!canEditReportPeriod(clearTerm, clearSession) || clearReportsMutation.isPending || (clearScope === "class" && !clearClassId)}
                    onClick={() => {
                      clearReportsMutation.mutate({
                        schoolId: activeSchoolId,
                        classId: clearScope === "class" ? clearClassId : undefined,
                        term: clearTerm === "__all__" ? undefined : clearTerm,
                        session: clearSession === "__all__" ? undefined : clearSession,
                      });
                    }}
                  >
                    {clearReportsMutation.isPending ? "Clearing…" : "Clear Reports"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <CardContent className="space-y-3">
              {/* Bulk PDF uses the current school / class / term filters and
                  requires an immutable issued snapshot for every selected report. */}
              {(generatedReports.length > 0 || selectedPrintIds.size > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-green-200 bg-green-50/50 dark:bg-green-950/10 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">Print or download generated reports</p>
                    <p className="text-[11px] text-muted-foreground">
                      Direct printing or combined PDF · A4 portrait · One student per page · Student ID order
                    </p>
                  </div>
                  <Button type="button" size="sm" className="bg-green-700 hover:bg-green-800 text-white"
                    onClick={() => void handleDownloadAllA4Reports()}
                    disabled={isDownloadingA4 || isLoadingReports || !filteredReports.length}
                    data-testid="button-download-all-reports-a4">
                    <Download className="h-4 w-4 mr-2" />
                    Download All A4 PDF
                  </Button>
                  {isDownloadingA4 && <p className="w-full text-sm font-medium text-primary" role="status" aria-live="polite">{a4DownloadProgress || "Preparing A4 reports…"}</p>}
                  <div className="flex flex-wrap items-center gap-2 w-full" data-testid="generated-report-batch-selection">
                    <Button type="button" size="sm" variant="outline" disabled={isDownloadingA4 || !printableReports.length} onClick={() => setSelectedPrintIds(previous => new Set([...previous, ...printableReports.map(report => report.id)]))}>{filterSearch.trim() ? "Select matching official" : "Select all official"}</Button>
                    <Button type="button" size="sm" variant="ghost" disabled={isDownloadingA4 || !selectedPrintIds.size} onClick={() => setSelectedPrintIds(new Set())}>Clear selection</Button>
                    <Button type="button" size="sm" variant="outline" disabled={isDownloadingA4 || !selectedPrintReports.length || missingQueuedReports > 0} onClick={() => void handleDownloadAllA4Reports(selectedPrintReports)}>Download selected A4 PDF ({selectedPrintReports.length})</Button>
                    <Button type="button" size="sm" data-testid="generated-print-selected" disabled={isDownloadingA4 || !selectedPrintReports.length || missingQueuedReports > 0} onClick={() => void handleDownloadAllA4Reports(selectedPrintReports, true)}><Printer className="mr-1.5 h-4 w-4" />Print Selected ({selectedPrintReports.length})</Button>
                    <span className="text-xs text-muted-foreground">{selectedPrintReports.length} queued across classes and searches · Legacy reports must be archived first.</span>
                    {missingQueuedReports > 0 && <p role="alert" className="w-full text-xs text-destructive">{missingQueuedReports} queued report(s) are no longer available. Clear the queue and reselect before printing.</p>}
                    <ReportPrintQueue items={selectedPrintReports.map(report=>({id:report.id,name:report.studentName,displayId:report.displayId,classId:report.classId,className:report.className}))} disabled={isDownloadingA4} onRemove={id=>togglePrintReport(id,false)} />
                  </div>
                </div>
              )}
              {/* Filter bar */}
              {generatedReports.length > 0 && (
                <div className="max-w-sm">
                  <Input
                    type="search"
                    aria-label="Search generated reports for batch printing"
                    data-testid="generated-batch-search"
                    placeholder="Search by name or student ID…"
                    value={filterSearch}
                    onChange={(e) => setFilterSearch(e.target.value)}
                    className="h-8 text-sm"
                  />
                </div>
              )}

              {isLoadingReports ? (
                <div className="divide-y divide-border rounded-lg border overflow-hidden">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="flex items-center justify-between px-3 py-2.5 gap-3">
                      <div className="min-w-0 flex-1 space-y-2">
                        <Skeleton className="h-4 w-36" />
                        <div className="flex items-center gap-2">
                          <Skeleton className="h-4 w-16 rounded" />
                          <Skeleton className="h-3 w-24" />
                          <Skeleton className="h-3 w-20" />
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Skeleton className="h-7 w-16 rounded" />
                        <Skeleton className="h-7 w-7 rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : generatedReports.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center border-2 border-dashed border-border rounded-xl">
                  <FileText className="w-10 h-10 text-muted-foreground mb-3" />
                  <p className="text-sm font-medium text-foreground">No reports generated yet</p>
                  <p className="text-xs text-muted-foreground mt-1">Go to the Validate &amp; Generate tab to generate report cards.</p>
                </div>
              ) : filteredReports.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6 text-center">No reports match your filters.</p>
              ) : (
                <div className="divide-y divide-border rounded-lg border overflow-hidden">
                  {filteredReports.map((report: GeneratedReportCard) => (
                    <div key={report.id} className="flex items-center justify-between px-3 py-2.5 gap-3 hover:bg-muted/30 transition-colors">
                      <input type="checkbox" className="h-4 w-4 shrink-0" aria-label={`Select report for ${report.studentName}`} checked={!!report.issuedVersion && selectedPrintIds.has(report.id)} disabled={isDownloadingA4 || !report.issuedVersion} onChange={event => togglePrintReport(report.id,event.target.checked)} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{report.studentName}</p>
                        {report.displayId && <p className="text-xs text-muted-foreground">{report.displayId}</p>}
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          <span className="text-[11px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{report.className}</span>
                          <span className="text-[11px] text-muted-foreground">{report.term} · {report.session}</span>
                          <span className="text-[11px] text-muted-foreground flex items-center gap-0.5">
                            <Calendar className="w-3 h-3" />
                            {new Date(report.generatedAt).toLocaleDateString()}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {report.issuedVersion ? (
                          <span className="text-[10px] text-muted-foreground">Official v{report.issuedVersion}</span>
                        ) : (
                          <span className="text-[10px] text-amber-600">Legacy</span>
                        )}
                        {!!report.issuedVersion && (
                          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs"
                            onClick={() => setHistoryReport(report)}>History</Button>
                        )}
                        {user?.role === "admin" && !!report.issuedVersion && (
                          <Button variant="outline" size="sm" className="h-7 px-2 text-xs"
                            onClick={() => { setRevisionReport(report); setRevisionReason(""); }}>
                            Revise
                          </Button>
                        )}
                        {user?.role === "admin" && !report.issuedVersion && (
                          <Button variant="outline" size="sm" className="h-7 px-2 text-xs"
                            onClick={() => { setLegacyArchiveReport(report); setLegacyArchiveReason(""); }}>
                            Archive
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleViewReportCard(report)}
                          className="h-7 px-2 text-xs"
                        >
                          <Eye className="w-3.5 h-3.5 sm:mr-1" />
                          <span className="hidden sm:inline">View</span>
                        </Button>
                        {!report.issuedVersion && canEditReportPeriod(report.term, report.session) && <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-red-500 hover:text-red-700 hover:bg-red-50">
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Delete Report Card</AlertDialogTitle>
                              <AlertDialogDescription>
                                Are you sure you want to delete the report card for{" "}
                                <strong>{report.studentName}</strong>? This cannot be undone.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => deleteMutation.mutate(report.id)}
                                className="bg-red-600 hover:bg-red-700"
                              >
                                Delete
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
