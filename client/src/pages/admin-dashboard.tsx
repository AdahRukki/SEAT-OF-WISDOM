import { StudentClassListDownload } from "@/components/student-class-list-download";
import { ReportContactSettings } from "@/components/report-contact-settings";
import { schoolQueryUrl } from "@/lib/school-query-url";
import { RequestError } from "@/components/request-error";
import SubjectManagementDashboard from "@/components/subject-management-dashboard";
import { ledgerQueryOptions } from "@/lib/ledger-query";
import { ScoreEntryGrid } from "@/components/score-entry-grid";
import { SCORE_FIELDS, recordedScoreText } from "@shared/score-completion";
import { tuitionPeriodOrder } from "@shared/historical-tuition";
import { FinanceDataDetails } from "@/components/finance-data-details";
import { formatStudentName } from "@shared/student-name";
import { PaymentDateFilters } from "@/components/payment-date-filters";
import { confirmationRangeLabel } from "@/components/confirmation-date-filter";
import { useState, useEffect, useRef, Fragment } from "react";
import { useLocation, useSearch } from "wouter";
import { AdminMenuButton } from "@/components/admin-sidebar";
import { AdminPagePanel } from "@/components/admin-page-panel";
import { useAdminPage } from "@/hooks/use-admin-page";
import { ADMIN_PAGES, preserveAdminPage } from "@/lib/admin-pages";
import { SchoolSelection } from "@/pages/general-school";
import { GENERAL_SCHOOL_OPTION, schoolSelectionPath } from "@/lib/admin-navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { apiRequest } from "@/lib/queryClient";
import { queuedApiRequest, addSyncListener, saveOfflineStudent, getOfflineStudents, generateClientRequestId } from "@/lib/offline-queue";
import type { OfflineStudent } from "@/lib/offline-queue";
import { useToast } from "@/hooks/use-toast";
import { downloadPrintableScoreSheet } from "@/lib/printable-score-sheet";
import { useAuth } from "@/hooks/use-auth";
import { hasPermission as checkPermission, TAB_PERMISSIONS, FEATURE_PERMISSIONS, DEFAULT_SUB_ADMIN_PERMISSIONS } from "@shared/permissions";
import { useLogo } from "@/hooks/use-logo";

import { 
  Card, 
  CardContent, 
  CardDescription, 
  CardHeader, 
  CardTitle 
} from "@/components/ui/card";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { 
  Form, 
  FormControl, 
  FormField, 
  FormItem, 
  FormLabel, 
  FormMessage 
} from "@/components/ui/form";
import { 
  Dialog, 
  DialogContent, 
  DialogDescription, 
  DialogHeader, 
  DialogTitle, 
  DialogTrigger 
} from "@/components/ui/dialog";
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
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { 
  Tooltip, 
  TooltipContent, 
  TooltipProvider, 
  TooltipTrigger 
} from "@/components/ui/tooltip";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { 
  Plus, 
  Save,
  Download,
  Users, 
  UserPlus,
  GraduationCap, 
  BookOpen, 
  FileText,
  LayoutDashboard,
  Bell,
  Building,
  Building2,
  LogOut,
  User,
  School,
  RefreshCw,
  Eye,
  EyeOff,
  Upload,
  Edit,
  Trash2,
  X,
  DollarSign,
  Settings,
  CreditCard,
  TrendingUp,
  Calendar,
  Wallet,
  UserCheck,
  UserX,
  ClipboardCheck,
  AlertCircle,
  Shield,
  Phone,
  Loader2,
  Camera,
  CheckCircle,
  XCircle,
  Pencil,
  Printer,
  Search,
  CloudOff,
  Inbox,
  BarChart3,
  History,
  ChevronUp,
  ChevronDown,
  ChevronRight
} from "lucide-react";
import { BulkSubjectAssignments } from "@/components/bulk-subject-assignments";
import { AttendanceManagement } from "@/components/attendance-management";
import { InquiriesManagement } from "@/components/inquiries-management";
import { ReportCardManagement } from "@/components/report-card-management";
import { SeniorSubjectRegistration } from "@/components/senior-subject-registration";
import { TeacherGradesInterface } from "@/components/teacher-grades-interface";
import { ReportCommentSelector } from "@/components/report-comment-selector";
import { ObjectUploader } from "@/components/ObjectUploader";
import { NewsManagement } from "@/components/news-management";
import { NotificationsManagement } from "@/components/notifications-management";
import { PaymentRecording } from "@/components/payment-recording";
import { PaymentReconciliation as BankStatementReconciliation } from "@/components/payment-reconciliation";
import { PaymentLedger } from "@/components/payment-ledger";
import { ActivityLog } from "@/components/activity-log";
import { usePwaInstall } from "@/hooks/use-pwa-install";
// Logo is now loaded dynamically via useLogo hook
import type { 
  Class, 
  Subject, 
  StudentWithDetails,
  FeeType,
  StudentFee,
  School as SchoolType 
} from "@shared/schema";
import { 
  insertFeeTypeSchema, 
  assignFeeSchema,
  type AssignFeeForm,
  calculateGrade,
  getRatingText
} from "@shared/schema";
import type { z } from "zod";
import * as XLSX from 'xlsx';
import { generateReportCardHtml, getPrincipalComment, getBehavioralInterpretationText } from "@/lib/report-card-template";
import type { ReportSubjectRow } from "@/lib/report-card-template";

type FeeTypeForm = z.infer<typeof insertFeeTypeSchema>;

interface BroadsheetData {
  classes: Array<{
    classId: string;
    className: string;
    students: Array<{
      studentId: string;
      firstName: string; middleName?: string | null;
      lastName: string;
      sowaId: string;
      totalAssigned: number;
      totalPaid: number;
      balance: number;
      status: 'paid' | 'partial' | 'unpaid' | 'unverified';
      tuitionKnown?: boolean; tuitionSource?: string; tuitionReason?: string | null;
    }>;
    classTotals: { totalAssigned: number; totalPaid: number; balance: number };
  }>;
  grandTotal: { totalAssigned: number; totalPaid: number; balance: number; unverifiedCount?: number };
}

function BroadsheetTable({ schoolId, term, session, schoolName }: {
  schoolId?: string;
  term: string;
  session: string;
  schoolName: string;
}) {
  const [firstPaymentOnly, setFirstPaymentOnly] = useState(false);
  const [confirmedFrom, setConfirmedFrom] = useState("");
  const [confirmedTo, setConfirmedTo] = useState("");
  const confirmationFiltered = !!(confirmedFrom || confirmedTo);
  const firstPaymentActive = firstPaymentOnly && !!term && !!session && confirmationFiltered;
  const invalidConfirmationRange = !!(confirmedFrom && confirmedTo && confirmedFrom > confirmedTo);
  const dateFilters = (<>
    <PaymentDateFilters firstOnly={firstPaymentOnly} onFirstChange={setFirstPaymentOnly} scopeReady={!!term && !!session} from={confirmedFrom} to={confirmedTo} onApply={(from, to) => { setConfirmedFrom(from); setConfirmedTo(to); }} />
    {confirmationFiltered && <p className="text-sm my-2 text-muted-foreground" role="status">Confirmed collections · {confirmationRangeLabel(confirmedFrom, confirmedTo)} · Nigerian time. Only confirmations in this range are included. Full-term balances and payment status are hidden.</p>}
    {firstPaymentActive && <p className="text-sm font-medium">First payment in selected dates · {term}, {session}</p>}
  </>);
  const params = new URLSearchParams();
  if (firstPaymentActive) params.set("firstPaymentOnly", "true");
  if (schoolId) params.set("schoolId", schoolId);
  if (term) params.set("term", term);
  if (session) params.set("session", session);
  if (confirmedFrom) params.set("confirmedFrom", confirmedFrom);
  if (confirmedTo) params.set("confirmedTo", confirmedTo);

  const [bsSearch, setBsSearch] = useState("");

  const { data, isLoading, error } = useQuery<BroadsheetData>({
    queryKey: ["/api/admin/payment-broadsheet", schoolId, term, session, confirmedFrom, confirmedTo, firstPaymentActive],
    queryFn: async () => {
      const token = localStorage.getItem("auth_token");
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const res = await fetch(`/api/admin/payment-broadsheet?${params.toString()}`, { credentials: "include", headers });
      if (res.status === 403) throw new Error("You do not have permission to view the payment broadsheet.");
      if (!res.ok) throw new Error("Failed to fetch broadsheet");
      return res.json();
    },
    enabled: !!schoolId && !!term && !!session && !invalidConfirmationRange,
    retry: false,
  });

  if (!term || !session) {
    return <p className="text-sm text-muted-foreground text-center py-8">Select a term and session above to view the broadsheet.</p>;
  }

  if (invalidConfirmationRange) return <div>{dateFilters}</div>;

  if (isLoading) {
    return (<>{dateFilters}
      <div className="space-y-2">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="h-10 w-full bg-muted animate-pulse rounded" />
        ))}
      </div></>);
  }

  if (error) {
    return (<>{dateFilters}
      <div className="text-center py-12 text-destructive">
        <AlertCircle className="h-10 w-10 mx-auto mb-3 opacity-60" />
        <p className="text-sm">{(error as Error).message || "Failed to load broadsheet data."}</p>
      </div></>);
  }

  if (!data || data.classes.length === 0) {
    return (<>{dateFilters}
      <div className="text-center py-12 text-muted-foreground">
        <Users className="h-10 w-10 mx-auto mb-3 opacity-40" />
        <p className="text-sm">No students found for the selected school, term, and session.</p>
      </div></>);
  }

  const statusBadge = (status: string, totalAssigned: number) => {
    if (status === 'unverified') return <Badge variant="outline">Not verified</Badge>;
    if (totalAssigned === 0) return <Badge variant="outline" className="text-gray-500 text-[10px]">No Fees</Badge>;
    if (status === 'paid') return <Badge className="bg-green-100 text-green-800 text-[10px]">Paid</Badge>;
    if (status === 'partial') return <Badge className="bg-yellow-100 text-yellow-800 text-[10px]">Partial</Badge>;
    return <Badge className="bg-red-100 text-red-800 text-[10px]">Unpaid</Badge>;
  };

  const filteredClasses = bsSearch.trim()
    ? data.classes
        .map((cls) => ({
          ...cls,
          students: cls.students.filter(
            (st) =>
              formatStudentName(st).toLowerCase().includes(bsSearch.toLowerCase()) ||
              st.sowaId?.toLowerCase().includes(bsSearch.toLowerCase())
          ),
        }))
        .filter((cls) => cls.students.length > 0)
    : data.classes;

  return (
    <div className="broadsheet-print-content">
      {dateFilters}
      <p className="text-xs text-muted-foreground">Tuition only. Other payments remain in the ledger. Totals include verified charges only.</p>
      {!!data.grandTotal.unverifiedCount && <p className="text-sm text-amber-700">{data.grandTotal.unverifiedCount} tuition charges are not verified.</p>}
      <div className="hidden print:block text-center mb-4">
        <h2 className="text-lg font-bold">{schoolName}</h2>
        <p className="text-sm">Payment Broadsheet — {term}, {session}</p>
      </div>
      <div className="flex items-center gap-2 mb-3 print:hidden">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search student name or SOWA ID..."
            value={bsSearch}
            onChange={(e) => setBsSearch(e.target.value)}
            className="pl-8 h-8 text-sm"
          />
        </div>
        {bsSearch && (
          <span className="text-xs text-muted-foreground">
            {filteredClasses.reduce((s, c) => s + c.students.length, 0)} result(s)
          </span>
        )}
      </div>
      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="w-[40px] text-center">S/N</TableHead>
              <TableHead>Student Name</TableHead>
              <TableHead>SOWA ID</TableHead>
              <TableHead className="text-right">Assigned (₦)</TableHead>
              <TableHead className="text-right">{confirmationFiltered ? "Confirmed in range (₦)" : "Paid (₦)"}</TableHead>
              {!confirmationFiltered && <TableHead className="text-right">Balance (₦)</TableHead>}
              {!confirmationFiltered && <TableHead className="text-center">Status</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredClasses.map((cls) => (
              <Fragment key={cls.classId}>
                <TableRow className="bg-blue-50 dark:bg-blue-950/30">
                  <TableCell colSpan={confirmationFiltered ? 5 : 7} className="font-bold text-sm py-2">
                    {cls.className}
                    <span className="text-xs font-normal text-muted-foreground ml-2">({cls.students.length} students)</span>
                  </TableCell>
                </TableRow>
                {cls.students.map((st, idx) => (
                  <TableRow key={st.studentId}>
                    <TableCell className="text-center text-xs">{idx + 1}</TableCell>
                    <TableCell className="text-sm whitespace-normal break-words">{formatStudentName(st)}</TableCell>
                    <TableCell className="text-sm font-mono">{st.sowaId}</TableCell>
                    <TableCell className="text-right text-sm">{st.tuitionKnown === false ? "Not verified" : `₦${st.totalAssigned.toLocaleString()}`}<p className="max-w-48 whitespace-normal text-xs text-muted-foreground">{st.tuitionReason || st.tuitionSource}</p></TableCell>
                    <TableCell className="text-right text-sm font-medium text-green-600">{st.totalPaid > 0 ? `₦${st.totalPaid.toLocaleString()}` : "₦0"}</TableCell>
                    {!confirmationFiltered && <TableCell className="text-right text-sm">{st.tuitionKnown === false ? "Not verified" : `₦${st.balance.toLocaleString()}`}</TableCell>}
                    {!confirmationFiltered && <TableCell className="text-center">{statusBadge(st.status, st.totalAssigned)}</TableCell>}
                  </TableRow>
                ))}
                <TableRow key={`subtotal-${cls.classId}`} className="bg-muted/40 border-t font-semibold">
                  <TableCell />
                  <TableCell className="text-sm">Class Total</TableCell>
                  <TableCell />
                  <TableCell className="text-right text-sm">₦{cls.classTotals.totalAssigned.toLocaleString()}</TableCell>
                  <TableCell className="text-right text-sm text-green-600">₦{cls.classTotals.totalPaid.toLocaleString()}</TableCell>
                  {!confirmationFiltered && <><TableCell className="text-right text-sm">₦{cls.classTotals.balance.toLocaleString()}</TableCell><TableCell /></>}
                </TableRow>
              </Fragment>
            ))}
            <TableRow className="bg-muted/80 font-bold border-t-2 text-base">
              <TableCell />
              <TableCell>School Total</TableCell>
              <TableCell />
              <TableCell className="text-right">₦{data.grandTotal.totalAssigned.toLocaleString()}</TableCell>
              <TableCell className="text-right text-green-700">₦{data.grandTotal.totalPaid.toLocaleString()}</TableCell>
              {!confirmationFiltered && <><TableCell className="text-right">₦{data.grandTotal.balance.toLocaleString()}</TableCell><TableCell /></>}
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function ClassTuitionBreakdownDialog({
  open,
  onOpenChange,
  schoolId,
  schoolName,
  term,
  session,
  sortClassesByOrder,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  schoolId: string;
  schoolName: string;
  term: string;
  session: string;
  sortClassesByOrder: <T extends { name: string }>(c: T[]) => T[];
}) {
  const { data, isLoading, isError } = useQuery(
    ledgerQueryOptions(schoolId, term, session, "", "", false, open)
  );
  const sortedRows = sortClassesByOrder(
    (data?.classBreakdown ?? []).map(row => ({...row, name: row.className}))
  );
  const totals = {
    activeStudentCount: data?.entries?.length ?? 0,
    expectedTuition: data?.summary?.totalFees ?? 0,
    tuitionCollected: data?.summary?.actualTuitionCollected ?? 0,
    outstanding: data?.summary?.totalOutstanding ?? 0,
  };
  const totalRate = data?.summary?.collectionRate ?? null;

  const fmt = (n: number) => `₦${n.toLocaleString()}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            Tuition Collection by Class
          </DialogTitle>
          <DialogDescription>
            {[schoolName, term, session].filter(Boolean).join(' · ')} — active accounts, matching the Finance cards.
          </DialogDescription>
        </DialogHeader>
        {isError ? <p role="alert">Class tuition could not be loaded. Please reopen this report to retry.</p> : isLoading ? (
          <div className="py-8 text-center text-sm text-muted-foreground">Loading…</div>
        ) : sortedRows.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            No active ledger students found for this period.
          </div>
        ) : (
          <div className="border rounded-md">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Class</TableHead>
                  <TableHead className="text-right">Active students</TableHead>
                  <TableHead className="text-right">Expected Tuition</TableHead>
                  <TableHead className="text-right">Applied to Tuition</TableHead>
                  <TableHead className="text-right">Outstanding</TableHead>
                  <TableHead className="text-right">Collection %</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedRows.map(r => (
                  <TableRow key={r.classId} data-testid={`row-class-tuition-${r.classId}`}>
                    <TableCell className="font-medium">{r.className}{!!r.tuitionUnverifiedCount && <p className="text-xs text-amber-700">{r.tuitionUnverifiedCount} unverified charges; totals include verified charges only.</p>}</TableCell>
                    <TableCell className="text-right">{r.activeStudentCount}</TableCell>
                    <TableCell className="text-right">{fmt(r.expectedTuition)}</TableCell>
                    <TableCell className="text-right">{fmt(r.tuitionCollected)}</TableCell>
                    <TableCell className="text-right">{fmt(r.outstanding)}</TableCell>
                    <TableCell className="text-right">
                      {r.collectionRate === null ? '—' : `${r.collectionRate}%`}
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="font-bold bg-muted/40" data-testid="row-class-tuition-total">
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right">{totals.activeStudentCount}</TableCell>
                  <TableCell className="text-right">{fmt(totals.expectedTuition)}</TableCell>
                  <TableCell className="text-right">{fmt(totals.tuitionCollected)}</TableCell>
                  <TableCell className="text-right">{fmt(totals.outstanding)}</TableCell>
                  <TableCell className="text-right">
                    {totalRate === null ? '—' : `${totalRate}%`}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FeeTypeCard({ feeType, classes, sortClassesByOrder, onAssign, onEdit, onDelete, currentTerm, currentSession }: {
  feeType: FeeType;
  classes: any[];
  sortClassesByOrder: (c: any[]) => any[];
  onAssign: () => void;
  onEdit: (tuitionAmounts?: any[]) => void;
  onDelete: () => void;
  currentTerm?: string;
  currentSession?: string;
}) {
  const { data: tuitionAmounts = [] } = useQuery<any[]>({
    queryKey: ['/api/admin/tuition-amounts', feeType.id],
    queryFn: async () => {
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`/api/admin/tuition-amounts/${feeType.id}`, { credentials: 'include', headers });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!feeType.isTuition,
  });

  const classMap = new Map(classes.map(c => [c.id, c.name]));

  // Group tuition rows by scope. Within each scope, track both universal (null studentType)
  // and per-type (new/returning) amounts.
  // Group key "" = global (term IS NULL AND session IS NULL).
  // Other keys are `${term}|${session}`.
  const scopeGroups = (() => {
    const map = new Map<string, {
      term: string | null;
      session: string | null;
      // Universal rows (null studentType): classId → amount
      perClass: Map<string, string>;
      // Typed rows: classId → { new?: string; returning?: string }
      typed: Map<string, { new?: string; returning?: string }>;
    }>();
    for (const row of tuitionAmounts as any[]) {
      const term = row.term || null;
      const session = row.session || null;
      const key = term && session ? `${term}|${session}` : '';
      if (!map.has(key)) map.set(key, { term, session, perClass: new Map(), typed: new Map() });
      const entry = map.get(key)!;
      const st = row.studentType || null;
      if (!st) {
        // Universal row — last-write-wins
        entry.perClass.set(row.classId, row.amount);
      } else {
        // Typed row
        const existing = entry.typed.get(row.classId) || {};
        entry.typed.set(row.classId, { ...existing, [st]: row.amount });
      }
    }
    return map;
  })();

  // Sort: Global first, then by session/term.
  const orderedScopeKeys = Array.from(scopeGroups.keys()).sort((a, b) => {
    if (a === '') return -1;
    if (b === '') return 1;
    return a.localeCompare(b);
  });

  const currentScopeKey = currentTerm && currentSession ? `${currentTerm}|${currentSession}` : '';
  const hasGlobal = scopeGroups.has('');
  const hasCurrentScoped = currentScopeKey !== '' && scopeGroups.has(currentScopeKey);

  // Preferred default recomputed every render so it tracks data + props.
  // Order: current scope (if it has rows) → Global → first scope available.
  const preferredKey = hasCurrentScoped
    ? currentScopeKey
    : hasGlobal
    ? ''
    : orderedScopeKeys[0] ?? '';

  // User explicit override (null = follow preferredKey).
  const [userPickedScopeKey, setUserPickedScopeKey] = useState<string | null>(null);

  // If the user's picked key vanishes (e.g. scope was deleted), drop the override.
  useEffect(() => {
    if (userPickedScopeKey !== null && !scopeGroups.has(userPickedScopeKey)) {
      setUserPickedScopeKey(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderedScopeKeys.join(',')]);

  const visibleScopeKey =
    userPickedScopeKey !== null && scopeGroups.has(userPickedScopeKey)
      ? userPickedScopeKey
      : preferredKey;

  const scopeLabel = (key: string) => {
    if (key === '') return 'Global (default)';
    const g = scopeGroups.get(key)!;
    return `${g.term} · ${g.session}`;
  };

  const visibleGroup = scopeGroups.get(visibleScopeKey);
  const visibleGroupHasTyped = visibleGroup && visibleGroup.typed.size > 0;
  // Universal (null-type) entries
  const visibleEntries = visibleGroup
    ? Array.from(visibleGroup.perClass.entries()).map(([classId, amount]) => ({
        id: classId,
        name: classMap.get(classId) || classId,
        _amount: amount,
      }))
    : [];
  // Typed entries: merge universal + typed rows into one list per class
  const visibleTypedEntries = visibleGroup && visibleGroupHasTyped
    ? Array.from(
        new Set(
          Array.from(visibleGroup.typed.keys()).concat(Array.from(visibleGroup.perClass.keys()))
        )
      ).map(classId => ({
        id: classId,
        name: classMap.get(classId) || classId,
        newAmount: visibleGroup.typed.get(classId)?.new,
        returningAmount: visibleGroup.typed.get(classId)?.returning,
        universalAmount: visibleGroup.perClass.get(classId),
      }))
    : [];

  return (
    <div className="border rounded-lg p-3 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="font-semibold text-gray-900 dark:text-white">{feeType.name}</span>
            {feeType.isTuition && (
              <span className="px-2 py-0.5 text-xs rounded-full bg-blue-100 text-blue-800">Tuition</span>
            )}
            <span className={`px-2 py-0.5 text-xs rounded-full ${
              feeType.isActive ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
            }`}>
              {feeType.isActive ? 'Active' : 'Inactive'}
            </span>
          </div>
          {feeType.isTuition ? (
            <div className="mt-2 space-y-2">
              {orderedScopeKeys.length === 0 ? (
                <p className="text-sm text-muted-foreground">No per-class amounts set</p>
              ) : (
                <>
                  {orderedScopeKeys.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-muted-foreground mr-1">Showing:</span>
                      {orderedScopeKeys.map((k) => (
                        <button
                          key={k || 'global'}
                          type="button"
                          onClick={() => setUserPickedScopeKey(k)}
                          className={`px-2 py-0.5 rounded-full text-xs border transition ${
                            visibleScopeKey === k
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-muted text-muted-foreground hover:bg-muted/80'
                          }`}
                          data-testid={`button-tuition-scope-${k || 'global'}`}
                        >
                          {scopeLabel(k)}
                        </button>
                      ))}
                    </div>
                  )}
                  {orderedScopeKeys.length === 1 && (
                    <div className="text-xs text-muted-foreground">
                      Scope: <span className="font-medium text-foreground">{scopeLabel(visibleScopeKey)}</span>
                    </div>
                  )}
                  {visibleScopeKey !== '' && hasGlobal && (
                    <div className="text-[11px] text-muted-foreground italic">
                      Overrides the Global default for this term/session.
                    </div>
                  )}
                  {visibleScopeKey === '' && currentScopeKey !== '' && !hasCurrentScoped && (
                    <div className="text-[11px] text-muted-foreground italic">
                      Used as the default for {currentTerm} · {currentSession} (no override saved).
                    </div>
                  )}
                  {visibleGroupHasTyped ? (
                    // Show New / Returning typed amounts
                    visibleTypedEntries.length > 0 ? (
                      <div className="space-y-0.5">
                        <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-1">
                          <span></span>
                          <span className="text-blue-600">New</span>
                          <span className="text-green-600">Returning</span>
                        </div>
                        {sortClassesByOrder(visibleTypedEntries).map((item: any) => (
                          <div key={item.id} className="grid grid-cols-[1fr_auto_auto] gap-x-3 text-sm items-center">
                            <span className="text-muted-foreground truncate">{item.name}</span>
                            <span className="font-medium text-blue-600 tabular-nums">
                              {item.newAmount
                                ? `₦${parseFloat(item.newAmount).toLocaleString()}`
                                : item.universalAmount
                                ? `₦${parseFloat(item.universalAmount).toLocaleString()}`
                                : '—'}
                            </span>
                            <span className="font-medium text-green-600 tabular-nums">
                              {item.returningAmount
                                ? `₦${parseFloat(item.returningAmount).toLocaleString()}`
                                : item.universalAmount
                                ? `₦${parseFloat(item.universalAmount).toLocaleString()}`
                                : '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">No amounts saved for this scope.</p>
                    )
                  ) : visibleEntries.length > 0 ? (
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                      {sortClassesByOrder(visibleEntries).map((item: any) => (
                        <div key={item.id} className="flex justify-between text-sm">
                          <span className="text-muted-foreground truncate">{item.name}</span>
                          <span className="font-medium text-green-600 ml-2">₦{parseFloat(item._amount).toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No amounts saved for this scope.</p>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="text-xl font-bold text-green-600">
              ₦{parseFloat(feeType.amount).toLocaleString()}
            </div>
          )}
          <div className="text-xs text-muted-foreground capitalize mt-1">
            {feeType.category}{feeType.description ? ` - ${feeType.description}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!feeType.isTuition && (
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={onAssign}>
              <Plus className="h-3 w-3 sm:mr-1" />
              <span className="hidden sm:inline">Assign</span>
            </Button>
          )}
          <Button aria-label={feeType.isTuition ? "Edit tuition rates" : `Edit ${feeType.name}`} size="sm" variant="outline" className="h-8" onClick={() => onEdit(feeType.isTuition ? tuitionAmounts : undefined)}>
            <Edit className="h-3 w-3" />
          </Button>
          <Button size="sm" variant="ghost" className="h-8 text-red-600 hover:text-red-700 hover:bg-red-50" onClick={onDelete}>
            <Trash2 className="h-3 w-3" />
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function AdminDashboard({ schoolId }: { schoolId?: string } = {}) {
  const { user, logout } = useAuth();
  const [, navigate] = useLocation();
  const perm = (key: string) => checkPermission(user?.role, user?.permissions, key);
  const { logoUrl: currentLogoUrl, isLoading: logoLoading } = useLogo();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { canInstall, installApp } = usePwaInstall();
  
  // Only old pending Firebase writes need the legacy recovery path. Normal
  // portal reads and writes use PostgreSQL through the authenticated HTTP API.
  const legacyPendingCount = () => {
    try {
      const operations = JSON.parse(localStorage.getItem('sowa_sync_queue') || '[]');
      return Array.isArray(operations)
        ? operations.filter(op => op.ownerId === user?.id || op.ownerId === undefined).length : 0;
    } catch { return 0; }
  };
  const [legacyPending, setLegacyPending] = useState(legacyPendingCount);
  const [legacyRetrying, setLegacyRetrying] = useState(false);
  const retryLegacyWrites = async () => {
    setLegacyRetrying(true);
    try {
      const { firebaseSync } = await import("@/lib/offline-firebase-sync");
      await firebaseSync.forcSync();
    } catch {
      toast({ title: "Legacy sync unavailable", description: "Older pending changes are still preserved on this device.", variant: "destructive" });
    } finally {
      setLegacyPending(legacyPendingCount());
      setLegacyRetrying(false);
    }
  };

  // Password visibility
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  // State for dialogs
  const [isClassDialogOpen, setIsClassDialogOpen] = useState(false);
  const [isStudentDialogOpen, setIsStudentDialogOpen] = useState(false);
  const [isBatchUploadDialogOpen, setIsBatchUploadDialogOpen] = useState(false);
  const [batchUploadFile, setBatchUploadFile] = useState<File | null>(null);
  const [batchUploadResults, setBatchUploadResults] = useState<any>(null);
  const [isClassDetailsDialogOpen, setIsClassDetailsDialogOpen] = useState(false);
  const [classDetailsTab, setClassDetailsTab] = useState<"subjects" | "students" | "settings">("subjects");
  const [classStudentSearch, setClassStudentSearch] = useState("");
  const [isSubjectManagementDialogOpen, setIsSubjectManagementDialogOpen] = useState(false);
  const [isNewSubjectDialogOpen, setIsNewSubjectDialogOpen] = useState(false);
  const [selectedClassForDetails, setSelectedClassForDetails] = useState<Class | null>(null);
  const [editingClassSubjectId, setEditingClassSubjectId] = useState<string | null>(null);
  const [editingClassSubjectName, setEditingClassSubjectName] = useState("");

  // Form states
  const [className, setClassName] = useState("");
  const [classDescription, setClassDescription] = useState("");

  // Student form states
  const [studentFirstName, setStudentFirstName] = useState("");
  const [studentLastName, setStudentLastName] = useState("");
  const [studentEmail, setStudentEmail] = useState("");
  const [studentPassword, setStudentPassword] = useState("");
  const [studentId, setStudentId] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");

  // School selection for main admin
  const [selectedSchoolId, setSelectedSchoolId] = useState(user?.role === 'admin' ? schoolId || '' : user?.schoolId || '');
  const selectManagementView = (selection: string) => {
    const destination = schoolSelectionPath(selection, schools);
    if (user?.role === 'admin' && destination) navigate(preserveAdminPage(destination, pageSearch));
  };

  // URL-backed pages preserve direct links, refresh and browser history.
  const pageSearch = useSearch();
  const { activePage: activeTab, selectPage: setActiveTab } = useAdminPage();
  const activePageLabel = ADMIN_PAGES.find(page => page.id === activeTab)?.label || 'Dashboard';
  const financePageActive = activeTab === 'finance' && perm('tab_finance');
  const scoresPageActive = activeTab === 'scores' && perm('tab_scores');
  const needsSchoolStudents = activeTab === 'overview' || activeTab === 'students'
    || activeTab === 'users' || activeTab === 'reports';

  // Student editing states
  const [isEditStudentDialogOpen, setIsEditStudentDialogOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentWithDetails | null>(null);
  const [markStudentReturning, setMarkStudentReturning] = useState(false);
  
  // Class deletion states
  const [isDeleteClassDialogOpen, setIsDeleteClassDialogOpen] = useState(false);
  const [selectedClassForDeletion, setSelectedClassForDeletion] = useState<Class & { school: SchoolType } | null>(null);
  
  // Student deletion states
  const [isDeleteStudentDialogOpen, setIsDeleteStudentDialogOpen] = useState(false);
  const [selectedStudentForDeletion, setSelectedStudentForDeletion] = useState<StudentWithDetails | null>(null);
  const [studentEditForm, setStudentEditForm] = useState({
    firstName: "",
    lastName: "",
    middleName: "",
    email: "",
    classId: "",
    dateOfBirth: "",
    gender: "",
    profileImage: "",
    parentWhatsApp: "",
    address: "",
    newPassword: "",
    isActive: true,
    discount: ""
  });
  
  // Profile image upload states
  const [isUploadingProfileImage, setIsUploadingProfileImage] = useState(false);
  const [profileImagePreview, setProfileImagePreview] = useState<string>("");

  // Logo upload states
  const [isLogoUploadDialogOpen, setIsLogoUploadDialogOpen] = useState(false);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string>("");

  // Principal signature upload states
  const [isSignatureUploadDialogOpen, setIsSignatureUploadDialogOpen] = useState(false);
  const [signatureFile, setSignatureFile] = useState<File | null>(null);
  const [signaturePreview, setSignaturePreview] = useState<string>("");
  const [selectedSchoolForSignature, setSelectedSchoolForSignature] = useState<string>("");

  // Export dialog states
  const [isExportDialogOpen, setIsExportDialogOpen] = useState(false);
  const [selectedExportClass, setSelectedExportClass] = useState("");

  // New subject creation states
  const [newSubjectName, setNewSubjectName] = useState("");
  const [newSubjectCode, setNewSubjectCode] = useState("");
  const [newSubjectDescription, setNewSubjectDescription] = useState("");

  // Subject inline editing states
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editingSubjectName, setEditingSubjectName] = useState("");

  // Report generation and promotion states
  const [isReportDialogOpen, setIsReportDialogOpen] = useState(false);
  const [selectedStudentForReport, setSelectedStudentForReport] = useState<any>(null);
  const [nextTermResumptionDate, setNextTermResumptionDate] = useState("");
  const [reportTerm, setReportTerm] = useState("");
  const [reportSession, setReportSession] = useState("");
  const [isPromotionDialogOpen, setIsPromotionDialogOpen] = useState(false);
  const [studentsToPromote, setStudentsToPromote] = useState<string[]>([]);
  const [deactivationSelection, setDeactivationSelection] = useState<{ classId: string; students: StudentWithDetails[] } | null>(null);
  const [selectedStudentsForClassChange, setSelectedStudentsForClassChange] = useState<Set<string>>(new Set());
  const [studentSearchQuery, setStudentSearchQuery] = useState("");
  const [showInactiveStudents, setShowInactiveStudents] = useState(false);
  const [showInactiveInScores, setShowInactiveInScores] = useState(false);
  const [isChangeClassDialogOpen, setIsChangeClassDialogOpen] = useState(false);
  const [targetClassForChange, setTargetClassForChange] = useState("");
  const [carryScoresOnChange, setCarryScoresOnChange] = useState(false);

  // User Management states
  const [isCreateSubAdminDialogOpen, setIsCreateSubAdminDialogOpen] = useState(false);
  const [isCreateMainAdminDialogOpen, setIsCreateMainAdminDialogOpen] = useState(false);
  const [isUserProfileDialogOpen, setIsUserProfileDialogOpen] = useState(false);
  const [selectedUserForProfile, setSelectedUserForProfile] = useState<User | null>(null);
  const [isEditUserDialogOpen, setIsEditUserDialogOpen] = useState(false);
  const [selectedUserForEdit, setSelectedUserForEdit] = useState<User | null>(null);
  const [isManageAccessDialogOpen, setIsManageAccessDialogOpen] = useState(false);
  const [selectedUserForAccess, setSelectedUserForAccess] = useState<User | null>(null);
  const [pendingPermissions, setPendingPermissions] = useState<string[]>([]);
  
  // User form states
  const [adminFirstName, setAdminFirstName] = useState("");
  const [adminLastName, setAdminLastName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [selectedSchoolForAdmin, setSelectedSchoolForAdmin] = useState("");
  
  // Edit user form states
  const [editFirstName, setEditFirstName] = useState("");
  const [editLastName, setEditLastName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState("");
  const [editSchoolId, setEditSchoolId] = useState("");
  const [editIsActive, setEditIsActive] = useState(true);
  const [editPassword, setEditPassword] = useState("");
  const [editConfirmPassword, setEditConfirmPassword] = useState("");
  const [editChangePassword, setEditChangePassword] = useState(false);
  
  // User management password visibility
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [showEditConfirmPassword, setShowEditConfirmPassword] = useState(false);

  // Name-change approval state (Task #234)
  const [nameChangeReviewNotes, setNameChangeReviewNotes] = useState<Record<string, string>>({});
  const [nameChangeReviewingId, setNameChangeReviewingId] = useState<string | null>(null);

  // Fee type management states
  const [isFeeTypeDialogOpen, setIsFeeTypeDialogOpen] = useState(false);
  const [isEditFeeTypeDialogOpen, setIsEditFeeTypeDialogOpen] = useState(false);
  const [editingFeeType, setEditingFeeType] = useState<FeeType | null>(null);
  const [editFeeTypeName, setEditFeeTypeName] = useState("");
  const [editFeeTypeAmount, setEditFeeTypeAmount] = useState("");
  const [editFeeTypeCategory, setEditFeeTypeCategory] = useState("");
  const [editFeeTypeDescription, setEditFeeTypeDescription] = useState("");
  const [isDeleteFeeTypeDialogOpen, setIsDeleteFeeTypeDialogOpen] = useState(false);
  const [feeTypeToDelete, setFeeTypeToDelete] = useState<FeeType | null>(null);
  const [isAssignFeeDialogOpen, setIsAssignFeeDialogOpen] = useState(false);
  const [feeTypeAssignClassIds, setFeeTypeAssignClassIds] = useState<string[]>([]);
  const [isTuitionMode, setIsTuitionMode] = useState(false);
  const [tuitionClassAmountsMap, setTuitionClassAmountsMap] = useState<Record<string, string>>({});
  const [editTuitionClassAmountsMap, setEditTuitionClassAmountsMap] = useState<Record<string, string>>({});
  // Typed-rate state: when true, separate New / Returning columns are shown.
  const [editTuitionUseTypedRates, setEditTuitionUseTypedRates] = useState<boolean>(false);
  const [editTuitionNewAmountsMap, setEditTuitionNewAmountsMap] = useState<Record<string, string>>({});
  const [editTuitionReturningAmountsMap, setEditTuitionReturningAmountsMap] = useState<Record<string, string>>({});
  // True when the scoped view is showing values inherited from globals
  // because no scoped rows exist yet (per-row "Inherited from global" hint).
  const [editScopeIsInherited, setEditScopeIsInherited] = useState<boolean>(false);
  // Class IDs whose value was prefilled from the global default in the
  // current scoped view (used for per-row inheritance hint until the user edits).
  const [editInheritedClassIds, setEditInheritedClassIds] = useState<Set<string>>(new Set());
  // Scope (term/session) for tuition setup. Empty string = "All" (global, NULL in DB).
  const [tuitionScopeTerm, setTuitionScopeTerm] = useState<string>("");
  const [tuitionScopeSession, setTuitionScopeSession] = useState<string>("");
  const [editTuitionScopeTerm, setEditTuitionScopeTerm] = useState<string>("");
  const [editTuitionScopeSession, setEditTuitionScopeSession] = useState<string>("");
  const [historicalRateVerified, setHistoricalRateVerified] = useState(false);
  const [historicalRateReason, setHistoricalRateReason] = useState('');
  const [loadedRateScope, setLoadedRateScope] = useState<string | null>(null);
  const [rateScopeError, setRateScopeError] = useState('');
  const [assignFeeClassIds, setAssignFeeClassIds] = useState<string[]>([]);
  const [isClassTuitionDialogOpen, setIsClassTuitionDialogOpen] = useState(false);
  const [selectedFinanceTerm, setSelectedFinanceTerm] = useState("");
  const [selectedFinanceSession, setSelectedFinanceSession] = useState("");
  const [showFinanceDetails, setShowFinanceDetails] = useState(true);
  const [financeSection, setFinanceSection] = useState<"overview" | "fees" | "payments" | "ledger" | "reconciliation">("overview");
  const [feeFilter, setFeeFilter] = useState("all"); // all, paid, pending, overdue

  // Fee type form
  const feeTypeForm = useForm<FeeTypeForm>({
    resolver: zodResolver(insertFeeTypeSchema),
    defaultValues: {
      name: "",
      amount: "",
      category: "",
      description: "",
      isActive: true,
    },
  });

  const assignFeeForm = useForm<Pick<AssignFeeForm, 'feeTypeId' | 'term' | 'session'>>({
    resolver: zodResolver(assignFeeSchema.pick({ feeTypeId: true, term: true, session: true })),
    defaultValues: {
      feeTypeId: "",
      term: "",
      session: "",
    },
  });

  // Queries - Move queries to the top to avoid initialization issues
  const { data: schools = [] } = useQuery<SchoolType[]>({
    queryKey: ['/api/admin/schools'],
    enabled: user?.role === 'admin'
  });

  const { data: academicInfo } = useQuery<{
    currentSession: string | null;
    currentTerm: string | null;
  }>({
    queryKey: selectedSchoolId ? ['/api/current-academic-info', selectedSchoolId] : ['/api/current-academic-info'],
    queryFn: () => apiRequest(selectedSchoolId ? `/api/current-academic-info?schoolId=${selectedSchoolId}` : '/api/current-academic-info'),
  });

  // Fetch academic sessions for dropdown
  const { data: academicSessions = [] } = useQuery<{ id: string; sessionYear: string; isActive: boolean }[]>({
    queryKey: ['/api/admin/academic-sessions'],
  });

  // Fetch academic terms
  const { data: academicTerms = [] } = useQuery<{ id: string; termName: string; sessionId: string; isActive: boolean }[]>({
    queryKey: ['/api/admin/academic-terms'],
  });

  // Sync Settings form with actual academic calendar
  useEffect(() => {
    if (academicInfo?.currentTerm) {
      setGlobalTerm(academicInfo.currentTerm);
    }
    if (academicInfo?.currentSession) {
      setGlobalSession(academicInfo.currentSession);
    }
  }, [academicInfo]);

  // Sync scores term and session with actual academic calendar
  useEffect(() => {
    if (academicInfo?.currentTerm) {
      setScoresTerm(academicInfo.currentTerm);
    }
    if (academicInfo?.currentSession) {
      setScoresSession(academicInfo.currentSession);
    }
  }, [academicInfo]);

  // Sync finance term and session with actual academic calendar (also re-sync on school change)
  useEffect(() => {
    if (academicInfo?.currentTerm) {
      setSelectedFinanceTerm(academicInfo.currentTerm);
    }
    if (academicInfo?.currentSession) {
      setSelectedFinanceSession(academicInfo.currentSession);
    }
    if (academicInfo?.currentTerm) {
      assignFeeForm.setValue('term', assignFeeForm.getValues('term') || academicInfo.currentTerm);
    }
    if (academicInfo?.currentSession) {
      assignFeeForm.setValue('session', assignFeeForm.getValues('session') || academicInfo.currentSession);
    }
  }, [academicInfo]);

  const editScopeOrder = tuitionPeriodOrder({term:editTuitionScopeTerm,session:editTuitionScopeSession});
  const currentScopeOrder = tuitionPeriodOrder({term:academicInfo?.currentTerm,session:academicInfo?.currentSession});
  const editingHistoricalRate = editScopeOrder !== null && (currentScopeOrder === null || editScopeOrder < currentScopeOrder);
  const rateScopeKey = `${editingFeeType?.id}:${editTuitionScopeTerm}:${editTuitionScopeSession}`;
  useEffect(() => { setHistoricalRateVerified(false); setHistoricalRateReason(''); }, [isEditFeeTypeDialogOpen,editTuitionScopeTerm,editTuitionScopeSession]);

  const { data: financePeriods = [] } = useQuery<{term:string;session:string}[]>({
    queryKey:['/api/payments/finance-periods',selectedSchoolId],
    queryFn:() => apiRequest(`/api/payments/finance-periods?schoolId=${selectedSchoolId}`),
    enabled:!!selectedSchoolId && financePageActive,
  });
  const financeSessions = Array.from(new Set([...academicSessions.map(row => row.sessionYear),...financePeriods.map(row => row.session),...(academicInfo?.currentSession ? [academicInfo.currentSession] : [])])).sort().reverse();

  // When the tuition edit dialog's scope changes, refetch amounts for that
  // scope and prefill the editor (falling back to globals if the scope is empty).
  useEffect(() => {
    if (!isEditFeeTypeDialogOpen || !editingFeeType?.isTuition) { setLoadedRateScope(null); return; }
    setRateScopeError('');
    setLoadedRateScope(null);
    let cancelled = false;
    (async () => {
      try {
        const token = localStorage.getItem('auth_token');
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const params = new URLSearchParams();
        if (editTuitionScopeTerm) params.set('term', editTuitionScopeTerm);
        if (editTuitionScopeSession) params.set('session', editTuitionScopeSession);
        // Always fetch all rows for this fee type and partition locally so
        // we can correctly distinguish global rows from scoped ones.
        const allRes = await fetch(`/api/admin/tuition-amounts/${editingFeeType.id}`, { credentials: 'include', headers });
        if (!allRes.ok) throw new Error("Could not load saved tuition rates");
        const allRows: any[] = await allRes.json();
        const globals = allRows.filter((r: any) => r.term === null && r.session === null);
        const bothPicked = !!(editTuitionScopeTerm && editTuitionScopeSession);
        let rows: any[];
        let inherited = false;
        if (!bothPicked) {
          // "All terms / All sessions" view → show only true global rows.
          rows = globals;
        } else {
          const scoped = allRows.filter((r: any) => r.term === editTuitionScopeTerm && r.session === editTuitionScopeSession);
          // Prefill from globals when no scoped rows exist yet.
          inherited = !editingHistoricalRate && scoped.length === 0 && globals.length > 0;
          rows = scoped.length > 0 ? scoped : editingHistoricalRate ? [] : globals;
        }
        if (cancelled) return;
        // Determine if this scope has typed (per student-type) rows
        const hasTypedRows = rows.some((r: any) => r.studentType);
        const universalRows = rows.filter((r: any) => !r.studentType);
        const newRows = rows.filter((r: any) => r.studentType === 'new');
        const returningRows = rows.filter((r: any) => r.studentType === 'returning');

        const map: Record<string, string> = {};
        universalRows.forEach((ta: any) => { map[ta.classId] = ta.amount; });
        setEditTuitionClassAmountsMap(map);

        if (hasTypedRows) {
          setEditTuitionUseTypedRates(true);
          const newMap: Record<string, string> = {};
          newRows.forEach((ta: any) => { newMap[ta.classId] = ta.amount; });
          setEditTuitionNewAmountsMap(newMap);
          const retMap: Record<string, string> = {};
          returningRows.forEach((ta: any) => { retMap[ta.classId] = ta.amount; });
          setEditTuitionReturningAmountsMap(retMap);
        } else {
          setEditTuitionUseTypedRates(false);
          setEditTuitionNewAmountsMap({});
          setEditTuitionReturningAmountsMap({});
        }

        setLoadedRateScope(rateScopeKey);
        setEditScopeIsInherited(inherited);
        setEditInheritedClassIds(inherited ? new Set(Object.keys(map)) : new Set());
      } catch {
        if (!cancelled) setRateScopeError('Saved tuition rates could not be loaded. Close and reopen this editor to retry.');
      }
    })();
    return () => { cancelled = true; };
  }, [isEditFeeTypeDialogOpen, editingFeeType?.id, editingFeeType?.isTuition, editTuitionScopeTerm, editTuitionScopeSession, editingHistoricalRate]);

  // Scores management states
  const [scoresClassId, setScoresClassId] = useState("");
  const [scoresSubjectId, setScoresSubjectId] = useState("");
  const [scoresTerm, setScoresTerm] = useState("");
  const [scoresSession, setScoresSession] = useState("");

  // Rollback Promotions panel state
  const [rollbackOpen, setRollbackOpen] = useState(false);
  const [rollbackTerm, setRollbackTerm] = useState("");
  const [rollbackSession, setRollbackSession] = useState("");
  const [selectedRollbackIds, setSelectedRollbackIds] = useState<Set<string>>(new Set());
  const [noHistoryTargets, setNoHistoryTargets] = useState<Map<string, string>>(new Map());
  const [rollbackConfirmOpen, setRollbackConfirmOpen] = useState(false);

  type MismatchStudent = { id: string; studentId: string; firstName: string | null; middleName: string | null; lastName: string | null; currentClassId: string; currentClassName: string; resolvedClassId: string; resolvedClassName: string; status: string };
  type NoHistoryStudent = { id: string; studentId: string; firstName: string | null; middleName: string | null; lastName: string | null; currentClassId: string; currentClassName: string; status: string };

  const mismatchEnabled = rollbackOpen && !!selectedSchoolId && !!rollbackTerm && !!rollbackSession;
  const { data: mismatchData, isLoading: mismatchLoading } = useQuery<{ mismatched: MismatchStudent[]; noHistory: NoHistoryStudent[] }>({
    queryKey: ['/api/admin/students/promotion-mismatches', selectedSchoolId, rollbackTerm, rollbackSession],
    queryFn: () => {
      const params = new URLSearchParams({ schoolId: selectedSchoolId, term: rollbackTerm, session: rollbackSession });
      return apiRequest(`/api/admin/students/promotion-mismatches?${params.toString()}`);
    },
    enabled: mismatchEnabled,
    staleTime: 0,
  });

  const rollbackMutation = useMutation({
    mutationFn: (moves: { studentId: string; targetClassId: string }[]) =>
      apiRequest('/api/admin/students/rollback-class', { method: 'POST', body: { moves } }),
    onSuccess: (data: any) => {
      toast({ title: 'Done', description: data?.message || 'Students moved back successfully' });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students/graduated'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students/promotion-mismatches'] });
      setSelectedRollbackIds(new Set());
      setNoHistoryTargets(new Map());
      setRollbackConfirmOpen(false);
    },
    onError: () => {
      toast({ title: 'Error', description: 'Failed to move students back', variant: 'destructive' });
    },
  });
  const [scoreInputs, setScoreInputs] = useState<{[key: string]: {firstCA: string, secondCA: string, exam: string}}>({});
  
  // Class-based student viewing
  const [selectedClassForStudents, setSelectedClassForStudents] = useState("");
  
  // Batch upload class selection (separate from students tab filter)
  const [selectedBatchUploadClassId, setSelectedBatchUploadClassId] = useState("");
  
  // Multi-step student creation form
  const [currentStep, setCurrentStep] = useState(1);
  const [studentCreationForm, setStudentCreationForm] = useState({
    firstName: "",
    lastName: "",
    middleName: "",
    email: "",
    password: "",
    studentId: "",
    classId: "",
    dateOfBirth: "",
    gender: "",
    profileImage: "",
    parentWhatsApp: "",
    address: "",
    studentType: "new" as "new" | "returning",
  });
  const [studentFormErrors, setStudentFormErrors] = useState<{[key: string]: string}>({});
  
  // Universal settings management
  const [isSettingsDialogOpen, setIsSettingsDialogOpen] = useState(false);
  const [isAdvanceTermDialogOpen, setIsAdvanceTermDialogOpen] = useState(false);
  const [schoolToAdvanceTerm, setSchoolToAdvanceTerm] = useState<any | null>(null);
  const [globalTerm, setGlobalTerm] = useState("");
  const [globalSession, setGlobalSession] = useState("");
  

  
  // Subject assignment to classes
  const [isAssignSubjectDialogOpen, setIsAssignSubjectDialogOpen] = useState(false);
  const [selectedClassForSubject, setSelectedClassForSubject] = useState("");
  const [selectedSubjectToAssign, setSelectedSubjectToAssign] = useState("");

  // Single-word validation function
  const validateSingleWord = (value: string) => {
    if (!value) return "";
    if (value.includes(' ')) return 'Only single words are allowed (no spaces)';
    return "";
  };

  const handleStudentFormChange = (field: string, value: string) => {
    const nameFields = ['firstName', 'lastName', 'middleName'];
    const processedValue = nameFields.includes(field) ? value.toUpperCase() : value;

    setStudentCreationForm(prev => ({
      ...prev,
      [field]: processedValue
    }));

    // Validate single-word fields in real-time
    if (nameFields.includes(field)) {
      const error = validateSingleWord(processedValue);
      setStudentFormErrors(prev => ({
        ...prev,
        [field]: error
      }));
    }
  };

  // Multi-step form validation (3 steps now)
  const isStep1Valid = () => {
    const { firstName, lastName, classId } = studentCreationForm;
    const hasErrors = studentFormErrors.firstName || studentFormErrors.lastName || studentFormErrors.middleName;
    return firstName && lastName && classId && !hasErrors;
  };

  const isStep2Valid = () => {
    const { gender, parentWhatsApp } = studentCreationForm;
    return gender && parentWhatsApp; // Email and password are not required
  };

  const isStep3Valid = () => {
    return true; // Step 3 is all optional fields
  };

  const isStudentFormValid = () => {
    return isStep1Valid() && isStep2Valid();
  };

  // Multi-step navigation (3 steps now)
  const nextStep = () => {
    if (currentStep < 3) {
      setCurrentStep(currentStep + 1);
    }
  };

  const prevStep = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    }
  };

  const resetFormToStep1 = () => {
    setCurrentStep(1);
    setStudentCreationForm({
      firstName: "",
      lastName: "",
      middleName: "",
      email: "",
      password: "",
      studentId: "",
      classId: "",
      dateOfBirth: "",
      gender: "",
      profileImage: "",
      parentWhatsApp: "",
      address: "",
      studentType: "new" as "new" | "returning",
    });
    setStudentFormErrors({});
  };

  // Set initial school for sub-admin or first school for main admin
  useEffect(() => {
    if (user?.role === 'sub-admin' && user.schoolId) {
      setSelectedSchoolId(user.schoolId);
    }
  }, [user]);

  // Don't auto-select school for admin - let them choose manually

  // Restore old pending Firebase writes only if they exist; do not start a
  // second backend connection on an ordinary dashboard visit.
  useEffect(() => {
    if (!user?.id) return;
    const pending = legacyPendingCount();
    setLegacyPending(pending);
    if (pending && navigator.onLine) void retryLegacyWrites();
  }, [user?.id]);

  // Retain optimistic student reconciliation; the shared portal banner
  // is the sole HTTP connectivity and pending-write indicator.
  useEffect(() => {
    const removeSyncListener = addSyncListener((status) => {
      if (status.studentsChanged) {
        setOfflineStudents(getOfflineStudents());
        queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      }
      // Surface dropped (retry-budget-exhausted) student replays as Failed
      // rows with Retry/Discard so nothing silently stays in Pending Sync.
      const droppedStudentOps = (status.droppedOps ?? []).filter(o => o.type === 'create-student');
      if (droppedStudentOps.length > 0) {
        setExtraPendingStudents(prev => {
          const additions = droppedStudentOps.map(o => {
            const body: any = o.body ?? {};
            return {
              offlineId: `FAILED-${o.queueOperationId || o.clientRequestId || Date.now()}`,
              firstName: body.firstName || '',
              middleName: body.middleName || '',
              lastName: body.lastName || '',
              classId: body.classId || '',
              __status: 'failed' as const,
              __error: 'Sync failed after multiple retries',
              __body: body,
            };
          });
          return [...prev, ...additions];
        });
        toast({
          title: 'Student sync failed',
          description: `${droppedStudentOps.length} student record(s) could not sync. Use Retry or Discard.`,
          variant: 'destructive',
        });
      }
    });

    return () => {
      removeSyncListener();
    };
  }, []);

  // School-aware queries  
  const { data: classes = [], isError: classesError, refetch: retryClasses, isFetching: fetchingClasses } = useQuery<Class[]>({ 
    queryKey: ['/api/admin/classes', selectedSchoolId],
    queryFn: () => apiRequest(schoolQueryUrl('/api/admin/classes', selectedSchoolId)),
    enabled: !!selectedSchoolId || user?.role === 'sub-admin'
  });

  const { data: subjects = [] } = useQuery<Subject[]>({
    queryKey: ['/api/admin/subjects'],
    enabled: activeTab === 'overview' || activeTab === 'subjects' || activeTab === 'scores'
      || activeTab === 'reports' || isSubjectManagementDialogOpen || isClassDetailsDialogOpen || isNewSubjectDialogOpen,
  });
  const { data: allStudents = [], isSuccess: studentsLoaded, isPending: studentsPending, isError: studentsError, refetch: retryStudents, isFetching: fetchingStudents } = useQuery<StudentWithDetails[]>({ 
    queryKey: ['/api/admin/students', selectedSchoolId],
    queryFn: () => apiRequest(schoolQueryUrl('/api/admin/students', selectedSchoolId)),
    enabled: needsSchoolStudents && !!selectedSchoolId
  });

  // Name-change approval queue (Task #234) — Main Admin only; drives the badge + review panel
  const { data: nameChangeRequests = [], refetch: refetchNameChangeRequests } = useQuery<any[]>({
    queryKey: ['/api/admin/name-change-requests', 'pending', selectedSchoolId],
    queryFn: () => {
      const params = new URLSearchParams({ status: 'pending' });
      if (user?.role === 'admin' && selectedSchoolId) params.set('schoolId', selectedSchoolId);
      return apiRequest(`/api/admin/name-change-requests?${params}`);
    },
    enabled: activeTab === 'students' && user?.role === 'admin' && perm('tab_students'),
    refetchInterval: 30000, // poll every 30 s for new requests
  });
  const pendingNameChangeCount = nameChangeRequests.length;

  // User Management queries
  const { data: adminUsers = [] } = useQuery<User[]>({
    queryKey: ['/api/admin/users?adminOnly=true'],
    enabled: activeTab === 'users' && perm('tab_users')
  });

  const { data: inactiveStudents = [], isLoading: inactiveStudentsLoading } = useQuery<StudentWithDetails[]>({
    queryKey: ['/api/admin/students/inactive', selectedSchoolId],
    queryFn: () => apiRequest(selectedSchoolId ? `/api/admin/students/inactive?schoolId=${selectedSchoolId}` : '/api/admin/students/inactive'),
    enabled: perm('students_view_withdrawn') && (activeTab === 'users' || (activeTab === 'students' && showInactiveStudents))
  });

  // Graduated & withdrawn students — gated by their own granular permissions
  const { data: graduatedStudents = [], isLoading: graduatedStudentsLoading } = useQuery<StudentWithDetails[]>({
    queryKey: ['/api/admin/students/graduated', selectedSchoolId],
    queryFn: () => apiRequest(selectedSchoolId ? `/api/admin/students/graduated?schoolId=${selectedSchoolId}` : '/api/admin/students/graduated'),
    enabled: activeTab === 'students' && perm('students_view_graduated')
  });

  const { data: withdrawnStudents = [], isLoading: withdrawnStudentsLoading } = useQuery<StudentWithDetails[]>({
    queryKey: ['/api/admin/students/withdrawn', selectedSchoolId],
    queryFn: () => apiRequest(selectedSchoolId ? `/api/admin/students/withdrawn?schoolId=${selectedSchoolId}` : '/api/admin/students/withdrawn'),
    enabled: activeTab === 'students' && perm('students_view_withdrawn')
  });

  const groupStudentsBySessionTerm = (list: StudentWithDetails[]) => {
    const groups = new Map<string, StudentWithDetails[]>();
    for (const student of list) {
      const key = (student as any).statusSession && (student as any).statusTerm
        ? `${(student as any).statusSession} – ${(student as any).statusTerm}`
        : 'Unspecified';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(student);
    }
    return Array.from(groups.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  };

  const deactivateStudentsMutation = useMutation({
    mutationFn: (selection: { classId: string; students: StudentWithDetails[] }) => apiRequest('/api/admin/students/deactivate-batch', {
      method: 'POST', body: { classId: selection.classId, studentIds: selection.students.map(s => s.id) }
    }),
    onSuccess: (result: { deactivatedCount: number }) => {
      toast({ title: 'Students deactivated', description: `${result.deactivatedCount} student account(s) disabled. Records have been kept.` });
      setDeactivationSelection(null);
      setSelectedStudentsForClassChange(new Set());
      ['/api/admin/students', '/api/admin/classes', '/api/admin/students/inactive', '/api/admin/financial-summary', '/api/payments/ledger'].forEach(key => queryClient.invalidateQueries({ queryKey: [key] }));
    },
    onError: (error: Error) => toast({ title: 'Could not deactivate students', description: error.message, variant: 'destructive' }),
  });

  const withdrawStudentsMutation = useMutation({
    mutationFn: async (studentIds: string[]) => {
      return apiRequest('/api/admin/withdraw-students', {
        method: 'POST',
        body: { studentIds }
      });
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Student marked as withdrawn" });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students/inactive'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students/withdrawn'] });
      queryClient.invalidateQueries({ queryKey: ['/api/payments/ledger'] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to mark student as withdrawn", variant: "destructive" });
    }
  });

  // Helper functions for user management
  const getRoleBadgeColor = (role: string) => {
    switch (role) {
      case 'admin': return 'bg-blue-600';
      case 'sub-admin': return 'bg-purple-600';
      default: return 'bg-gray-600';
    }
  };

  const getSchoolName = (schoolId: string) => {
    const school = schools.find(s => s.id === schoolId);
    return school?.name || 'Unknown School';
  };
  
  // Class subjects query for selected class in details dialog
  const { data: selectedClassSubjects = [] } = useQuery<Subject[]>({ 
    queryKey: ['/api/admin/classes', selectedClassForDetails?.id, 'subjects'],
    queryFn: () => apiRequest(`/api/admin/classes/${selectedClassForDetails?.id}/subjects`),
    enabled: isClassDetailsDialogOpen && classDetailsTab === "subjects" && !!selectedClassForDetails?.id 
  });

  // Subject registration belongs to Class Details, not score entry or reports.
  const [openSubjectRegisterKey, setOpenSubjectRegisterKey] = useState("");
  const registerClassId = selectedClassForDetails?.id || "";
  const registerSchoolId = selectedClassForDetails?.schoolId;
  const seniorRegisterClass = !!selectedClassForDetails && (
    /-SS[23]$/i.test(selectedClassForDetails.id) ||
    /S\.?S\.?S?\.?\s*[23]\b/i.test(selectedClassForDetails.name)
  );
  const subjectRegisterAvailable = isClassDetailsDialogOpen && classDetailsTab === "subjects" &&
    seniorRegisterClass && perm('tab_reports');
  const registerAcademicInfo = useQuery<{ currentSession: string | null; currentTerm: string | null }>({
    queryKey: ['/api/current-academic-info', registerSchoolId],
    queryFn: () => apiRequest(`/api/current-academic-info?schoolId=${encodeURIComponent(registerSchoolId || "")}`),
    enabled: subjectRegisterAvailable && !!registerSchoolId,
  });
  // The existing registration API uses current class membership, not a historical roster.
  // Use the selected school's current session; never guess or use the Scores filter.
  const registerSession = registerAcademicInfo.data?.currentSession || "";
  const subjectRegisterKey = JSON.stringify([registerClassId, registerSession]);
  const subjectRegisterOpen = subjectRegisterAvailable && !!registerSession &&
    openSubjectRegisterKey === subjectRegisterKey;
  const subjectRegisterStudentsQuery = useQuery<StudentWithDetails[]>({
    queryKey: [`/api/admin/students/class/${registerClassId}`],
    queryFn: () => apiRequest(`/api/admin/students/class/${registerClassId}`),
    enabled: subjectRegisterOpen,
  });
  useEffect(() => {
    if (!subjectRegisterAvailable) setOpenSubjectRegisterKey("");
  }, [subjectRegisterAvailable]);

  // Class subjects query for scores
  const { data: classSubjects = [], isError: classSubjectsError, refetch: retryClassSubjects, isFetching: fetchingClassSubjects } = useQuery<(Subject & { isOptional?: boolean })[]>({
    queryKey: ['/api/admin/classes', scoresClassId, scoresSession, 'score-subjects'],
    queryFn: () => apiRequest(`/api/admin/classes/${scoresClassId}/subjects?session=${encodeURIComponent(scoresSession)}`),
    enabled: scoresPageActive && !!scoresClassId && !!scoresSession
  });
  // One class-wide percentage across ALL subjects, independent of the
  // currently selected subject. The server counts saved student-subject records
  // against the eligible student list for each mandatory/optional subject.
  type ClassScoreProgress = {
    classId: string;
    term: string;
    session: string;
    historical: boolean;
    studentCount: number;
    subjectCount: number;
    expectedRecords: number;
    savedRecords: number;
    percent: number;
    subjects: Array<{ subjectId: string; percent: number; expectedRecords: number; savedRecords: number }>;
  };
  const { data: classScoreProgress, isLoading: isClassScoreProgressLoading, isError: classScoreProgressError } =
    useQuery<ClassScoreProgress>({
      queryKey: ['/api/admin/score-entry/class-progress', scoresClassId, scoresTerm, scoresSession],
      queryFn: () => apiRequest(`/api/admin/score-entry/class-progress?classId=${encodeURIComponent(scoresClassId)}&term=${encodeURIComponent(scoresTerm)}&session=${encodeURIComponent(scoresSession)}`),
      enabled: !!scoresClassId && !!scoresTerm && !!scoresSession && activeTab === 'scores',
      refetchInterval: 15000, // Include records saved by another teacher/admin.
      refetchOnWindowFocus: true,
    });
  // Reuse the server's existing subject breakdown: no extra per-subject
  // requests or separate completion calculation.
  const subjectPickerProgress = new Map(
    (classScoreProgress?.subjects ?? []).map(subject => [subject.subjectId, subject]),
  );
  const subjectProgressLabel = (subjectId: string) => {
    if (classScoreProgressError) return "—";
    const progress = subjectPickerProgress.get(subjectId);
    if (!progress) return isClassScoreProgressLoading ? "…" : "—";
    return progress.expectedRecords > 0 ? `${progress.percent}%` : "N/A";
  };
  // Percentages for every class in the Scores dropdown use the same
  // backend calculation as the green bar for the selected class.
  type ClassPickerProgressResponse = {
    classes: Array<{ classId: string; percent: number; expectedRecords: number }>;
  };
  const { data: classPickerProgress, isLoading: classPickerProgressLoading } =
    useQuery<ClassPickerProgressResponse>({
      queryKey: ['/api/admin/score-entry/classes-progress', selectedSchoolId || user?.schoolId, scoresTerm, scoresSession],
      queryFn: () => {
        const params = new URLSearchParams({
          term: scoresTerm,
          session: scoresSession,
          schoolId: selectedSchoolId || user?.schoolId || '',
        });
        return apiRequest(`/api/admin/score-entry/classes-progress?${params}`);
      },
      enabled: !!scoresTerm && !!scoresSession && !!(selectedSchoolId || user?.schoolId) && activeTab === 'scores',
      refetchInterval: 60000,
      refetchOnWindowFocus: true,
    });
  const classPickerPercentages = new Map<string, number>(
    (classPickerProgress?.classes ?? []).map(item => [item.classId, item.percent]),
  );

  type ScoreEntryRosterResponse = {
    isOptional: boolean;
    registeredStudentIds: string[];
    needsRegistrationIds: string[];
  };
  const { data: scoreEntryRoster, isLoading: isScoreRosterLoading, isError: scoreRosterError, refetch: retryScoreRoster, isFetching: fetchingScoreRoster } =
    useQuery<ScoreEntryRosterResponse>({
      queryKey: ['/api/admin/score-entry/roster', scoresClassId, scoresSubjectId, scoresSession],
      queryFn: () => apiRequest(`/api/admin/score-entry/roster?classId=${encodeURIComponent(scoresClassId)}&subjectId=${encodeURIComponent(scoresSubjectId)}&session=${encodeURIComponent(scoresSession)}`),
      enabled: scoresPageActive && !!scoresClassId && !!scoresSubjectId && !!scoresSession,
    });

  // Per-school academic info for the advance-term confirmation dialog
  const { data: advanceTermSchoolInfo } = useQuery<any>({
    queryKey: ['/api/current-academic-info', schoolToAdvanceTerm?.id],
    queryFn: () => apiRequest(`/api/current-academic-info?schoolId=${schoolToAdvanceTerm?.id}`),
    enabled: !!schoolToAdvanceTerm && isAdvanceTermDialogOpen
  });

  // Class assessments query - MUST include term and session to prevent data loss when saving
  const { data: classAssessments = [], isLoading: isLoadingAssessments, isError: assessmentsError, refetch: retryAssessments, isFetching: fetchingAssessments } = useQuery<any[]>({ 
    queryKey: ['/api/admin/assessments', scoresClassId, scoresSubjectId, scoresTerm, scoresSession],
    queryFn: () => apiRequest(`/api/admin/assessments?classId=${scoresClassId}&subjectId=${scoresSubjectId}&term=${scoresTerm}&session=${scoresSession}`),
    enabled: scoresPageActive && !!scoresClassId && !!scoresSubjectId && !!scoresTerm && !!scoresSession
  });

  // FIX (Bug B): Derive the school from the selected scores class — NOT from the
  // top-level selectedSchoolId which can be null when a main admin hasn't filtered
  // to a specific school. Without this, isHistoricalScores would compare against the
  // wrong school's current session and incorrectly show current students instead of
  // the historical roster.
  const scoresClassSchoolId = (classes as any[]).find((c: any) => c.id === scoresClassId)?.schoolId as string | undefined;
  const { data: scoresAcademicInfo } = useQuery<{ currentSession: string | null; currentTerm: string | null }>({
    queryKey: ['/api/current-academic-info', scoresClassSchoolId],
    queryFn: () => apiRequest(`/api/current-academic-info?schoolId=${scoresClassSchoolId}`),
    enabled: scoresPageActive && !!scoresClassSchoolId
  });

  // Prefer scoresAcademicInfo (class-school-specific) over the top-level academicInfo
  // so the historical detection is always against the correct school's active term/session.
  const _scoresInfoForComparison = scoresAcademicInfo ?? academicInfo;
  const isHistoricalScores = !!(scoresTerm && scoresSession && _scoresInfoForComparison &&
    (scoresTerm !== _scoresInfoForComparison.currentTerm || scoresSession !== _scoresInfoForComparison.currentSession));

  // Fetch students who had assessments in the selected historical class+term+session
  const { data: historicalScoresStudents = [], isSuccess: historicalStudentsLoaded, isPending: historicalStudentsPending, isError: historicalStudentsError, refetch: retryHistoricalStudents } = useQuery<StudentWithDetails[]>({
    queryKey: ['/api/admin/students/historical-by-class', scoresClassId, scoresTerm, scoresSession],
    queryFn: () => apiRequest(`/api/admin/students/historical-by-class?classId=${scoresClassId}&term=${encodeURIComponent(scoresTerm)}&session=${encodeURIComponent(scoresSession)}`),
    enabled: scoresPageActive && isHistoricalScores && !!scoresClassId && !!scoresTerm && !!scoresSession
  });

  // Fetch the next class from the server for the report card being generated.
  // Server is DB-authoritative: uses the complete, correctly-ordered class list for the
  // student's school regardless of which school is selected in the top-level selector.
  const { data: serverNextClassInfo } = useQuery<{ nextClass: string | null; nextClassId: string | null; isGraduation: boolean }>({
    queryKey: ['/api/admin/classes', selectedStudentForReport?.classId, 'next-class'],
    queryFn: () => apiRequest(`/api/admin/classes/${selectedStudentForReport?.classId}/next-class`),
    enabled: !!selectedStudentForReport?.classId,
  });
  // Falls back to the local getNextClass helper while the server response is in-flight or on error.
  const resolvedReportNextClass: { nextClass: string | null; nextClassId: string | null; isGraduation: boolean } =
    serverNextClassInfo ??
    (selectedStudentForReport?.class
      ? getNextClass(selectedStudentForReport.class)
      : { nextClass: null, nextClassId: null, isGraduation: false });

  // Use the existing score-authorized class roster endpoint. The score page
  // must not depend on the full-school Students tab being loaded or permitted.
  const currentScoreRoster = useQuery<StudentWithDetails[]>({
    queryKey: ['/api/admin/students', 'by-class', scoresClassId],
    queryFn: () => apiRequest(`/api/admin/students/by-class/${encodeURIComponent(scoresClassId)}`),
    enabled: scoresPageActive && !!scoresClassId && !isHistoricalScores,
  });
  const scoreStudentsLoaded = isHistoricalScores ? historicalStudentsLoaded : currentScoreRoster.isSuccess;
  const scoreStudentsPending = isHistoricalScores ? historicalStudentsPending : currentScoreRoster.isPending;
  const scoreStudentsError = isHistoricalScores ? historicalStudentsError : currentScoreRoster.isError;

  // For current session: all active students currently in the class.
  // For historical sessions: students who actually had assessments in that class+session.
  const studentsForScores: StudentWithDetails[] = isHistoricalScores
    ? (showInactiveInScores
        ? historicalScoresStudents
        : historicalScoresStudents.filter(s => s.user?.isActive !== false))
    : (currentScoreRoster.data ?? []);
  // The score sheet is subject-scoped: only registered students appear for
  // SS2/SS3 optional subjects. Mandatory subjects keep the normal class roster.
  const scoreSheetStudents: StudentWithDetails[] = scoreEntryRoster?.isOptional
    ? studentsForScores.filter(st => scoreEntryRoster.registeredStudentIds.includes(st.id))
    : studentsForScores;
  const unregisteredSubjectScores = scoreEntryRoster?.isOptional
    ? classAssessments.filter(a =>
        !scoreEntryRoster.registeredStudentIds.includes(a.studentId) &&
        [a.firstCA, a.secondCA, a.exam].some((v: number | null) => Number(v ?? 0) > 0)
      ) : [];
  const hiddenInactiveScoresCount = isHistoricalScores && !showInactiveInScores
    ? historicalScoresStudents.filter(s => s.user?.isActive === false).length
    : 0;

  // Students tab roster: active students, plus inactive ones when the toggle is on.
  // Deduped by id in case both lists briefly overlap while queries refresh.
  const studentsForClassTab: StudentWithDetails[] = showInactiveStudents
    ? Array.from(new Map([...allStudents, ...inactiveStudents].map(s => [s.id, s])).values())
    : allStudents;

  const matchesStudentSearch = (student: StudentWithDetails) => {
    const search = studentSearchQuery.trim().toLowerCase();
    if (!search) return true;
    const fullName = [student.user?.firstName, student.user?.middleName, student.user?.lastName]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return fullName.includes(search) || student.studentId.toLowerCase().includes(search);
  };

  const matchesPendingStudentSearch = (student: { firstName: string; middleName?: string | null; lastName: string }) => {
    const search = studentSearchQuery.trim().toLowerCase();
    if (!search) return true;
    return [student.firstName, student.middleName, student.lastName]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(search);
  };

  const selectedClassStudents = selectedClassForStudents
    ? studentsForClassTab
      .filter(student => student.classId === selectedClassForStudents)
      .sort((a, b) => a.studentId.localeCompare(b.studentId))
    : [];
  const displayedClassStudents = selectedClassStudents.filter(matchesStudentSearch);
  // Global search uses the already loaded, school-scoped roster. Do not issue a
  // network request on every keystroke (or sort/mutate the source student array).
  const globalStudentSearchResults = !selectedClassForStudents && studentSearchQuery.trim()
    ? studentsForClassTab.filter(matchesStudentSearch)
        .sort((a, b) => a.studentId.localeCompare(b.studentId))
    : [];

  // Avoid silently dropping unsaved score edits on hidden inactive rows:
  // reset the scores "show inactive" toggle whenever the roster context changes.
  useEffect(() => {
    setShowInactiveInScores(false);
  }, [scoresClassId, scoresTerm, scoresSession]);

  // Class students query for details view
  const { data: classStudents = [] } = useQuery<StudentWithDetails[]>({ 
    queryKey: ['/api/admin/classes', selectedClassForDetails?.id, 'students'],
    queryFn: () => apiRequest(`/api/admin/classes/${selectedClassForDetails?.id}/students`),
    enabled: isClassDetailsDialogOpen && !!selectedClassForDetails?.id
  });

  // Financial data queries
  const { data: feeTypes = [] } = useQuery<FeeType[]>({ 
    queryKey: ['/api/admin/fee-types', selectedSchoolId],
    queryFn: () => {
      const url = user?.role === 'admin' && selectedSchoolId 
        ? `/api/admin/fee-types?schoolId=${selectedSchoolId}`
        : '/api/admin/fee-types';
      return apiRequest(url);
    },
    enabled: financePageActive && (!!selectedSchoolId || user?.role === 'sub-admin')
  });

  const { data: financeLedger, isError: financeLedgerError, refetch: retryFinanceLedger, isFetching: fetchingFinanceLedger } = useQuery(ledgerQueryOptions(
    user?.role === 'admin' ? selectedSchoolId : user?.schoolId,
    selectedFinanceTerm, selectedFinanceSession, "", "", false,
    financePageActive && financeSection === 'overview'
  ));
  const financialSummary = financeLedger?.summary;

  const ledgerCollectionRate: number | null = financialSummary?.collectionRate ?? null;

  // Mutations
  const createClassMutation = useMutation({
    mutationFn: async (classData: any) => {
      const newClass = await apiRequest('/api/admin/classes', {
        method: 'POST',
        body: { 
          ...classData, 
          schoolId: selectedSchoolId || user?.schoolId 
        }
      });
      
      // Keep the existing class mirror on demand, not during dashboard startup.
      const { firebaseSync } = await import("@/lib/offline-firebase-sync");
      await firebaseSync.saveClass(newClass);
      setLegacyPending(legacyPendingCount());
      
      return newClass;
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Class created and synced to Firebase" });
      setIsClassDialogOpen(false);
      setClassName("");
      setClassDescription("");
      queryClient.invalidateQueries({ queryKey: ['/api/admin/classes'] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to create class", variant: "destructive" });
    }
  });

  // Reorder classes mutation
  const reorderClassesMutation = useMutation({
    mutationFn: async (orderedClassIds: string[]) => {
      return apiRequest('/api/admin/classes/reorder', {
        method: 'POST',
        body: { schoolId: selectedSchoolId || user?.schoolId, orderedClassIds }
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/classes'] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update class order", variant: "destructive" });
    }
  });

  const moveClassOrder = (classItem: any, direction: 'up' | 'down') => {
    const ordered = sortClassesByOrder([...classes]);
    const index = ordered.findIndex((c) => c.id === classItem.id);
    if (index === -1) return;
    const swapWith = direction === 'up' ? index - 1 : index + 1;
    if (swapWith < 0 || swapWith >= ordered.length) return;
    [ordered[index], ordered[swapWith]] = [ordered[swapWith], ordered[index]];
    reorderClassesMutation.mutate(ordered.map((c) => c.id));
  };

  // Delete class mutation
  const deleteClassMutation = useMutation({
    mutationFn: async (classId: string) => {
      return apiRequest(`/api/admin/classes/${classId}`, {
        method: 'DELETE'
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/classes'] });
      setIsDeleteClassDialogOpen(false);
      setSelectedClassForDeletion(null);
      toast({
        title: "Success",
        description: "Class deleted successfully"
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error", 
        description: error?.message || "Failed to delete class",
        variant: "destructive"
      });
    }
  });

  // Delete student mutation
  const deleteStudentMutation = useMutation({
    mutationFn: async (userId: string) => {
      return apiRequest(`/api/admin/users/${userId}`, {
        method: 'DELETE'
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      if (user?.schoolId) {
        queryClient.invalidateQueries({ queryKey: ['/api/admin/students', user.schoolId] });
      }
      setIsDeleteStudentDialogOpen(false);
      setSelectedStudentForDeletion(null);
      toast({
        title: "Success",
        description: "Student deleted successfully"
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error", 
        description: error?.message || "Failed to delete student",
        variant: "destructive"
      });
    }
  });

  const [offlineStudents, setOfflineStudents] = useState<OfflineStudent[]>(() => getOfflineStudents());

  // Ephemeral in-memory rows for in-flight student submissions so the user
  // sees a "Saving…" row immediately and a "Failed" row with retry/discard
  // when the server rejects. These never touch localStorage — they exist only
  // for the current session. The offlineStudents list above handles the
  // queued ("Pending Sync") state across reloads.
  const [extraPendingStudents, setExtraPendingStudents] = useState<Array<{
    offlineId: string;
    firstName: string; middleName?: string | null;
    lastName: string;
    classId: string;
    __status: 'saving' | 'failed';
    __error?: string;
    __body?: any;
  }>>([]);

  const createStudentMutation = useMutation({
    mutationFn: async (studentData: any) => {
      const bodyData = {
        ...studentData,
        parentWhatsapp: studentData.parentWhatsApp,
        schoolId: selectedSchoolId || user?.schoolId,
        // Idempotency key — server dedupes if offline-queue replays this request
        clientRequestId: studentData.clientRequestId || generateClientRequestId(),
      };
      // Optimistic "Saving…" row so the user can SEE their submission instantly
      const tempId = `SAVING-${Date.now()}`;
      setExtraPendingStudents(prev => [...prev, {
        offlineId: tempId,
        firstName: bodyData.firstName,
        middleName: bodyData.middleName,
        lastName: bodyData.lastName,
        classId: bodyData.classId,
        __status: 'saving',
        __body: bodyData,
      }]);
      try {
        const result = await queuedApiRequest('/api/admin/students', {
          method: 'POST',
          body: bodyData
        }, 'create-student');
        return { ...result, _bodyData: bodyData, _tempId: tempId };
      } catch (err: any) {
        // Tag the error with the stable temp ID + clientRequestId so onError
        // can correlate to the exact saving row, even when two concurrent
        // submissions share the same first/last name.
        err._tempId = tempId;
        err._clientRequestId = bodyData.clientRequestId;
        err._body = bodyData;
        throw err;
      }
    },
    onSuccess: (response) => {
      // Remove the "Saving…" row regardless of outcome path
      setExtraPendingStudents(prev => prev.filter(s => s.offlineId !== response._tempId));
      if (response?.queued) {
        saveOfflineStudent(response._bodyData, response.offlineId);
        setOfflineStudents(getOfflineStudents());
        toast({
          title: "Saved Offline",
          description: "Student saved locally. Will sync when you reconnect. Do not enter scores or payments until synced.",
        });
        setIsStudentDialogOpen(false);
        setCurrentStep(1);
        setStudentCreationForm({ firstName: "", lastName: "", middleName: "", email: "", password: "", studentId: "", classId: "", dateOfBirth: "", gender: "", profileImage: "", parentWhatsApp: "", address: "", studentType: "new" as "new" | "returning" });
        setStudentFormErrors({});
        return;
      }
      toast({
        title: response?.idempotent ? "Already Created" : "Success",
        description: response?.idempotent
          ? "This student was already saved earlier (duplicate prevented)."
          : "Student created successfully with auto-generated SOWA ID",
      });
      setIsStudentDialogOpen(false);
      setCurrentStep(1); // Reset to step 1 for next student creation
      setStudentCreationForm({
        firstName: "",
        lastName: "",
        middleName: "",
        email: "",
        password: "",
        studentId: "",
        classId: "",
        dateOfBirth: "",
        gender: "",
        profileImage: "",
        parentWhatsApp: "",
        address: "",
        studentType: "new" as "new" | "returning",
      });
      setStudentFormErrors({});
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/classes', selectedClassForDetails?.id, 'students'] });
    },
    onError: (error: any) => {
      // Correlate by the stable _tempId attached in mutationFn so concurrent
      // same-name submissions can never mark the wrong row as failed.
      const tempId = error?._tempId;
      setExtraPendingStudents(prev => prev.map(s =>
        s.offlineId === tempId
          ? { ...s, __status: 'failed', __error: error?.message || 'Failed to create student', __body: error?._body || s.__body }
          : s
      ));
      toast({
        title: "Error",
        description: error.message || "Failed to create student. You can retry or discard the row.",
        variant: "destructive",
      });
    },
  });

  // Retry / discard a failed in-memory student row.
  const retryFailedStudent = (offlineId: string) => {
    const row = extraPendingStudents.find(s => s.offlineId === offlineId);
    if (!row?.__body) return;
    setExtraPendingStudents(prev => prev.filter(s => s.offlineId !== offlineId));
    createStudentMutation.mutate(row.__body);
  };
  const discardFailedStudent = (offlineId: string) => {
    setExtraPendingStudents(prev => prev.filter(s => s.offlineId !== offlineId));
  };

  // Batch student upload mutation
  const batchUploadMutation = useMutation({
    mutationFn: async (formData: FormData) => {
      return await apiRequest('/api/admin/students/batch-upload', {
        method: 'POST',
        body: formData
      });
    },
    onSuccess: (data) => {
      setBatchUploadResults(data.results);
      toast({
        title: "Batch Upload Complete",
        description: `${data.results.successful.length} students created, ${data.results.failed.length} failed`,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
    },
    onError: (error) => {
      toast({
        title: "Upload Failed",
        description: error.message || "Failed to upload students",
        variant: "destructive",
      });
    },
  });

  // User Management Mutations
  const createSubAdminMutation = useMutation({
    mutationFn: async (data: {
      firstName: string; middleName?: string | null;
      lastName: string;
      email: string;
      password: string;
      schoolId: string;
    }) => {
      return apiRequest('/api/admin/create-sub-admin', {
        method: 'POST',
        body: data
      });
    },
    onSuccess: () => {
      toast({
        title: "Sub-Admin Created",
        description: "New sub-administrator has been created successfully.",
      });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users?adminOnly=true'] });
      setIsCreateSubAdminDialogOpen(false);
      // Reset form
      setAdminFirstName("");
      setAdminLastName("");
      setAdminEmail("");
      setAdminPassword("");
      setSelectedSchoolForAdmin("");
    },
    onError: (error: any) => {
      toast({
        title: "Creation Failed",
        description: error.message || "Failed to create sub-admin. Please try again.",
        variant: "destructive",
      });
    }
  });

  const createMainAdminMutation = useMutation({
    mutationFn: async (data: {
      firstName: string; middleName?: string | null;
      lastName: string;
      email: string;
      password: string;
    }) => {
      return apiRequest('/api/admin/create-main-admin', {
        method: 'POST',
        body: data
      });
    },
    onSuccess: () => {
      toast({
        title: "Main Admin Created",
        description: "New main administrator has been created successfully.",
      });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users?adminOnly=true'] });
      setIsCreateMainAdminDialogOpen(false);
      // Reset form
      setAdminFirstName("");
      setAdminLastName("");
      setAdminEmail("");
      setAdminPassword("");
    },
    onError: (error: any) => {
      toast({
        title: "Creation Failed",
        description: error.message || "Failed to create main admin. Please try again.",
        variant: "destructive",
      });
    }
  });

  const updateUserMutation = useMutation({
    mutationFn: async (data: {
      id: string;
      firstName: string; middleName?: string | null;
      lastName: string;
      email: string;
      role: string;
      schoolId?: string;
      isActive: boolean;
    }) => {
      return apiRequest(`/api/admin/users/${data.id}`, {
        method: 'PATCH',
        body: data
      });
    },
    onSuccess: () => {
      toast({
        title: "User Updated",
        description: "User information has been updated successfully.",
      });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users?adminOnly=true'] });
      setIsEditUserDialogOpen(false);
      // Reset form
      setEditFirstName("");
      setEditLastName("");
      setEditEmail("");
      setEditRole("");
      setEditSchoolId("all");
      setEditIsActive(true);
      setSelectedUserForEdit(null);
    },
    onError: (error: any) => {
      toast({
        title: "Update Failed",
        description: error.message || "Failed to update user. Please try again.",
        variant: "destructive",
      });
    }
  });

  const updateUserPermissionsMutation = useMutation({
    mutationFn: async (data: { id: string; permissions: string[] }) => {
      return apiRequest(`/api/admin/users/${data.id}/permissions`, {
        method: 'PATCH',
        body: { permissions: data.permissions }
      });
    },
    onSuccess: () => {
      toast({
        title: "Access Updated",
        description: "Sub-admin permissions have been updated successfully.",
      });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/users?adminOnly=true'] });
      setIsManageAccessDialogOpen(false);
      setSelectedUserForAccess(null);
      setPendingPermissions([]);
    },
    onError: (error: any) => {
      toast({
        title: "Update Failed",
        description: error.message || "Failed to update permissions. Please try again.",
        variant: "destructive",
      });
    }
  });

  const updateScoresMutation = useMutation({
    mutationFn: async (scoresArray: any[]) => {
      return await queuedApiRequest('/api/admin/scores/bulk-update', {
        method: 'POST',
        body: { scores: scoresArray }
      }, 'save-scores');
    },
    onSuccess: (response) => {
      if (response?.queued) {
        toast({ 
          title: "Saved Offline", 
          description: "You are offline. Scores saved locally and will sync when connected.",
        });
        return;
      }
      if (response?.errors && response.errors.length > 0) {
        const failedCount = response.errors.length;
        const successCount = response.results?.length || 0;
        toast({ 
          title: "Partial Success", 
          description: `${successCount} scores saved successfully, ${failedCount} failed.`,
          variant: "destructive"
        });
        console.warn("Score save failures:", response.errors);
      } else {
        toast({ title: "Success", description: "Scores updated successfully" });
      }
      
      // Invalidate the exact query key that fetches assessments
      if (scoresClassId && scoresSubjectId && scoresTerm && scoresSession) {
        queryClient.invalidateQueries({ 
          queryKey: ['/api/admin/assessments', scoresClassId, scoresSubjectId, scoresTerm, scoresSession] 
        });
      }
      // Also invalidate broader assessment queries for good measure
      queryClient.invalidateQueries({ queryKey: ['/api/admin/assessments'] });
      // Green class-wide progress bar only advances after the server confirms
      // a successful save (offline-queued scores do not count yet).
      queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/class-progress'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/classes-progress'] });
      setScoreInputs({}); // Clear the input state after successful save
    },
    onError: (error) => {
      console.error("Score update error:", error);
      const errorMessage = error?.message || "Failed to update scores";
      toast({ 
        title: "Error", 
        description: errorMessage, 
        variant: "destructive" 
      });
    }
  });


  // Single-word validation is now implemented earlier in the file

  // Student form validation is implemented earlier in the file

  // Enhanced student creation mutation is implemented earlier in the file

  // Create student with comprehensive validation
  const handleCreateStudent = () => {
    if (!isStudentFormValid()) {
      toast({ 
        title: "Validation Error", 
        description: "Please complete all required fields and fix validation errors", 
        variant: "destructive" 
      });
      return;
    }

    const studentData = {
      firstName: studentCreationForm.firstName,
      lastName: studentCreationForm.lastName,
      middleName: studentCreationForm.middleName || undefined,
      email: studentCreationForm.email,
      password: "password@123",
      // studentId is auto-generated by backend with gap-filling logic
      classId: studentCreationForm.classId || selectedClassForStudents,
      dateOfBirth: studentCreationForm.dateOfBirth || undefined,
      age: studentCreationForm.age ? parseInt(studentCreationForm.age) : undefined,
      gender: studentCreationForm.gender || undefined,
      parentWhatsApp: studentCreationForm.parentWhatsApp,
      address: studentCreationForm.address || undefined,
      profileImage: studentCreationForm.profileImage || undefined,
      studentType: studentCreationForm.studentType || 'new',
    };

    createStudentMutation.mutate(studentData);
  };

  // Batch student upload handlers
  const handleDownloadBatchStudentTemplate = async () => {
    if (!selectedBatchUploadClassId) return;
    
    try {
      const token = localStorage.getItem('auth_token');
      const url = `/api/admin/students/batch-template/${selectedBatchUploadClassId}`;
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
        credentials: 'include',
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Failed to download template' }));
        throw new Error(error.error || 'Failed to download template');
      }

      // Get the blob and create download
      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `student_upload_template_${classes.find(c => c.id === selectedBatchUploadClassId)?.name || 'class'}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(downloadUrl);
    } catch (error) {
      toast({
        title: "Download Failed",
        description: error instanceof Error ? error.message : "Could not download the template. Please try again.",
        variant: "destructive"
      });
    }
  };

  const handleBatchStudentUpload = () => {
    console.log('=== BATCH UPLOAD DEBUG ===');
    console.log('File:', batchUploadFile);
    console.log('Selected Class ID:', selectedBatchUploadClassId);
    
    if (!batchUploadFile || !selectedBatchUploadClassId) {
      toast({
        title: "Missing Information",
        description: "Please select a class and file to upload",
        variant: "destructive"
      });
      return;
    }

    const formData = new FormData();
    formData.append('file', batchUploadFile);
    formData.append('classId', selectedBatchUploadClassId);

    console.log('FormData created with:');
    console.log('- file:', formData.get('file'));
    console.log('- classId:', formData.get('classId'));

    batchUploadMutation.mutate(formData);
  };

  const closeBatchUploadDialog = () => {
    setIsBatchUploadDialogOpen(false);
    setBatchUploadFile(null);
    setBatchUploadResults(null);
    setSelectedBatchUploadClassId(''); // Clear the class selection when closing
  };

  // Helper function to sort classes in proper order
  // Sorts classes by the admin-defined sortOrder (falls back to name order for legacy/unset values)
  const sortClassesByOrder = (classesToSort: any[]) => {
    return [...classesToSort].sort((a, b) => {
      const aOrder = a.sortOrder ?? 0;
      const bOrder = b.sortOrder ?? 0;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return (a.name || "").localeCompare(b.name || "");
    });
  };

  const getNextTermInfo = (currentTerm: string, currentSession: string) => {
    if (currentTerm === 'First Term') return { term: 'Second Term', session: currentSession };
    if (currentTerm === 'Second Term') return { term: 'Third Term', session: currentSession };
    if (currentTerm === 'Third Term') {
      const [start, end] = currentSession.split('/');
      return { term: 'First Term', session: `${parseInt(start) + 1}/${parseInt(end) + 1}` };
    }
    return { term: 'Unknown', session: currentSession };
  };

  // Helper function to get next class in progression using the school's admin-defined class order.
  // The class with the highest sortOrder within the same school is treated as the final/graduating class.
  // Declared as a function (not const arrow) so it is hoisted and safe to reference earlier in the file.
  function getNextClass(currentClass: { id: string; name: string; schoolId?: string }): { nextClass: string | null; nextClassId: string | null; isGraduation: boolean } {
    const sameSchoolClasses = sortClassesByOrder(
      classes.filter((c: any) => !currentClass.schoolId || c.schoolId === currentClass.schoolId)
    );
    const index = sameSchoolClasses.findIndex((c: any) => c.id === currentClass.id);
    if (index === -1) {
      return { nextClass: null, nextClassId: null, isGraduation: false };
    }
    const isGraduation = index === sameSchoolClasses.length - 1;
    if (isGraduation) {
      return { nextClass: "Graduated", nextClassId: null, isGraduation: true };
    }
    const next = sameSchoolClasses[index + 1];
    return { nextClass: next.name, nextClassId: next.id, isGraduation: false };
  }

  // Logo upload mutation
  const uploadLogoMutation = useMutation({
    mutationFn: async (logoUrl: string) => {
      return apiRequest('/api/admin/logo', {
        method: 'POST',
        body: { logoUrl }
      });
    },
    onSuccess: (data) => {
      toast({ title: "Success", description: "Academy logo updated successfully" });
      setIsLogoUploadDialogOpen(false);
      setLogoFile(null);
      setLogoPreview("");
      // Refresh the logo cache to show the new logo immediately
      queryClient.invalidateQueries({ queryKey: ['/api/logo'] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to upload logo", variant: "destructive" });
    }
  });

  // Principal signature upload mutation
  const uploadSignatureMutation = useMutation({
    mutationFn: async ({ schoolId, signatureUrl }: { schoolId: string; signatureUrl: string }) => {
      return apiRequest('/api/admin/schools/signature', {
        method: 'POST',
        body: { schoolId, signatureUrl }
      });
    },
    onSuccess: (data) => {
      toast({ title: "Success", description: "Principal signature updated successfully" });
      setIsSignatureUploadDialogOpen(false);
      setSignatureFile(null);
      setSignaturePreview("");
      setSelectedSchoolForSignature("");
      // Refresh the schools data to show the new signature immediately
      queryClient.invalidateQueries({ queryKey: ['/api/admin/schools'] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to upload signature", variant: "destructive" });
    }
  });

  // Reactivate student mutation
  const reactivateStudentMutation = useMutation({
    mutationFn: async (studentId: string) => {
      return await apiRequest(`/api/admin/students/${studentId}`, {
        method: 'PATCH',
        body: { isActive: true }
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students/inactive'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      toast({ title: "Student reactivated", description: "The student account has been reactivated successfully." });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to reactivate student", variant: "destructive" });
    }
  });

  // Update subject name mutation
  const updateSubjectMutation = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      return await apiRequest(`/api/admin/subjects/${id}`, { method: 'PATCH', body: { name } });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/subjects'] });
      setEditingSubjectId(null);
      setEditingSubjectName("");
      toast({ title: "Subject updated", description: "Subject name updated successfully" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update subject name", variant: "destructive" });
    }
  });

  // Update class ignore-attendance flag
  const updateClassSettingsMutation = useMutation({
    mutationFn: async ({ classId, ignoreAttendance }: { classId: string; ignoreAttendance: boolean }) => {
      return await apiRequest(`/api/admin/classes/${classId}/settings`, { method: 'PATCH', body: { ignoreAttendance } });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/classes'] });
      toast({ title: "Class settings saved" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to save class settings", variant: "destructive" });
    }
  });

  // Update per-class subject name override mutation
  const updateClassSubjectNameMutation = useMutation({
    mutationFn: async ({ classId, subjectId, customName }: { classId: string; subjectId: string; customName: string }) => {
      return await apiRequest(`/api/admin/classes/${classId}/subjects/${subjectId}/name`, {
        method: 'PATCH',
        body: { customName: customName.trim() || null }
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/admin/classes', selectedClassForDetails?.id, 'subjects'] });
      setEditingClassSubjectId(null);
      setEditingClassSubjectName("");
      toast({ title: "Subject renamed", description: "Class subject name updated successfully" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update subject name", variant: "destructive" });
    }
  });

  // Remove subject from class mutation
  const removeSubjectMutation = useMutation({
    mutationFn: async ({ classId, subjectId }: { classId: string; subjectId: string }) => {
      return await apiRequest(`/api/admin/classes/${classId}/subjects/${subjectId}`, {
        method: 'DELETE'
      });
    },
    onSuccess: () => {
      toast({ 
        title: "Success", 
        description: "Subject removed from class successfully" 
      });
      // Invalidate queries to refresh the data
      queryClient.invalidateQueries({ 
        queryKey: ['/api/admin/classes', selectedClassForDetails?.id, 'subjects'] 
      });
    },
    onError: () => {
      toast({ 
        title: "Error", 
        description: "Failed to remove subject from class", 
        variant: "destructive" 
      });
    }
  });

  // Add subject to class mutation
  const addSubjectMutation = useMutation({
    mutationFn: async ({ classId, subjectId }: { classId: string; subjectId: string }) => {
      return await apiRequest(`/api/admin/classes/${classId}/subjects/${subjectId}`, {
        method: 'POST'
      });
    },
    onSuccess: () => {
      toast({ 
        title: "Success", 
        description: "Subject added to class successfully" 
      });
      // Invalidate queries to refresh the data
      queryClient.invalidateQueries({ 
        queryKey: ['/api/admin/classes', selectedClassForDetails?.id, 'subjects'] 
      });
    },
    onError: () => {
      toast({ 
        title: "Error", 
        description: "Failed to add subject to class", 
        variant: "destructive" 
      });
    }
  });

  // Create new subject mutation
  const createSubjectMutation = useMutation({
    mutationFn: async (data: { name: string; code: string; description?: string }) => {
      return await apiRequest('/api/admin/subjects', {
        method: 'POST',
        body: {
          ...data,
          name: data.name.toUpperCase()
        }
      });
    },
    onSuccess: (newSubject) => {
      toast({ 
        title: "Success", 
        description: "New subject created successfully" 
      });
      // Reset form
      setNewSubjectName("");
      setNewSubjectCode("");
      setNewSubjectDescription("");
      setIsNewSubjectDialogOpen(false);
      // Refresh subjects list
      queryClient.invalidateQueries({ queryKey: ['/api/admin/subjects'] });
      
      // Automatically add the new subject to the current class if we're in subject management
      if (selectedClassForDetails?.id && isSubjectManagementDialogOpen) {
        addSubjectMutation.mutate({
          classId: selectedClassForDetails.id,
          subjectId: newSubject.id
        });
      }
    },
    onError: () => {
      toast({ 
        title: "Error", 
        description: "Failed to create new subject", 
        variant: "destructive" 
      });
    }
  });

  // Show export dialog to choose class
  const showExportDialog = () => {
    setIsExportDialogOpen(true);
  };

  // Export student data function with class selection
  const exportStudentData = (format: 'excel' | 'pdf') => {
    console.log('=== EXPORT DEBUG START ===');
    console.log('Export called with format:', format);
    console.log('All students count:', allStudents?.length || 0);
    console.log('All students data:', allStudents);
    console.log('Selected school ID:', selectedSchoolId);
    console.log('Selected export class:', selectedExportClass);
    
    // Check if allStudents exists and has data
    if (!allStudents || allStudents.length === 0) {
      toast({
        title: "No Data",
        description: "No students found in the system",
        variant: "destructive"
      });
      return;
    }
    
    let studentsToExport = allStudents.filter(student => {
      console.log('Checking student:', student);
      console.log('Student schoolId:', student.schoolId);
      console.log('Student class schoolId:', student.class?.schoolId);
      
      // Check against both student.schoolId and student.class.schoolId
      const studentSchoolId = student.schoolId || student.class?.schoolId;
      const matchesSchool = !selectedSchoolId || studentSchoolId === selectedSchoolId;
      console.log('Matches school:', matchesSchool);
      return matchesSchool;
    });

    console.log('After school filter - students count:', studentsToExport.length);

    // Filter by specific class if selected
    if (selectedExportClass && selectedExportClass !== "all") {
      studentsToExport = studentsToExport.filter(student => {
        const matchesClass = student.classId === selectedExportClass;
        console.log('Student classId:', student.classId, 'Selected:', selectedExportClass, 'Matches:', matchesClass);
        return matchesClass;
      });
    }

    console.log('Final filtered students:', studentsToExport);
    console.log('Final filtered students count:', studentsToExport.length);

    if (studentsToExport.length === 0) {
      toast({
        title: "No Data",
        description: `No students found ${selectedExportClass === "all" ? "to export" : "in selected class"}`,
        variant: "destructive"
      });
      return;
    }

    if (format === 'excel') {
      // Create workbook
      const workbook = XLSX.utils.book_new();
      
      // Group students by class
      const studentsByClass = new Map<string, typeof studentsToExport>();
      
      studentsToExport.forEach(student => {
        const className = classes.find(c => c.id === student.classId)?.name || 'Unassigned';
        if (!studentsByClass.has(className)) {
          studentsByClass.set(className, []);
        }
        studentsByClass.get(className)!.push(student);
      });

      console.log('Students by class:', studentsByClass);

      if (studentsByClass.size === 0) {
        toast({
          title: "Export Error",
          description: "No student classes found to export",
          variant: "destructive"
        });
        return;
      }

      // Sort students by class order and create a sheet for each class
      const sortedClasses = Array.from(studentsByClass.entries()).sort((a, b) => {
        const classOrder = ["J.S.S 1", "J.S.S 2", "J.S.S 3", "S.S.S 1", "S.S.S 2", "S.S.S 3"];
        const aIndex = classOrder.indexOf(a[0]);
        const bIndex = classOrder.indexOf(b[0]);
        if (aIndex === -1 && bIndex === -1) return a[0].localeCompare(b[0]);
        if (aIndex === -1) return 1;
        if (bIndex === -1) return -1;
        return aIndex - bIndex;
      });

      sortedClasses.forEach(([className, students]) => {
        // Sort students by Student ID numerically within each class
        const sortedStudents = [...students].sort((a, b) => {
          const idA = a.studentId || '';
          const idB = b.studentId || '';
          // Extract numeric part from student ID (e.g., "SOWA/1001" -> 1001)
          const numA = parseInt(idA.replace(/\D/g, ''), 10) || 0;
          const numB = parseInt(idB.replace(/\D/g, ''), 10) || 0;
          return numA - numB;
        });

        const worksheetData = [
          ['Name', 'Age', 'Gender', 'Parent Number', 'Student ID', 'Class']
        ];

        sortedStudents.forEach(student => {
          // Calculate age from date of birth
          let age = 'N/A';
          if (student.dateOfBirth) {
            const birthDate = new Date(student.dateOfBirth);
            const today = new Date();
            let calculatedAge = today.getFullYear() - birthDate.getFullYear();
            const monthDiff = today.getMonth() - birthDate.getMonth();
            if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
              calculatedAge--;
            }
            age = calculatedAge.toString();
          }

          // Debug student structure
          console.log('Student structure:', student);
          
          // Combine names into full name - handle nested user structure
          const firstName = student.user?.firstName || student.firstName || '';
          const middleName = student.user?.middleName || student.middleName || '';
          const lastName = student.user?.lastName || student.lastName || '';
          const fullName = formatStudentName({ firstName, middleName, lastName }) || 'N/A';

          worksheetData.push([
            fullName,
            age,
            student.gender || 'N/A',
            student.parentWhatsapp || 'N/A',
            student.studentId || 'N/A',
            className
          ]);
        });

        const worksheet = XLSX.utils.aoa_to_sheet(worksheetData);
        
        // Set column widths for better readability
        worksheet['!cols'] = [
          { width: 25 }, // Name
          { width: 8 },  // Age
          { width: 10 }, // Gender
          { width: 18 }, // Parent Number
          { width: 15 }, // Student ID
          { width: 15 }  // Class
        ];
        
        // Use valid sheet name (Excel has sheet name restrictions)
        const safeSheetName = className.replace(/[:\\\/?*\[\]]/g, '-').substring(0, 31);
        XLSX.utils.book_append_sheet(workbook, worksheet, safeSheetName);
      });

      // Add summary sheet if there are multiple classes
      if (studentsByClass.size > 1) {
        const summaryData = [
          ['Class', 'Total Students'],
          ...Array.from(studentsByClass.entries()).map(([className, students]) => [
            className,
            students.length
          ]),
          ['', ''],
          ['Total Students', studentsToExport.length]
        ];
        
        const summarySheet = XLSX.utils.aoa_to_sheet(summaryData);
        summarySheet['!cols'] = [{ width: 20 }, { width: 15 }];
        XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');
      }
      
      const schoolName = schools?.find(s => s.id === selectedSchoolId)?.name || 'All Schools';
      XLSX.writeFile(workbook, `${schoolName}_Student_Data_${new Date().toISOString().split('T')[0]}.xlsx`);
      
      toast({
        title: "Success",
        description: `Student data exported with ${studentsByClass.size} class sheets`
      });
    } else {
      // PDF export using browser print
      const printContent = `
        <html>
          <head>
            <title>Student Data Export</title>
            <style>
              body { font-family: Arial, sans-serif; margin: 20px; }
              table { width: 100%; border-collapse: collapse; margin-top: 20px; }
              th, td { border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 12px; }
              th { background-color: #f2f2f2; font-weight: bold; }
              .header { text-align: center; margin-bottom: 20px; }
              .header h1 { margin: 0; color: #333; }
              .header p { margin: 5px 0; color: #666; }
            </style>
          </head>
          <body>
            <div class="header">
              <h1>Seat of Wisdom Academy</h1>
              <p>Student Data Export - ${schools?.find(s => s.id === selectedSchoolId)?.name || 'All Schools'}</p>
              <p>Generated on: ${new Date().toLocaleDateString()}</p>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Student ID</th>
                  <th>Full Name</th>
                  <th>Email</th>
                  <th>Class</th>
                  <th>Parent WhatsApp</th>
                </tr>
              </thead>
              <tbody>
                ${currentSchoolStudents.map(student => {
                  const className = classes.find(c => c.id === student.classId)?.name || 'N/A';
                  const fullName = formatStudentName(student);
                  return `
                    <tr>
                      <td>${student.studentId || 'N/A'}</td>
                      <td>${fullName}</td>
                      <td>${student.email || 'N/A'}</td>
                      <td>${className}</td>
                      <td>${student.parentWhatsapp || 'N/A'}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </body>
        </html>
      `;
      
      const printWindow = window.open('', '_blank');
      if (printWindow) {
        printWindow.document.write(printContent);
        printWindow.document.close();
        printWindow.focus();
        printWindow.print();
        printWindow.close();
      }
      
      toast({
        title: "Success", 
        description: "Student data prepared for PDF export"
      });
    }
  };

  // Universal settings management - now uses the same academic calendar system as Report Cards
  const advanceTermMutation = useMutation({
    mutationFn: async (schoolId: string) => {
      return await apiRequest('/api/admin/advance-term', { method: 'POST', body: { schoolId } });
    },
    onSuccess: (data: any) => {
      toast({ title: "Term Advanced", description: `Now on ${data.newTerm}, ${data.newSession}` });
      setIsAdvanceTermDialogOpen(false);
      setSchoolToAdvanceTerm(null);
      queryClient.invalidateQueries({ queryKey: ['/api/current-academic-info'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/academic-info'] });
      // FIX (Bug A): Invalidate student caches so all tabs reflect the new term immediately.
      // Without this, the Students/Scores tabs keep showing students in the old class/term.
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students/inactive'] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to advance term", variant: "destructive" });
    }
  });

  const updateGlobalSettings = useMutation({
    mutationFn: async (settings: {term: string, session: string, schoolId?: string}) => {
      // Step 1: Ensure the session exists
      const sessions = await apiRequest('/api/admin/academic-sessions');
      let sessionId = sessions.find((s: any) => s.sessionYear === settings.session)?.id;
      
      if (!sessionId) {
        // Create the session if it doesn't exist
        const newSession = await apiRequest('/api/admin/academic-sessions', {
          method: 'POST',
          body: {
            sessionYear: settings.session,
            startDate: new Date(),
            endDate: new Date(new Date().getFullYear() + 1, 7, 31) // End of next August
          }
        });
        sessionId = newSession.id;
      }
      
      // Step 2: Ensure the term exists for this session
      const terms = await apiRequest(`/api/admin/academic-terms?sessionId=${sessionId}`);
      let termId = terms.find((t: any) => t.termName === settings.term)?.id;
      
      if (!termId) {
        // Create the term if it doesn't exist
        const newTerm = await apiRequest('/api/admin/academic-terms', {
          method: 'POST',
          body: {
            termName: settings.term,
            sessionId: sessionId,
            startDate: new Date(),
            endDate: new Date(),
            resumptionDate: new Date()
          }
        });
        termId = newTerm.id;
      }
      
      // Step 3: Activate the session and term globally
      await apiRequest(`/api/admin/academic-sessions/${sessionId}/activate`, {
        method: 'PUT'
      });
      
      await apiRequest(`/api/admin/academic-terms/${termId}/activate`, {
        method: 'PUT'
      });

      // Step 4: Also write directly to the selected school's per-school columns
      // so tabs that read per-school academic info pick up the change immediately
      if (settings.schoolId) {
        await apiRequest(`/api/admin/schools/${settings.schoolId}/academic-info`, {
          method: 'PUT',
          body: { term: settings.term, session: settings.session }
        });
      }
      
      return { term: settings.term, session: settings.session };
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Academic calendar updated successfully" });
      setIsSettingsDialogOpen(false);
      // Invalidate academic info for all schools
      queryClient.invalidateQueries({ queryKey: ['/api/current-academic-info'] });
    },
    onError: (error) => {
      console.error('Failed to update academic calendar:', error);
      toast({ title: "Error", description: "Failed to update academic calendar", variant: "destructive" });
    }
  });

  // Create new academic session

  // Update student mutation
  const updateStudentMutation = useMutation({
    mutationFn: async (studentData: { id: string; [key: string]: any }) => {
      // Convert date string to Date object if provided
      const processedData = { ...studentData };
      if (processedData.dateOfBirth && typeof processedData.dateOfBirth === 'string') {
        processedData.dateOfBirth = new Date(processedData.dateOfBirth);
      }
      
      // Transform parentWhatsApp to parentWhatsapp for database compatibility
      if (processedData.parentWhatsApp !== undefined) {
        processedData.parentWhatsapp = processedData.parentWhatsApp;
        delete processedData.parentWhatsApp;
      }
      
      // Handle password update separately if provided
      const response = await apiRequest(`/api/admin/students/${studentData.id}`, {
        method: 'PATCH',
        body: processedData
      });
      
      // If new password is provided, update the user's password
      if (processedData.newPassword && processedData.newPassword.trim() !== '') {
        const student = response; // The response contains the updated student
        await apiRequest(`/api/admin/users/${student.userId}`, {
          method: 'PATCH',
          body: { password: processedData.newPassword }
        });
      }
      
      return response;
    },
    onSuccess: (response: any) => {
      const isPending = response?.pending === true;
      toast({
        title: isPending ? "Name Change Pending Approval" : "Success",
        description: isPending
          ? "Other details were saved. The name change has been submitted for Main Admin approval."
          : "Student details updated successfully",
        variant: isPending ? "default" : "default",
      });
      setIsEditStudentDialogOpen(false);
      setEditingStudent(null);
      setMarkStudentReturning(false);
      setStudentEditForm({
        firstName: "",
        lastName: "",
        middleName: "",
        email: "",
        classId: "",
        dateOfBirth: "",
        gender: "",
        profileImage: "",
        parentWhatsApp: "",
        address: "",
        newPassword: "",
        isActive: true,
        discount: ""
      });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students/inactive'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students/withdrawn'] });
      if (user?.schoolId) {
        queryClient.invalidateQueries({ queryKey: ['/api/admin/students', user.schoolId] });
      }
      queryClient.invalidateQueries({ queryKey: ['/api/payments/ledger'] });
      queryClient.invalidateQueries({ queryKey: ['/api/payments/tuition-balances'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/financial-summary/by-class'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/payment-broadsheet'] });

    },
    onError: (error: any) => {
      toast({
        title: "Error", 
        description: error?.message || "Failed to update student details", 
        variant: "destructive"
      });
    }
  });

  // Review (approve / reject) a name-change request (Main Admin only)
  const reviewNameChangeMutation = useMutation({
    mutationFn: async ({ id, action, reviewerNotes }: { id: string; action: 'approved' | 'rejected'; reviewerNotes?: string }) => {
      return apiRequest(`/api/admin/name-change-requests/${id}`, {
        method: 'PATCH',
        body: { action, reviewerNotes: reviewerNotes || undefined },
      });
    },
    onSuccess: (_data, variables) => {
      const wasApproved = variables.action === 'approved';
      toast({
        title: wasApproved ? "Name Change Approved" : "Name Change Rejected",
        description: wasApproved
          ? "The student's name has been updated."
          : "The name change request has been rejected.",
      });
      setNameChangeReviewingId(null);
      setNameChangeReviewNotes(prev => { const next = { ...prev }; delete next[variables.id]; return next; });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/name-change-requests'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      if (wasApproved) {
        queryClient.invalidateQueries({ queryKey: ['/api/payments/ledger'] });
      }
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error?.message || "Failed to process name change request",
        variant: "destructive",
      });
    },
  });

  // Function to open edit dialog
  const openEditStudent = (student: StudentWithDetails) => {
    setEditingStudent(student);
    setMarkStudentReturning(false);
    setStudentEditForm({
      firstName: student.user?.firstName || "",
      lastName: student.user?.lastName || "",
      middleName: student.user?.middleName || "",
      email: student.user?.email || "",
      classId: student.classId || "",
      dateOfBirth: student.dateOfBirth ? new Date(student.dateOfBirth).toISOString().split('T')[0] : "",
      age: student.age?.toString() || "",
      gender: student.gender || "",
      profileImage: student.profileImage || "",
      parentWhatsApp: student.parentWhatsapp || "",
      address: student.address || "",
      newPassword: "",
      isActive: student.user?.isActive ?? true,
      discount: student.discount != null ? String(student.discount) : ""
    });
    setIsEditStudentDialogOpen(true);
  };

  // Assign subject to class (from Overview tab)
  const assignSubjectToClassMutation = useMutation({
    mutationFn: async (data: {classId: string, subjectId: string}) => {
      return await apiRequest('/api/admin/classes/assign-subject', {
        method: 'POST',
        body: data
      });
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Subject assigned to class" });
      setIsAssignSubjectDialogOpen(false);
      setSelectedClassForSubject("");
      setSelectedSubjectToAssign("");
      queryClient.invalidateQueries({ queryKey: ['/api/admin/classes'] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to assign subject", variant: "destructive" });
    }
  });

  // Financial mutations
  const createFeeTypeMutation = useMutation({
    mutationFn: async (feeTypeData: FeeTypeForm) => {
      const classAmounts = isTuitionMode
        ? Object.entries(tuitionClassAmountsMap)
            .filter(([_, amt]) => amt.trim() !== "" && Number.isFinite(Number(amt)) && Number(amt) >= 0)
            .map(([classId, amount]) => ({ classId, amount }))
        : undefined;

      const result = await apiRequest('/api/admin/fee-types', {
        method: 'POST',
        body: {
          ...feeTypeData,
          isTuition: isTuitionMode,
          schoolId: selectedSchoolId || user?.schoolId,
          classAmounts,
          ...(isTuitionMode && tuitionScopeTerm ? { term: tuitionScopeTerm } : {}),
          ...(isTuitionMode && tuitionScopeSession ? { session: tuitionScopeSession } : {}),
        }
      });
      if (!isTuitionMode && feeTypeAssignClassIds.length > 0 && result?.id) {
        for (const classId of feeTypeAssignClassIds) {
          await apiRequest('/api/admin/assign-fee', {
            method: 'POST',
            body: {
              feeTypeId: result.id,
              classId,
              term: selectedFinanceTerm || 'First Term',
              session: selectedFinanceSession || '2024/2025',
              dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
              notes: `Auto-assigned on creation`,
            }
          });
        }
      }
      return result;
    },
    onSuccess: () => {
      toast({ 
        title: "Success", 
        description: isTuitionMode
          ? "Tuition fee created with per-class amounts"
          : feeTypeAssignClassIds.length > 0
            ? `Fee type created and assigned to ${feeTypeAssignClassIds.length} class${feeTypeAssignClassIds.length > 1 ? "es" : ""}`
            : "Fee type created successfully"
      });
      feeTypeForm.reset();
      setFeeTypeAssignClassIds([]);
      setIsTuitionMode(false);
      setTuitionClassAmountsMap({});
      setIsFeeTypeDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ['/api/admin/fee-types'] });
      queryClient.invalidateQueries({ queryKey: ['/api/payments/ledger'] });
    },
    onError: () => {
      toast({ 
        title: "Error", 
        description: "Failed to create fee type", 
        variant: "destructive" 
      });
    }
  });

  const updateFeeTypeMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: { name?: string; amount?: string; category?: string; description?: string } }) => {
      return await apiRequest(`/api/admin/fee-types/${id}`, {
        method: 'PUT',
        body: data
      });
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Fee type updated successfully" });
      setIsEditFeeTypeDialogOpen(false);
      setEditingFeeType(null);
      queryClient.invalidateQueries({ queryKey: ['/api/admin/fee-types'] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update fee type", variant: "destructive" });
    }
  });

  const deleteFeeTypeMutation = useMutation({
    mutationFn: async (id: string) => {
      return await apiRequest(`/api/admin/fee-types/${id}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      toast({ title: "Success", description: "Fee type deleted successfully" });
      setIsDeleteFeeTypeDialogOpen(false);
      setFeeTypeToDelete(null);
      queryClient.invalidateQueries({ queryKey: ['/api/admin/fee-types'] });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to delete fee type", variant: "destructive" });
    }
  });

  // Student promotion mutation
  const promoteStudentsMutation = useMutation({
    mutationFn: async (data: { currentClassId: string; nextClassId: string; studentIds: string[] }) => {
      return await apiRequest('/api/admin/promote-students', {
        method: 'POST',
        body: data
      });
    },
    onSuccess: (_data, variables) => {
      const nextClass = (classes as any[]).find((c: any) => c.id === variables.nextClassId);
      const nextClassName = nextClass?.name ?? 'the next class';
      const isGrad = variables.nextClassId === 'graduated';
      toast({ 
        title: "Promotion successful", 
        description: isGrad
          ? "Students have been marked as graduated."
          : `Students moved to ${nextClassName}. Switch to ${nextClassName} in the current session to see them.`
      });
      setIsPromotionDialogOpen(false);
      setStudentsToPromote([]);
      // Auto-switch class selectors to the new class so tabs immediately show promoted students
      if (!isGrad && variables.nextClassId) {
        setScoresClassId(variables.nextClassId);
        setSelectedClassForStudents(variables.nextClassId);
      }
      // Refresh student data
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/classes'] });
    },
    onError: () => {
      toast({ 
        title: "Error", 
        description: "Failed to promote students", 
        variant: "destructive" 
      });
    }
  });

  const changeStudentClassMutation = useMutation({
    mutationFn: async ({ studentIds, nextClassId }: { studentIds: string[]; nextClassId: string }) => {
      return await apiRequest('/api/admin/promote-students', {
        method: 'POST',
        body: { currentClassId: selectedClassForStudents, nextClassId, studentIds,
          ...(carryScoresOnChange ? { carryScores: true, scorePeriod: {term:academicInfo?.currentTerm,session:academicInfo?.currentSession} } : {}) }
      });
    },
    onSuccess: (result) => {
      const summary = result?.carriedScores;
      toast({ title: "Student class updated successfully", description: carryScoresOnChange
        ? (summary ? `${summary.copiedMarks} marks carried across ${summary.copiedSubjects} student-subject records. ${summary.skippedUnmatched} unmatched, ${summary.skippedUnregistered} unregistered; ${summary.preservedDestinationMarks} existing marks kept.` : "Class change already processed.")
        : "Students moved without carrying scores." });
      setIsChangeClassDialogOpen(false);
      setSelectedStudentsForClassChange(new Set());
      setTargetClassForChange("");
      setCarryScoresOnChange(false);
      queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/roster'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/class-progress'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/classes-progress'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/assessments'] });
      queryClient.invalidateQueries({ queryKey: ['/api/payments/student-roster'] });
    },
    onError: (error: Error) => {
      toast({ title: "Class change not confirmed", description: error.message || "Failed to change student class", variant: "destructive" });
    }
  });

  const assignFeeMutation = useMutation({
    mutationFn: async (assignmentData: AssignFeeForm) => {
      return await apiRequest('/api/admin/assign-fee', {
        method: 'POST',
        body: assignmentData
      });
    },
  });

  // Form submission handlers
  const handleFeeTypeSubmit = (data: FeeTypeForm) => {
    createFeeTypeMutation.mutate(data);
  };

  const handleAssignFeeSubmit = async (data: Pick<AssignFeeForm, 'feeTypeId' | 'term' | 'session'>) => {
    if (assignFeeClassIds.length === 0) {
      toast({ title: "No Classes Selected", description: "Please select at least one class.", variant: "destructive" });
      return;
    }
    let totalStudents = 0;
    for (const classId of assignFeeClassIds) {
      try {
        const result = await assignFeeMutation.mutateAsync({
          feeTypeId: data.feeTypeId,
          classId,
          term: data.term,
          session: data.session,
          dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
          notes: `Assigned for ${data.term} ${data.session}`,
        });
        totalStudents += result.assignedFees?.length || 0;
      } catch {
        // continue with remaining classes
      }
    }
    toast({ title: "Success", description: `Fee assigned to ${totalStudents} students across ${assignFeeClassIds.length} class${assignFeeClassIds.length > 1 ? "es" : ""}` });
    assignFeeForm.reset();
    setAssignFeeClassIds([]);
    setIsAssignFeeDialogOpen(false);
    queryClient.invalidateQueries({ queryKey: ['/api/admin/student-fees'] });
    queryClient.invalidateQueries({ queryKey: ['/api/payments/ledger'] });
    queryClient.invalidateQueries({ queryKey: ['/api/payments/tuition-balances'] });
    queryClient.invalidateQueries({ queryKey: ['/api/admin/financial-summary/by-class'] });
    queryClient.invalidateQueries({ queryKey: ['/api/admin/payment-broadsheet'] });
  };

  // Logo upload functions
  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setLogoFile(file);
      // Create preview URL
      const reader = new FileReader();
      reader.onload = (e) => {
        setLogoPreview(e.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleLogoUpload = () => {
    if (logoFile && logoPreview) {
      // For now, we'll simulate the upload by using the preview URL
      // In a real implementation, you'd upload to a file storage service first
      uploadLogoMutation.mutate(logoPreview);
    }
  };

  const handleLogoCancelation = () => {
    setIsLogoUploadDialogOpen(false);
    setLogoFile(null);
    setLogoPreview("");
  };

  // Principal signature upload functions
  const handleSignatureFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSignatureFile(file);
      // Create preview URL
      const reader = new FileReader();
      reader.onload = (e) => {
        setSignaturePreview(e.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSignatureUpload = async () => {
    if (signatureFile && selectedSchoolForSignature) {
      try {
        // Get upload URL from Object Storage
        const { uploadURL } = await apiRequest("/api/objects/upload", { method: "POST" });
        
        // Upload file to Object Storage
        await fetch(uploadURL, {
          method: "PUT",
          body: signatureFile,
          headers: {
            "Content-Type": signatureFile.type,
          },
        });
        
        // Send the full upload URL; the server normalizes it to a served
        // /objects/... path and makes it publicly readable.
        uploadSignatureMutation.mutate({ 
          schoolId: selectedSchoolForSignature, 
          signatureUrl: uploadURL 
        });
      } catch (error) {
        console.error("Error uploading signature:", error);
        toast({
          title: "Upload Failed",
          description: "Failed to upload signature. Please try again.",
          variant: "destructive",
        });
      }
    }
  };

  const handleSignatureCancelation = () => {
    setIsSignatureUploadDialogOpen(false);
    setSignatureFile(null);
    setSignaturePreview("");
    setSelectedSchoolForSignature("");
  };

  // Reset student form function
  const resetStudentForm = () => {
    setStudentCreationForm({
      firstName: "",
      lastName: "",
      middleName: "",
      email: "",
      password: "",
      studentId: "",
      classId: "",
      dateOfBirth: "",
      gender: "",
      profileImage: "",
      parentWhatsApp: "",
      address: "",
      studentType: "new" as "new" | "returning",
    });
    setStudentFormErrors({});
    setStudentId("");
    setSelectedClassId("");
  };

  const handleStudentCreated = () => {
    resetStudentForm();
    setIsStudentDialogOpen(false);
    // If we came from class details, return to class details
    if (selectedClassForDetails) {
      setIsClassDetailsDialogOpen(true);
    }
  };

  // Student ID will be auto-generated by the backend with proper gap-filling logic
  // No need to generate it on the client side

  // Initialize form classId with selectedClassForStudents when dialog opens
  useEffect(() => {
    if (isStudentDialogOpen && selectedClassForStudents && !studentCreationForm.classId) {
      handleStudentFormChange('classId', selectedClassForStudents);
    }
  }, [isStudentDialogOpen, selectedClassForStudents]);

  const handleScoreChange = (studentId: string, field: string, value: string) => {
    // Validate score limits based on field type
    let numValue = parseInt(value) || 0;
    let maxScore = 20; // Default for CA
    
    if (field === 'exam') {
      maxScore = 60;
    }
    
    // Enforce limits
    if (numValue > maxScore) {
      toast({ 
        title: "Invalid Score", 
        description: `Maximum score for ${field === 'exam' ? 'Exam' : 'CA'} is ${maxScore}`, 
        variant: "destructive" 
      });
      return; // Don't update the input
    }
    
    if (numValue < 0) {
      toast({ 
        title: "Invalid Score", 
        description: "Score cannot be negative", 
        variant: "destructive" 
      });
      return;
    }
    
    setScoreInputs(prev => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        [field]: value
      }
    }));
  };

  const handleSaveAllScores = () => {
    // SAFETY CHECK: Prevent saving if term/session are not set
    if (!scoresTerm || !scoresSession) {
      toast({
        title: "Cannot Save",
        description: "Please select term and session before saving scores",
        variant: "destructive"
      });
      return;
    }
    
    // SAFETY CHECK: Prevent saving while assessments are still loading
    if (isLoadingAssessments || assessmentsError || isScoreRosterLoading || scoreRosterError || (!scoreStudentsLoaded || scoreStudentsError) || !scoreEntryRoster) {
      toast({
        title: "Cannot Save",
        description: "Please wait until subject registration and existing scores have loaded.",
        variant: "destructive"
      });
      return;
    }

    // Send only edited, nonblank cells; never resubmit stored or fabricated zeros.
    const scoresData = scoreSheetStudents.flatMap(student => {
      const edits = scoreInputs[student.id];
      if (!edits) return [];
      const marks = Object.fromEntries(SCORE_FIELDS.filter(field => edits[field] !== undefined && edits[field].trim() !== '')
        .map(field => [field, Number(edits[field])]));
      if (!Object.keys(marks).length) return [];
      return [{ studentId: student.id, subjectId: scoresSubjectId, classId: scoresClassId,
        term: scoresTerm, session: scoresSession, scoreEntryVersion: 2, ...marks }];
    });
    if (!scoresData.length) {
      toast({ title: "No changes to save", description: "Enter a mark, including 0 where appropriate." });
      return;
    }

    updateScoresMutation.mutate(scoresData);
  };

  const deleteAssessmentMutation = useMutation({
    mutationFn: async (assessmentId: string) => {
      return await apiRequest(`/api/admin/assessments/${assessmentId}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      toast({
        title: "Score Deleted",
        description: "The score has been removed successfully",
      });
      queryClient.invalidateQueries({
        queryKey: ['/api/admin/assessments'],
      });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/class-progress'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/classes-progress'] });
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to delete score",
        variant: "destructive",
      });
    },
  });

  // Handle Excel file upload (supports both single and multi-subject files)
  const handleExcelUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate required fields
    if (!scoresClassId) {
      toast({
        title: "Error",
        description: "Please select a class first",
        variant: "destructive"
      });
      return;
    }

    // Note: subjectId is optional for multi-subject Excel files
    // The backend will auto-detect and process all sheets

    const formData = new FormData();
    formData.append('excelFile', file);
    formData.append('classId', scoresClassId);
    formData.append('term', scoresTerm);
    formData.append('session', scoresSession);
    
    // Include subjectId if selected (required for single-subject files)
    if (scoresSubjectId) {
      formData.append('subjectId', scoresSubjectId);
    }

    try {
      const response = await fetch('/api/assessments/upload', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('auth_token')}`
        },
        body: formData
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Upload failed');
      }

      // Show appropriate success message based on file type
      const successMessage = result.isMultiSubject
        ? `Multi-subject upload complete! ${result.sheetsProcessed || 0} subject(s), ${result.successCount} total scores uploaded`
        : `${result.successCount} students processed successfully`;

      toast({
        title: "Excel Upload Success",
        description: successMessage + (result.errorCount > 0 ? ` (${result.errorCount} errors)` : ''),
      });

      if (result.errors && result.errors.length > 0) {
        console.warn("Upload errors:", result.errors);
        toast({
          title: "Upload Warnings",
          description: `${result.errors.slice(0, 3).join(', ')}${result.errors.length > 3 ? '...' : ''}`,
          variant: "destructive"
        });
      }

      // Refresh assessments - invalidate all assessment queries for this class
      queryClient.invalidateQueries({ 
        queryKey: ['/api/admin/assessments']
      });
      // Include all subjects changed by a multi-subject Excel upload.
      queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/class-progress'] });
      queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/classes-progress'] });
      
      // Also invalidate specific subject query if available
      if (scoresSubjectId) {
        queryClient.invalidateQueries({ 
          queryKey: ['/api/admin/assessments', { classId: scoresClassId, subjectId: scoresSubjectId }] 
        });
      }

    } catch (error) {
      console.error("Excel upload error:", error);
      toast({
        title: "Upload Error",
        description: error instanceof Error ? error.message : "Failed to upload Excel file",
        variant: "destructive"
      });
    }

    // Reset file input
    event.target.value = '';
  };

  // Handle Enter key navigation for score inputs
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, currentStudentId: string, currentField: 'firstCA' | 'secondCA' | 'exam') => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      
      const studentsInClass = [...studentsForScores]
        .sort((a, b) => a.studentId.localeCompare(b.studentId));
      const currentIndex = studentsInClass.findIndex(student => student.id === currentStudentId);
      
      // Navigate based on current field and position
      if (currentField === 'firstCA') {
        // Move to next student's firstCA field
        if (currentIndex < studentsInClass.length - 1) {
          const nextStudentId = studentsInClass[currentIndex + 1].id;
          const nextField = document.querySelector(`input[data-student-id="${nextStudentId}"][data-field="firstCA"]`) as HTMLInputElement;
          nextField?.focus();
          nextField?.select();
        }
      } else if (currentField === 'secondCA') {
        // Move to next student's secondCA field  
        if (currentIndex < studentsInClass.length - 1) {
          const nextStudentId = studentsInClass[currentIndex + 1].id;
          const nextField = document.querySelector(`input[data-student-id="${nextStudentId}"][data-field="secondCA"]`) as HTMLInputElement;
          nextField?.focus();
          nextField?.select();
        }
      } else if (currentField === 'exam') {
        // Move to next student's exam field
        if (currentIndex < studentsInClass.length - 1) {
          const nextStudentId = studentsInClass[currentIndex + 1].id;
          const nextField = document.querySelector(`input[data-student-id="${nextStudentId}"][data-field="exam"]`) as HTMLInputElement;
          nextField?.focus();
          nextField?.select();
        }
      }
    }
    // Prevent Tab key from moving horizontally
    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      
      const studentsInClass = [...studentsForScores]
        .sort((a, b) => a.studentId.localeCompare(b.studentId));
      const currentIndex = studentsInClass.findIndex(student => student.id === currentStudentId);
      
      // Tab moves to next student in same column
      if (!e.shiftKey && currentIndex < studentsInClass.length - 1) {
        const nextStudentId = studentsInClass[currentIndex + 1].id;
        const nextField = document.querySelector(`input[data-student-id="${nextStudentId}"][data-field="${currentField}"]`) as HTMLInputElement;
        nextField?.focus();
        nextField?.select();
      } else if (e.shiftKey && currentIndex > 0) {
        // Shift+Tab moves to previous student in same column
        const prevStudentId = studentsInClass[currentIndex - 1].id;
        const prevField = document.querySelector(`input[data-student-id="${prevStudentId}"][data-field="${currentField}"]`) as HTMLInputElement;
        prevField?.focus();
        prevField?.select();
      }
    }
  };

  // Handle download template (legacy - kept for backwards compatibility)
  const handleDownloadTemplate = async () => {
    if (!scoresClassId) {
      toast({
        title: "Error",
        description: "Please select a class first",
        variant: "destructive"
      });
      return;
    }

    try {
      const response = await fetch(`/api/assessments/template/${scoresClassId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('auth_token')}`
        }
      });

      if (!response.ok) {
        throw new Error('Failed to download template');
      }

      // Create blob and download
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `scores_template_${scoresClassId}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      toast({
        title: "Template Downloaded",
        description: "Excel template downloaded with student IDs",
      });

    } catch (error) {
      console.error("Template download error:", error);
      toast({
        title: "Download Error",
        description: "Failed to download template",
        variant: "destructive"
      });
    }
  };

  // Handle download single subject template
  const handleDownloadSingleSubjectTemplate = async () => {
    if (!scoresClassId || !scoresSubjectId) {
      toast({
        title: "Error",
        description: "Please select both class and subject",
        variant: "destructive"
      });
      return;
    }

    try {
      const token = localStorage.getItem('auth_token');
      console.log('🔑 Auth token exists:', !!token);
      
      const response = await fetch(`/api/assessments/template-single/${scoresClassId}/${scoresSubjectId}?session=${encodeURIComponent(scoresSession)}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      console.log('📡 Response status:', response.status);
      
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error('❌ Error response:', errorData);
        throw new Error(errorData.error || 'Failed to download template');
      }

      // Get filename from Content-Disposition header or use default
      const contentDisposition = response.headers.get('Content-Disposition');
      let filename = 'template.xlsx';
      if (contentDisposition) {
        const filenameMatch = contentDisposition.match(/filename="(.+)"/);
        if (filenameMatch) {
          filename = filenameMatch[1];
        }
      }

      // Create blob and download
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      toast({
        title: "Template Downloaded",
        description: `Downloaded ${filename}`,
      });

    } catch (error) {
      console.error("Single subject template download error:", error);
      toast({
        title: "Download Error",
        description: "Failed to download template",
        variant: "destructive"
      });
    }
  };

  // Handle download multi-subject template
  const handleDownloadMultiSubjectTemplate = async () => {
    if (!scoresClassId) {
      toast({
        title: "Error",
        description: "Please select a class first",
        variant: "destructive"
      });
      return;
    }

    try {
      const token = localStorage.getItem('auth_token');
      console.log('🔑 Auth token exists:', !!token);
      
      const response = await fetch(`/api/assessments/template-multi/${scoresClassId}?session=${encodeURIComponent(scoresSession)}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      console.log('📡 Response status:', response.status);
      
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error('❌ Error response:', errorData);
        throw new Error(errorData.error || 'Failed to download template');
      }

      // Get filename from Content-Disposition header or use default
      const contentDisposition = response.headers.get('Content-Disposition');
      let filename = 'template.xlsx';
      if (contentDisposition) {
        const filenameMatch = contentDisposition.match(/filename="(.+)"/);
        if (filenameMatch) {
          filename = filenameMatch[1];
        }
      }

      // Create blob and download
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      toast({
        title: "Template Downloaded",
        description: `Downloaded ${filename} with all subjects in separate tabs`,
      });

    } catch (error) {
      console.error("Multi-subject template download error:", error);
      toast({
        title: "Download Error",
        description: "Failed to download template",
        variant: "destructive"
      });
    }
  };

  const openClassDetails = (classItem: Class) => {
    setSelectedClassForDetails(classItem);
    setClassDetailsTab("subjects");
    setOpenSubjectRegisterKey("");
    setIsClassDetailsDialogOpen(true);
  };



  // Check if current term is third term
  const isThirdTerm = (term: string): boolean => {
    return term.toLowerCase().includes('third') || term.toLowerCase().includes('3rd') || term === '3';
  };

  // Report card generation function
  // New report generation function with popup
  const handleGenerateReport = (student: any) => {
    setSelectedStudentForReport(student);
    setReportTerm(scoresTerm);
    setReportSession(scoresSession);
    setNextTermResumptionDate("");
    setIsReportDialogOpen(true);
  };

  // Generate the actual report card — uses the shared gold template (same as Report Card Management)
  const generateReportCard = async (student: any, nextTermDate: string, term: string, session: string, promotedToClass?: string) => {
    const reportWindow = window.open('', '_blank');
    if (!reportWindow) return;

    // Fetch attendance, behavioral data, and class stats in parallel
    let attendanceDataRaw: any[] = [];
    let behavioralRating: any = null;
    let classStats: Record<string, { classAverage: number; position: number; totalStudents: number }> = {};
    try {
      const [attendanceResp, behavioralResp, classStatsResp] = await Promise.all([
        apiRequest(`/api/admin/attendance/class/${student.classId}?term=${encodeURIComponent(term)}&session=${encodeURIComponent(session)}`).catch(() => []),
        apiRequest(`/api/admin/non-academic-ratings/${student.classId}/${encodeURIComponent(term)}/${encodeURIComponent(session)}`).catch(() => []),
        apiRequest(`/api/admin/class-stats?classId=${encodeURIComponent(student.classId)}&term=${encodeURIComponent(term)}&session=${encodeURIComponent(session)}&studentId=${encodeURIComponent(student.id)}`).catch(() => ({})),
      ]);
      attendanceDataRaw = attendanceResp || [];
      const ratings = behavioralResp || [];
      behavioralRating = ratings.find((r: any) => r.studentId === student.id) || null;
      classStats = classStatsResp || {};
    } catch {
      // silently continue with no extra data
    }

    const studentAttendance = attendanceDataRaw.find((a: any) => a.studentId === student.id);
    const studentClass = (classes as any[]).find((c: any) => c.id === student.classId);
    const attendanceDaysData = (!studentClass?.ignoreAttendance && studentAttendance && studentAttendance.totalDays > 0)
      ? { total: studentAttendance.totalDays, present: studentAttendance.presentDays }
      : null;

    let reportData: {subjects: typeof subjects; scores: typeof classAssessments};
    try {
      const params = new URLSearchParams({classId: student.classId, term, session});
      reportData = await apiRequest(`/api/admin/report-subject-data?${params}`);
    } catch {
      reportWindow.close();
      toast({ title: "Could not load report scores", variant: "destructive" });
      return;
    }

    const subjectsWithScores = reportData.subjects.filter(subject => {
      const a = reportData.scores.find(a => a.studentId === student.id && a.subjectId === subject.id);
      return ((a?.firstCA || 0) + (a?.secondCA || 0) + (a?.exam || 0)) > 0;
    });

    const subjectRows: ReportSubjectRow[] = subjectsWithScores.map(subject => {
      const a = reportData.scores.find(a => a.studentId === student.id && a.subjectId === subject.id);
      const firstCA = Number(a?.firstCA || 0);
      const secondCA = Number(a?.secondCA || 0);
      const exam = Number(a?.exam || 0);
      const total = firstCA + secondCA + exam;
      const { grade, remark } = calculateGrade(total);
      const stat = classStats[subject.id];
      return {
        name: subject.name,
        firstCA,
        secondCA,
        exam,
        total,
        grade,
        remark,
        classAverage: stat?.classAverage ?? null,
        position: stat?.position ?? null,
      };
    });

    const totalMarks = subjectRows.reduce((s, r) => s + r.total, 0);
    const averagePercentage = subjectRows.length ? (totalMarks / (subjectRows.length * 100)) * 100 : 0;
    const principalCommentText = getPrincipalComment(averagePercentage);
    const behavioralInterpretation = getBehavioralInterpretationText(behavioralRating);

    const studentName = formatStudentName(student.user);

    const ageDisplay = student.dateOfBirth ? (() => {
      const b = new Date(student.dateOfBirth);
      const t = new Date();
      if (isNaN(b.getTime()) || b > t) return 'N/A';
      let a = t.getFullYear() - b.getFullYear();
      const m = t.getMonth() - b.getMonth();
      if (m < 0 || (m === 0 && t.getDate() < b.getDate())) a--;
      return (a < 0 || a > 150) ? 'N/A' : a + ' yrs';
    })() : 'N/A';

    const promotionText = promotedToClass === "Graduated"
      ? "🎓 CONGRATULATIONS! Student has successfully GRADUATED from the academy."
      : promotedToClass
        ? `Promoted to ${promotedToClass} for next academic session`
        : "";

    // Get principal signature from the school of this student
    const studentSchool = schools.find((s: any) => s.id === student.class?.schoolId);
    const principalSignatureUrl = studentSchool?.principalSignature || null;

    const reportHTML = generateReportCardHtml({
      studentName,
      studentId: student.studentId,
      className: student.class?.name || '',
      gender: student.gender || 'N/A',
      ageDisplay,
      term,
      session,
      nextTermDate: nextTermDate || null,
      logoUrl: currentLogoUrl || null,
      subjects: subjectRows,
      attendanceDays: attendanceDaysData,
      behavioralRating,
      principalComment: principalCommentText,
      behavioralInterpretation: behavioralInterpretation || null,
      promotionText: promotionText || null,
      principalSignatureUrl,
    });

    reportWindow.document.write(reportHTML);
    reportWindow.document.close();
  };

  if (!user) {
    return <div>Loading...</div>;
  }

  // Direct school selection uses the same isolated navigation page.
  if (user.role === 'admin' && !selectedSchoolId) return <SchoolSelection />;

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
        {/* Header */}
        <header className="bg-white dark:bg-gray-800 shadow-sm border-b">
        <div className="mx-auto w-full px-2 sm:px-4 lg:px-6">
          <div className="flex justify-between items-center h-16">
            {/* Left side - Page title and school info */}
            <div className="flex items-center space-x-2 sm:space-x-4 min-w-0 flex-1">
              <AdminMenuButton />
              <div className="flex items-center space-x-2 min-w-0">
                <div className="min-w-0">
                  <div className="flex items-center space-x-2">
                    <img 
                      src={currentLogoUrl} 
                      alt="Seat of Wisdom Academy Logo" 
                      className="h-6 w-6 sm:h-8 sm:w-8 object-contain rounded-md flex-shrink-0 bg-white p-1" 
                    />
                    <h1 id="admin-page-title" className="text-sm sm:text-xl font-bold text-gray-900 dark:text-white truncate">
                      {activePageLabel}
                    </h1>
                  </div>
                  <div className="hidden sm:block ml-8 sm:ml-10">
                    <p className="text-xs sm:text-sm text-gray-500">
                      {user.role === 'admin' ? 'Main Administrator' : 'Branch Administrator'}
                    </p>
                    {academicInfo && (academicInfo.currentSession || academicInfo.currentTerm) ? (
                      <p className="text-xs text-blue-600 font-medium">
                        {academicInfo.currentSession && academicInfo.currentTerm
                          ? `${academicInfo.currentSession} • ${academicInfo.currentTerm}`
                          : academicInfo.currentSession || academicInfo.currentTerm}
                      </p>
                    ) : (
                      <p className="text-xs text-amber-600 font-medium">
                        2024/2025 • First Term
                      </p>
                    )}
                  </div>
                </div>
              </div>
              
              {/* Active School Display for Main Admin - Hidden on mobile */}
              {user.role === 'admin' && selectedSchoolId && (
                <div className="hidden lg:flex items-center space-x-2">
                  <Select value={selectedSchoolId} onValueChange={selectManagementView}>
                    <SelectTrigger className="w-48" aria-label="School">
                      <div className="flex items-center space-x-2">
                        <Building className="h-4 w-4" />
                        <SelectValue />
                      </div>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={GENERAL_SCHOOL_OPTION}>General School — All Schools</SelectItem>
                      {schools?.map((school) => (
                        <SelectItem key={school.id} value={school.id}>
                          {school.name}
                        </SelectItem>
                      )) || []}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Sub-Admin School Display - Hidden on mobile */}
              {user.role === 'sub-admin' && (
                <div className="hidden lg:flex items-center space-x-2 bg-blue-50 dark:bg-blue-900/20 px-3 py-1 rounded-md border border-blue-200 dark:border-blue-800">
                  <School className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span className="text-sm font-medium text-blue-800 dark:text-blue-200">
                    {schools?.find(s => s.id === (user as any).schoolId)?.name || 'Loading...'}
                  </span>
                </div>
              )}
            </div>

            {/* Right side - Status and User Actions */}
            <div className="flex items-center space-x-1 sm:space-x-4">
              {legacyPending > 0 && (
                <Button variant="outline" size="sm" disabled={legacyRetrying}
                  onClick={() => void retryLegacyWrites()} aria-label="Retry older Firebase changes">
                  {legacyRetrying ? "Retrying…" : `Legacy sync (${legacyPending})`}
                </Button>
              )}
              {/* User Info - Clickable Profile Link */}
              <a 
                href="/portal/profile"
                className="flex min-h-11 items-center space-x-1 sm:space-x-2 text-sm text-gray-700 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
              >
                <User className="h-4 w-4" />
                <span className="hidden md:inline">{user.firstName} {user.lastName}</span>
                <span className="md:hidden text-xs">{user.firstName}</span>
              </a>
              
              {/* PWA Install Button */}
              {canInstall && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button 
                      variant="default" 
                      size="sm"
                      onClick={async () => {
                        const success = await installApp();
                        if (success) {
                          toast({
                            title: "App Installed!",
                            description: "You can now access SOWA Academy from your desktop or home screen."
                          });
                        }
                      }}
                      className="px-2 sm:px-4"
                      aria-label="Install app"
                      data-testid="button-install-app"
                    >
                      <Download className="h-4 w-4" />
                      <span className="hidden sm:inline sm:ml-2">Install App</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>Install as desktop or mobile app</p>
                  </TooltipContent>
                </Tooltip>
              )}

              {/* Logout Button - Icon only on mobile */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button 
                    variant="outline" 
                    size="sm"
                    onClick={logout}
                    aria-label="Logout"
                    className="min-h-11 px-2 sm:px-4"
                  >
                    <LogOut className="h-4 w-4" />
                    <span className="hidden sm:inline sm:ml-2">Logout</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Sign out of your administrator account</p>
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
          
          {user.role === 'sub-admin' && (
            <p className="lg:hidden border-t py-2 text-sm font-medium text-blue-800 dark:text-blue-100">
              {getSchoolName(user.schoolId || '')}
            </p>
          )}

          {/* Mobile School Selector - Shown below header on mobile for admin */}
          {user.role === 'admin' && selectedSchoolId && (
            <div className="lg:hidden pb-3 border-t border-gray-200 dark:border-gray-700 pt-3">
              <Select value={selectedSchoolId} onValueChange={selectManagementView}>
                <SelectTrigger className="w-full" aria-label="School">
                  <div className="flex items-center space-x-2">
                    <Building className="h-4 w-4" />
                    <SelectValue />
                  </div>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={GENERAL_SCHOOL_OPTION}>General School — All Schools</SelectItem>
                  {schools?.map((school) => (
                    <SelectItem key={school.id} value={school.id}>
                      {school.name}
                    </SelectItem>
                  )) || []}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full min-w-0 px-2 py-4 sm:px-4 sm:py-6 lg:px-6">
        <div className="min-w-0 space-y-4 sm:space-y-6">
          {classesError && <RequestError message="Classes could not be refreshed. Any displayed records are from the previous successful load." retry={() => void retryClasses()} busy={fetchingClasses} />}
          {needsSchoolStudents && studentsPending && <div role="status" className="flex gap-1.5 py-3" aria-label="Loading students"><span className="h-2 w-2 rounded-full bg-primary animate-pulse"/><span className="h-2 w-2 rounded-full bg-primary animate-pulse"/><span className="h-2 w-2 rounded-full bg-primary animate-pulse"/></div>}
          {needsSchoolStudents && studentsError && <RequestError message="Students could not be refreshed. The list and counts may be incomplete." retry={() => void retryStudents()} busy={fetchingStudents} />}

          {/* Overview Tab */}
          {user.role === "admin" && activeTab === "subjects" && <SubjectManagementDashboard />}
          {perm('tab_overview') && <AdminPagePanel activePage={activeTab} value="overview" className="space-y-4 sm:space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Total Students</CardTitle>
                  <Users className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <div className="text-2xl font-bold">{studentsLoaded ? allStudents.length : "—"}</div>
                      <p className="text-xs text-muted-foreground">Across all classes</p>
                    </div>
                    <Button 
                      onClick={() => setIsStudentDialogOpen(true)}
                      size="sm"
                      className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700"
                    >
                      <UserPlus className="h-4 w-4 mr-2" />
                      <span className="hidden sm:inline">Add Student</span>
                      <span className="sm:hidden">Add</span>
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                  <CardTitle className="text-sm font-medium">Total Classes</CardTitle>
                  <GraduationCap className="h-4 w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <div className="text-2xl font-bold">{classes.length}</div>
                      <p className="text-xs text-muted-foreground">Active classes</p>
                    </div>
                    <Button 
                      onClick={() => setIsClassDialogOpen(true)}
                      size="sm"
                      className="w-full sm:w-auto bg-green-600 hover:bg-green-700"
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      <span className="hidden sm:inline">Add Class</span>
                      <span className="sm:hidden">Add</span>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Classes Overview */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Classes Overview</CardTitle>
                  <CardDescription>
                    Manage classes and view student distribution
                  </CardDescription>
                </div>
                <Dialog open={isClassDialogOpen} onOpenChange={setIsClassDialogOpen}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <DialogTrigger asChild>
                        <Button>
                          <Plus className="h-4 w-4 mr-2" />
                          Add Class
                        </Button>
                      </DialogTrigger>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>Create a new class with name and description</p>
                    </TooltipContent>
                  </Tooltip>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Create New Class</DialogTitle>
                      <DialogDescription>
                        Add a new class to the system
                      </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                      <div>
                        <Label htmlFor="class-name">Class Name</Label>
                        <Input
                          id="class-name"
                          value={className}
                          onChange={(e) => setClassName(e.target.value)}
                          placeholder="e.g., Grade 5A"
                        />
                      </div>
                      <div>
                        <Label htmlFor="class-description">Description (Optional)</Label>
                        <Textarea
                          id="class-description"
                          value={classDescription}
                          onChange={(e) => setClassDescription(e.target.value)}
                          placeholder="Optional description for this class..."
                        />
                      </div>
                      <Button 
                        onClick={() => createClassMutation.mutate({ name: className, description: classDescription })}
                        disabled={!className || createClassMutation.isPending}
                        className="w-full"
                      >
                        {createClassMutation.isPending ? "Creating..." : "Create Class"}
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {sortClassesByOrder(classes).map((classItem, index, sortedClasses) => {
                    const studentsInClass = allStudents.filter(s => s.classId === classItem.id);
                    return (
                      <Card key={classItem.id} className="hover:shadow-md transition-shadow">
                        <CardHeader className="pb-3">
                          <div className="flex items-center justify-between">
                            <CardTitle className="text-lg">{classItem.name}</CardTitle>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-mono bg-blue-100 text-blue-800 px-2 py-1 rounded">
                                {classItem.id}
                              </span>
                              <div className="flex flex-col">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => moveClassOrder(classItem, 'up')}
                                  disabled={index === 0 || reorderClassesMutation.isPending}
                                  className="h-4 w-6 p-0"
                                  data-testid={`button-class-up-${classItem.id}`}
                                >
                                  <ChevronUp className="h-3 w-3" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => moveClassOrder(classItem, 'down')}
                                  disabled={index === sortedClasses.length - 1 || reorderClassesMutation.isPending}
                                  className="h-4 w-6 p-0"
                                  data-testid={`button-class-down-${classItem.id}`}
                                >
                                  <ChevronDown className="h-3 w-3" />
                                </Button>
                              </div>
                              {user?.role === 'admin' && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        setSelectedClassForDeletion(classItem);
                                        setIsDeleteClassDialogOpen(true);
                                      }}
                                      className="h-7 w-7 p-0 text-red-600 hover:text-red-700 hover:bg-red-50"
                                      data-testid={`button-delete-class-${classItem.id}`}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p>Delete this class</p>
                                  </TooltipContent>
                                </Tooltip>
                              )}
                            </div>
                          </div>
                          <CardDescription>
                            {classItem.description || `Class in ${classItem.school?.name || 'Unknown School'}`}
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-2">
                              <Users className="h-4 w-4 text-gray-500" />
                              <span className="text-sm font-medium">{studentsLoaded ? studentsInClass.length : "—"} students</span>
                            </div>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button 
                                  variant="outline" 
                                  size="sm"
                                  onClick={() => openClassDetails(classItem)}
                                >
                                  View Details
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>
                                <p>View enrolled students and manage class details</p>
                              </TooltipContent>
                            </Tooltip>
                          </div>
                          {studentsInClass.length > 0 && (
                            <div className="mt-3 pt-3 border-t">
                              <p className="text-xs text-gray-500 mb-1">Students:</p>
                              <div className="space-y-1">
                                {studentsInClass.slice(0, 3).map((student) => (
                                  <div key={student.id} className="text-xs text-gray-700 dark:text-gray-300">
                                    {formatStudentName(student.user)} ({student.studentId})
                                  </div>
                                ))}
                                {studentsInClass.length > 3 && (
                                  <div className="text-xs text-gray-500">
                                    +{studentsInClass.length - 3} more...
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </CardContent>
            </Card>


          </AdminPagePanel>}

          {/* Students Tab - Class-based viewing */}
          <AdminPagePanel activePage={activeTab} value="students" className="space-y-6 table-container">

            {/* ── Pending Name-Change Requests (Main Admin only) ─────────────── */}
            {user?.role === 'admin' && pendingNameChangeCount > 0 && (
              <Card className="border-l-4 border-l-amber-500">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-[11px] font-bold text-white">
                      {pendingNameChangeCount}
                    </span>
                    Pending Name-Change Requests
                  </CardTitle>
                  <CardDescription>
                    Sub-admin name edits require your approval before they are applied to student records.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3">
                    {nameChangeRequests.map((req: any) => (
                      <div key={req.id} className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/20 p-4 space-y-3">
                        {/* Header row */}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <div className="font-medium text-gray-800 dark:text-gray-200">
                            Student ID: <span className="font-mono">{req.sowaId ?? req.studentDbId?.slice(0, 8)}</span>
                          </div>
                          <div className="text-xs text-gray-500">
                            Requested by <strong>{req.requesterFirstName} {req.requesterLastName}</strong>
                            {req.schoolName ? ` (${req.schoolName})` : ''}
                            {' · '}
                            {new Date(req.createdAt).toLocaleDateString()}
                          </div>
                        </div>

                        {/* Name diff */}
                        <div className="grid grid-cols-3 gap-2 text-sm">
                          <div className="space-y-1">
                            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide">First Name</div>
                            <div className="text-red-600 line-through">{req.oldFirstName}</div>
                            <div className="text-green-700 font-medium">{req.newFirstName}</div>
                          </div>
                          <div className="space-y-1">
                            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Last Name</div>
                            <div className="text-red-600 line-through">{req.oldLastName}</div>
                            <div className="text-green-700 font-medium">{req.newLastName}</div>
                          </div>
                          <div className="space-y-1">
                            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Middle Name</div>
                            <div className="text-red-600 line-through">{req.oldMiddleName || '—'}</div>
                            <div className="text-green-700 font-medium">{req.newMiddleName || '—'}</div>
                          </div>
                        </div>

                        {/* Reviewer note */}
                        <div>
                          <textarea
                            className="w-full rounded border border-gray-300 dark:border-gray-700 text-xs px-2 py-1 bg-white dark:bg-gray-900 resize-none"
                            rows={2}
                            placeholder="Optional note to sub-admin…"
                            value={nameChangeReviewNotes[req.id] ?? ''}
                            onChange={(e) => setNameChangeReviewNotes(prev => ({ ...prev, [req.id]: e.target.value }))}
                          />
                        </div>

                        {/* Action buttons */}
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            className="bg-green-600 hover:bg-green-700 text-white"
                            disabled={reviewNameChangeMutation.isPending && nameChangeReviewingId === req.id}
                            onClick={() => {
                              setNameChangeReviewingId(req.id);
                              reviewNameChangeMutation.mutate({
                                id: req.id,
                                action: 'approved',
                                reviewerNotes: nameChangeReviewNotes[req.id],
                              });
                            }}
                          >
                            {reviewNameChangeMutation.isPending && nameChangeReviewingId === req.id ? 'Approving…' : 'Approve'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="border-red-400 text-red-600 hover:bg-red-50"
                            disabled={reviewNameChangeMutation.isPending && nameChangeReviewingId === req.id}
                            onClick={() => {
                              setNameChangeReviewingId(req.id);
                              reviewNameChangeMutation.mutate({
                                id: req.id,
                                action: 'rejected',
                                reviewerNotes: nameChangeReviewNotes[req.id],
                              });
                            }}
                          >
                            Reject
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Student Management</CardTitle>
                  <CardDescription>
                    Select a class to view and manage students
                  </CardDescription>
                </div>
                <div className="flex gap-2 flex-col sm:flex-row">
                  <Button 
                    onClick={() => setIsBatchUploadDialogOpen(true)}
                    variant="outline"
                    className="w-full sm:w-auto"
                    data-testid="button-batch-upload"
                  >
                    <Upload className="h-4 w-4 mr-2" />
                    <span className="hidden sm:inline">Batch Upload</span>
                    <span className="sm:hidden">Batch</span>
                  </Button>
                  
                  <Button 
                    onClick={() => setIsStudentDialogOpen(true)}
                    className="w-full sm:w-auto"
                    data-testid="button-add-student"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Add Student
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {/* Global offline students banner */}
                {offlineStudents.length > 0 && (
                  <div className="mb-3 flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                    <AlertCircle className="h-3 w-3 shrink-0" />
                    {offlineStudents.length} student(s) pending sync — visible in their class once connectivity returns
                  </div>
                )}

                <div className="mb-4">
                  <StudentClassListDownload key={selectedSchoolId || user?.schoolId} schoolId={selectedSchoolId || user?.schoolId || ""} schoolName={getSchoolName(selectedSchoolId || user?.schoolId || "")} classes={sortClassesByOrder(classes)} selectedClassId={selectedClassForStudents} students={allStudents} ready={studentsLoaded && !studentsError && !classesError && !fetchingStudents && !fetchingClasses} loading={studentsPending || fetchingStudents || fetchingClasses} />
                </div>
                {/* Class Selection */}
                <div className="mb-6">
                  <Label htmlFor="class-select">Select Class to View Students</Label>
                  <Select
                    value={selectedClassForStudents}
                    onValueChange={(classId) => {
                      setSelectedClassForStudents(classId);
                      setSelectedStudentsForClassChange(new Set());
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Choose a class to view students..." />
                    </SelectTrigger>
                    <SelectContent>
                      {sortClassesByOrder(classes).map((classItem) => (
                        <SelectItem key={classItem.id} value={classItem.id}>
                          {classItem.name} ({studentsLoaded ? studentsForClassTab.filter(s => s.classId === classItem.id).length + offlineStudents.filter(s => s.classId === classItem.id).length : "—"} students)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="mb-4">
                    <Label htmlFor="student-search">Search students {selectedClassForStudents ? "in this class" : "across all classes"}</Label>
                    <div className="relative mt-1">
                      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="student-search"
                        value={studentSearchQuery}
                        onChange={(event) => setStudentSearchQuery(event.target.value)}
                        placeholder="Search by student name or SOWA ID"
                        className="pl-9 pr-9"
                        data-testid="input-search-students"
                      />
                      {studentSearchQuery && (
                        <button type="button" aria-label="Clear student search" className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" onClick={() => setStudentSearchQuery("")}>
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                {/* Cross-class search: show matches without changing the class filter. */}
                {!selectedClassForStudents && studentSearchQuery.trim() && (
                  <div className="mb-4 rounded-lg border divide-y" data-testid="global-student-search-results">
                    <div className="px-3 py-2 text-xs text-muted-foreground">
                      {studentsLoaded ? globalStudentSearchResults.length : "—"} matching students
                    </div>
                    {globalStudentSearchResults.map(student => {
                      const studentClass = classes.find(c => c.id === student.classId);
                      const studentSchool = schools.find(s => s.id === studentClass?.schoolId);
                      return (
                        <div key={student.id} className="flex items-center justify-between gap-3 px-3 py-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">
                              {[student.user?.firstName, student.user?.middleName, student.user?.lastName].filter(Boolean).join(" ")}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {student.studentId} · {studentClass?.name || "Class unknown"}{studentSchool ? ` · ${studentSchool.name}` : ""}
                            </p>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => openEditStudent(student)}>
                            <Edit className="mr-1 h-3 w-3" /> Edit
                          </Button>
                        </div>
                      );
                    })}
                    {studentsLoaded && globalStudentSearchResults.length === 0 && (
                      <p className="px-3 py-4 text-sm text-muted-foreground">No matching students. Try a different name or SOWA ID.</p>
                    )}
                  </div>
                )}

                {/* Students List - Compact mobile-friendly */}
                {selectedClassForStudents ? (
                  <>
                  {/* Select-all bar + Change Class action */}
                  {(() => {
                    const classStudentsList = displayedClassStudents;
                    const allSelected = classStudentsList.length > 0 && classStudentsList.every(s => selectedStudentsForClassChange.has(s.id));
                    return (
                      <div className="flex flex-wrap items-center gap-3 mb-2">
                        <label className="flex items-center gap-2 cursor-pointer select-none text-sm text-muted-foreground">
                          <input
                            type="checkbox"
                            className="w-4 h-4 rounded"
                            checked={allSelected}
                            onChange={() => {
                              if (allSelected) {
                                setSelectedStudentsForClassChange(new Set());
                              } else {
                                setSelectedStudentsForClassChange(new Set(classStudentsList.map(s => s.id)));
                              }
                            }}
                          />
                          Select all
                        </label>
                        {perm('students_view_withdrawn') && (
                          <label className="flex items-center gap-2 cursor-pointer select-none text-sm text-muted-foreground" data-testid="toggle-show-inactive-students">
                            <input
                              type="checkbox"
                              className="w-4 h-4 rounded"
                              checked={showInactiveStudents}
                              onChange={(e) => { setShowInactiveStudents(e.target.checked); setSelectedStudentsForClassChange(new Set()); }}
                            />
                            Show inactive
                          </label>
                        )}
                        {selectedStudentsForClassChange.size > 0 && (
                          <Button
                            size="sm"
                            className="h-7 px-3 text-xs bg-blue-600 hover:bg-blue-700 text-white"
                            onClick={() => { setTargetClassForChange(""); setCarryScoresOnChange(false); setIsChangeClassDialogOpen(true); }}
                          >
                            Change Class ({selectedStudentsForClassChange.size})
                          </Button>
                        )}
                        {perm('tab_students') && selectedStudentsForClassChange.size > 0 && (
                          <Button variant="destructive" size="sm" className="min-h-11" data-testid="button-batch-deactivate"
                            disabled={deactivateStudentsMutation.isPending || !selectedClassStudents.some(s => selectedStudentsForClassChange.has(s.id) && s.user?.isActive !== false)}
                            onClick={() => setDeactivationSelection({ classId: selectedClassForStudents, students: selectedClassStudents.filter(s => selectedStudentsForClassChange.has(s.id) && s.user?.isActive !== false) })}>
                            Deactivate selected
                          </Button>
                        )}
                        {selectedStudentsForClassChange.size > 0 && (
                          <button className="text-xs text-muted-foreground underline" onClick={() => setSelectedStudentsForClassChange(new Set())}>
                            Clear
                          </button>
                        )}
                      </div>
                    );
                  })()}
                  <div className="border rounded-lg divide-y divide-gray-200 dark:divide-gray-700">
                    {displayedClassStudents
                      .map((student) => {
                        const isActive = student.user?.isActive ?? true;
                        const isChecked = selectedStudentsForClassChange.has(student.id);
                        return (
                        <div key={student.id} className={`flex items-center justify-between px-3 py-2 gap-2 ${!isActive ? 'opacity-60 bg-gray-50 dark:bg-gray-800/40' : ''} ${isChecked ? 'bg-blue-50 dark:bg-blue-900/20' : ''}`}>
                          <input
                            type="checkbox"
                            className="w-4 h-4 rounded shrink-0"
                            checked={isChecked}
                            onChange={() => {
                              const next = new Set(selectedStudentsForClassChange);
                              if (isChecked) next.delete(student.id); else next.add(student.id);
                              setSelectedStudentsForClassChange(next);
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="text-sm font-medium text-gray-900 dark:text-white break-words whitespace-normal">
                                {formatStudentName(student.user)}
                              </p>
                              {!isActive && <span className="text-[10px] bg-red-100 text-red-700 px-1 rounded shrink-0">Inactive</span>}
                            </div>
                            <p className="text-xs text-gray-500">{student.studentId}</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openEditStudent(student)}
                              className="h-7 px-2 text-xs"
                              data-testid={`button-edit-student-${student.id}`}
                            >
                              <Edit className="h-3 w-3 sm:mr-1" />
                              <span className="hidden sm:inline">Edit</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => updateStudentMutation.mutate({ id: student.id, isActive: !isActive })}
                              disabled={updateStudentMutation.isPending}
                              className={`h-7 px-2 text-xs ${isActive ? 'text-orange-600 hover:bg-orange-50' : 'text-green-600 hover:bg-green-50'}`}
                              title={isActive ? 'Deactivate student' : 'Activate student'}
                            >
                              {isActive ? <UserX className="h-3 w-3 sm:mr-1" /> : <UserCheck className="h-3 w-3 sm:mr-1" />}
                              <span className="hidden sm:inline">{isActive ? 'Deactivate' : 'Activate'}</span>
                            </Button>
                            {perm('students_delete') && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setSelectedStudentForDeletion(student);
                                  setIsDeleteStudentDialogOpen(true);
                                }}
                                className="h-7 px-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                                data-testid={`button-delete-student-${student.id}`}
                              >
                                <Trash2 className="h-3 w-3 sm:mr-1" />
                                <span className="hidden sm:inline">Delete</span>
                              </Button>
                            )}
                          </div>
                        </div>
                        );
                      })}
                    {offlineStudents
                      .filter(s => s.classId === selectedClassForStudents && matchesPendingStudentSearch(s))
                      .map((student) => (
                        <div key={student.offlineId} className="flex items-center justify-between px-3 py-2 gap-2 bg-amber-50 dark:bg-amber-900/20 border-l-2 border-l-amber-400" data-testid={`row-pending-student-${student.offlineId}`}>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="text-sm font-medium text-gray-900 dark:text-white break-words whitespace-normal">
                                {formatStudentName(student)}
                              </p>
                              <span className="text-[10px] bg-amber-100 text-amber-700 dark:bg-amber-800 dark:text-amber-200 px-1.5 py-0.5 rounded-full shrink-0 font-medium">Pending Sync</span>
                            </div>
                            <p className="text-xs text-gray-500">—</p>
                          </div>
                        </div>
                      ))}
                    {extraPendingStudents
                      .filter(s => s.classId === selectedClassForStudents && matchesPendingStudentSearch(s))
                      .map((student) => {
                        const isFailed = student.__status === 'failed';
                        return (
                          <div key={student.offlineId} className={`flex items-center justify-between px-3 py-2 gap-2 border-l-2 ${isFailed ? 'bg-red-50 dark:bg-red-900/20 border-l-red-400' : 'bg-blue-50 dark:bg-blue-900/20 border-l-blue-400'}`} data-testid={`row-${student.__status}-student-${student.offlineId}`}>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className="text-sm font-medium text-gray-900 dark:text-white break-words whitespace-normal">
                                  {formatStudentName(student)}
                                </p>
                                {isFailed ? (
                                  <span className="text-[10px] bg-red-100 text-red-700 dark:bg-red-800 dark:text-red-200 px-1.5 py-0.5 rounded-full shrink-0 font-medium">Failed</span>
                                ) : (
                                  <span className="text-[10px] bg-blue-100 text-blue-700 dark:bg-blue-800 dark:text-blue-200 px-1.5 py-0.5 rounded-full shrink-0 font-medium">Saving…</span>
                                )}
                              </div>
                              <p className="text-xs text-gray-500 truncate" title={student.__error}>{isFailed ? (student.__error || 'Submission failed') : '—'}</p>
                            </div>
                            {isFailed && (
                              <div className="flex items-center gap-1 shrink-0">
                                <Button size="sm" variant="ghost" onClick={() => retryFailedStudent(student.offlineId)} data-testid={`button-retry-student-${student.offlineId}`}>Retry</Button>
                                <Button size="sm" variant="ghost" className="text-red-600" onClick={() => discardFailedStudent(student.offlineId)} data-testid={`button-discard-student-${student.offlineId}`}>Discard</Button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    {studentsLoaded && displayedClassStudents.length === 0 && offlineStudents.filter(s => s.classId === selectedClassForStudents && matchesPendingStudentSearch(s)).length === 0 && extraPendingStudents.filter(s => s.classId === selectedClassForStudents && matchesPendingStudentSearch(s)).length === 0 && (
                      <div className="text-center py-8">
                        <Users className="h-12 w-12 text-gray-400 mx-auto mb-4" />
                        <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">{studentSearchQuery.trim() ? "No matching students" : "No students in this class"}</h3>
                        <p className="text-gray-500">{studentSearchQuery.trim() ? "Try a different name or SOWA ID." : 'Click "Add Student" to create the first student'}</p>
                      </div>
                    )}
                  </div>
                  </>
                ) : (
                  <div className="text-center py-12 border rounded-lg bg-gray-50 dark:bg-gray-800/50">
                    <School className="h-16 w-16 text-gray-400 mx-auto mb-4" />
                    <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">Select a Class</h3>
                    <p className="text-gray-500">Choose a class from the dropdown above to view and manage students</p>
                  </div>
                )}
              </CardContent>
            </Card>

            {perm('students_view_graduated') && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <GraduationCap className="h-5 w-5 text-green-600" />
                    Graduated Students
                  </CardTitle>
                  <CardDescription>Students who completed the final class, grouped by session &amp; term</CardDescription>
                </CardHeader>
                <CardContent>
                  {graduatedStudentsLoading ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
                    </div>
                  ) : graduatedStudents.length === 0 ? (
                    <p className="text-sm text-gray-500 text-center py-6">No graduated students yet</p>
                  ) : (
                    <div className="space-y-4">
                      {groupStudentsBySessionTerm(graduatedStudents).map(([groupKey, students]) => (
                        <div key={groupKey} className="border rounded-lg">
                          <div className="px-3 py-2 bg-green-50 dark:bg-green-900/20 border-b font-medium text-sm text-green-800 dark:text-green-300">
                            {groupKey} ({students.length})
                          </div>
                          <div className="divide-y divide-gray-100 dark:divide-gray-800">
                            {students.map((student) => (
                              <div key={student.id} className="flex items-center justify-between px-3 py-2 gap-2">
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{student.user?.name}</p>
                                  <p className="text-xs text-gray-500 truncate">{student.studentId} • {student.class?.name}</p>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Rollback Promotions — main admin only */}
            {user?.role === 'admin' && (
              <Card>
                <CardHeader
                  className="cursor-pointer select-none"
                  onClick={() => setRollbackOpen(v => !v)}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base">
                        <RefreshCw className="h-5 w-5 text-orange-500" />
                        Rollback Promotions
                      </CardTitle>
                      <CardDescription>Undo accidental promotions — move students back to their correct class</CardDescription>
                    </div>
                    {rollbackOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                  </div>
                </CardHeader>

                {rollbackOpen && (
                  <CardContent className="space-y-4">
                    {/* Filters */}
                    <div className="flex flex-wrap gap-3 items-end">
                      <div className="space-y-1">
                        <Label className="text-xs">Term</Label>
                        <Select value={rollbackTerm} onValueChange={setRollbackTerm}>
                          <SelectTrigger className="w-40 h-8 text-sm">
                            <SelectValue placeholder="Select term…" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="First Term">First Term</SelectItem>
                            <SelectItem value="Second Term">Second Term</SelectItem>
                            <SelectItem value="Third Term">Third Term</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Session</Label>
                        <Select value={rollbackSession} onValueChange={setRollbackSession}>
                          <SelectTrigger className="w-40 h-8 text-sm">
                            <SelectValue placeholder="Select session…" />
                          </SelectTrigger>
                          <SelectContent>
                            {academicSessions.map(s => (
                              <SelectItem key={s.id} value={s.sessionYear}>{s.sessionYear}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {!selectedSchoolId && (
                        <p className="text-xs text-amber-600 self-end pb-1">Select a school at the top of the page first.</p>
                      )}
                    </div>

                    {/* Results */}
                    {mismatchLoading && (
                      <div className="flex items-center gap-2 py-6 justify-center text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" /> Checking for mismatches…
                      </div>
                    )}

                    {mismatchEnabled && !mismatchLoading && mismatchData && (
                      <>
                        {mismatchData.mismatched.length === 0 && mismatchData.noHistory.length === 0 && (
                          <div className="text-center py-8 text-sm text-muted-foreground">
                            <CheckCircle className="h-8 w-8 mx-auto mb-2 text-green-500 opacity-70" />
                            All students are in their correct class for this term and session.
                          </div>
                        )}

                        {/* Auto-detected mismatches */}
                        {mismatchData.mismatched.length > 0 && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <p className="text-sm font-medium">
                                Students in wrong class
                                <span className="ml-1.5 text-xs bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full">{mismatchData.mismatched.length}</span>
                              </p>
                              <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                                <input
                                  type="checkbox"
                                  className="w-3.5 h-3.5"
                                  checked={mismatchData.mismatched.every(s => selectedRollbackIds.has(s.id))}
                                  onChange={() => {
                                    const allIds = mismatchData.mismatched.map(s => s.id);
                                    const allSelected = allIds.every(id => selectedRollbackIds.has(id));
                                    setSelectedRollbackIds(prev => {
                                      const next = new Set(prev);
                                      allIds.forEach(id => allSelected ? next.delete(id) : next.add(id));
                                      return next;
                                    });
                                  }}
                                />
                                Select all
                              </label>
                            </div>
                            <div className="rounded-md border overflow-x-auto">
                              <Table>
                                <TableHeader>
                                  <TableRow className="bg-muted/40">
                                    <TableHead className="w-8 text-center"></TableHead>
                                    <TableHead>Student</TableHead>
                                    <TableHead>Current Class</TableHead>
                                    <TableHead>Move Back To</TableHead>
                                    <TableHead>Status</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {mismatchData.mismatched.map(s => (
                                    <TableRow key={s.id} className={selectedRollbackIds.has(s.id) ? 'bg-orange-50 dark:bg-orange-950/20' : ''}>
                                      <TableCell className="text-center">
                                        <input
                                          type="checkbox"
                                          className="w-3.5 h-3.5"
                                          checked={selectedRollbackIds.has(s.id)}
                                          onChange={() => {
                                            setSelectedRollbackIds(prev => {
                                              const next = new Set(prev);
                                              next.has(s.id) ? next.delete(s.id) : next.add(s.id);
                                              return next;
                                            });
                                          }}
                                        />
                                      </TableCell>
                                      <TableCell>
                                        <p className="text-sm font-medium">{formatStudentName(s)}</p>
                                        <p className="text-xs text-muted-foreground">{s.studentId}</p>
                                      </TableCell>
                                      <TableCell className="text-sm text-muted-foreground">{s.currentClassName}</TableCell>
                                      <TableCell className="text-sm font-medium text-green-700">{s.resolvedClassName}</TableCell>
                                      <TableCell>
                                        {s.status === 'graduated' ? (
                                          <Badge className="bg-green-100 text-green-800 text-[10px]">Graduated</Badge>
                                        ) : (
                                          <Badge className="bg-orange-100 text-orange-800 text-[10px]">Promoted</Badge>
                                        )}
                                      </TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            </div>
                          </div>
                        )}

                        {/* No-history students */}
                        {mismatchData.noHistory.length > 0 && (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center gap-3 justify-between">
                              <p className="text-sm font-medium">
                                Students with no score history
                                <span className="ml-1.5 text-xs bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded-full">{mismatchData.noHistory.length}</span>
                              </p>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-xs text-muted-foreground">Set all to:</span>
                                <Select
                                  value=""
                                  onValueChange={classId => {
                                    setNoHistoryTargets(prev => {
                                      const next = new Map(prev);
                                      mismatchData.noHistory.forEach(s => next.set(s.id, classId));
                                      return next;
                                    });
                                    setSelectedRollbackIds(prev => {
                                      const next = new Set(prev);
                                      mismatchData.noHistory.forEach(s => next.add(s.id));
                                      return next;
                                    });
                                  }}
                                >
                                  <SelectTrigger className="h-7 text-xs w-44">
                                    <SelectValue placeholder="Choose class…" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {sortClassesByOrder(classes).map(c => (
                                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            </div>
                            <div className="rounded-md border overflow-x-auto">
                              <Table>
                                <TableHeader>
                                  <TableRow className="bg-muted/40">
                                    <TableHead className="w-8 text-center"></TableHead>
                                    <TableHead>Student</TableHead>
                                    <TableHead>Current Class</TableHead>
                                    <TableHead>Move To</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {mismatchData.noHistory.map(s => (
                                    <TableRow key={s.id} className={selectedRollbackIds.has(s.id) ? 'bg-orange-50 dark:bg-orange-950/20' : ''}>
                                      <TableCell className="text-center">
                                        <input
                                          type="checkbox"
                                          className="w-3.5 h-3.5"
                                          disabled={!noHistoryTargets.get(s.id)}
                                          checked={selectedRollbackIds.has(s.id)}
                                          onChange={() => {
                                            if (!noHistoryTargets.get(s.id)) return;
                                            setSelectedRollbackIds(prev => {
                                              const next = new Set(prev);
                                              next.has(s.id) ? next.delete(s.id) : next.add(s.id);
                                              return next;
                                            });
                                          }}
                                        />
                                      </TableCell>
                                      <TableCell>
                                        <p className="text-sm font-medium">{formatStudentName(s)}</p>
                                        <p className="text-xs text-muted-foreground">{s.studentId}</p>
                                      </TableCell>
                                      <TableCell className="text-sm text-muted-foreground">{s.currentClassName}</TableCell>
                                      <TableCell>
                                        <Select
                                          value={noHistoryTargets.get(s.id) ?? ''}
                                          onValueChange={classId => {
                                            setNoHistoryTargets(prev => {
                                              const next = new Map(prev);
                                              next.set(s.id, classId);
                                              return next;
                                            });
                                          }}
                                        >
                                          <SelectTrigger className="h-7 text-xs w-44">
                                            <SelectValue placeholder="Choose class…" />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {sortClassesByOrder(classes).map(c => (
                                              <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                                            ))}
                                          </SelectContent>
                                        </Select>
                                      </TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                            </div>
                          </div>
                        )}

                        {/* Confirm button */}
                        {(mismatchData.mismatched.length > 0 || mismatchData.noHistory.length > 0) && (
                          <div className="flex justify-end pt-2">
                            <AlertDialog open={rollbackConfirmOpen} onOpenChange={setRollbackConfirmOpen}>
                              <AlertDialogTrigger asChild>
                                <Button
                                  size="sm"
                                  disabled={selectedRollbackIds.size === 0 || rollbackMutation.isPending}
                                  className="bg-orange-600 hover:bg-orange-700 text-white"
                                >
                                  {rollbackMutation.isPending ? (
                                    <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> Moving…</>
                                  ) : (
                                    <><RefreshCw className="h-3 w-3 mr-1.5" /> Move Back {selectedRollbackIds.size > 0 ? `(${selectedRollbackIds.size})` : ''}</>
                                  )}
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Move students back?</AlertDialogTitle>
                                  <AlertDialogDescription asChild>
                                    <div className="space-y-2 text-sm text-muted-foreground">
                                      <p>The following {selectedRollbackIds.size} student(s) will be moved back and set to active. This cannot be undone automatically.</p>
                                      <div className="max-h-48 overflow-y-auto rounded border divide-y text-xs">
                                        {mismatchData.mismatched
                                          .filter(s => selectedRollbackIds.has(s.id))
                                          .map(s => (
                                            <div key={s.id} className="flex items-center justify-between px-2 py-1 gap-2">
                                              <span className="font-medium break-words whitespace-normal">{formatStudentName(s)}</span>
                                              <span className="text-muted-foreground shrink-0">{s.currentClassName} → {s.resolvedClassName}</span>
                                            </div>
                                          ))}
                                        {mismatchData.noHistory
                                          .filter(s => selectedRollbackIds.has(s.id) && noHistoryTargets.get(s.id))
                                          .map(s => (
                                            <div key={s.id} className="flex items-center justify-between px-2 py-1 gap-2">
                                              <span className="font-medium break-words whitespace-normal">{formatStudentName(s)}</span>
                                              <span className="text-muted-foreground shrink-0">{s.currentClassName} → {classes.find(c => c.id === noHistoryTargets.get(s.id))?.name ?? '?'}</span>
                                            </div>
                                          ))}
                                      </div>
                                    </div>
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                                  <AlertDialogAction
                                    className="bg-orange-600 hover:bg-orange-700"
                                    onClick={() => {
                                      const autoMoves = mismatchData.mismatched
                                        .filter(s => selectedRollbackIds.has(s.id))
                                        .map(s => ({ studentId: s.id, targetClassId: s.resolvedClassId }));
                                      const manualMoves = mismatchData.noHistory
                                        .filter(s => selectedRollbackIds.has(s.id) && noHistoryTargets.get(s.id))
                                        .map(s => ({ studentId: s.id, targetClassId: noHistoryTargets.get(s.id)! }));
                                      rollbackMutation.mutate([...autoMoves, ...manualMoves]);
                                    }}
                                  >
                                    Move Back
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </div>
                        )}
                      </>
                    )}

                    {mismatchEnabled && !mismatchLoading && !mismatchData && (
                      <p className="text-sm text-muted-foreground text-center py-4">Select a term and session to check for promotion mismatches.</p>
                    )}
                  </CardContent>
                )}
              </Card>
            )}

            {perm('students_view_withdrawn') && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <UserX className="h-5 w-5 text-red-600" />
                    Inactive (Withdrawn) Students
                  </CardTitle>
                  <CardDescription>Students withdrawn from the academy, grouped by session &amp; term</CardDescription>
                </CardHeader>
                <CardContent>
                  {withdrawnStudentsLoading ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
                    </div>
                  ) : withdrawnStudents.length === 0 ? (
                    <p className="text-sm text-gray-500 text-center py-6">No withdrawn students</p>
                  ) : (
                    <div className="space-y-4">
                      {groupStudentsBySessionTerm(withdrawnStudents).map(([groupKey, students]) => (
                        <div key={groupKey} className="border rounded-lg">
                          <div className="px-3 py-2 bg-red-50 dark:bg-red-900/20 border-b font-medium text-sm text-red-800 dark:text-red-300">
                            {groupKey} ({students.length})
                          </div>
                          <div className="divide-y divide-gray-100 dark:divide-gray-800">
                            {students.map((student) => (
                              <div key={student.id} className="flex items-center justify-between px-3 py-2 gap-2">
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{student.user?.name}</p>
                                  <p className="text-xs text-gray-500 truncate">{student.studentId} • {student.class?.name}</p>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </AdminPagePanel>

          {/* Scores Management Tab */}
          <AdminPagePanel activePage={activeTab} value="scores" className="space-y-4 table-container">
            {classSubjectsError && <RequestError message="Subjects for this class could not be loaded." retry={() => void retryClassSubjects()} busy={fetchingClassSubjects} />}
            {scoresClassId && scoreStudentsError && <RequestError message="Student list for this class could not be loaded." retry={() => { if (isHistoricalScores) void retryHistoricalStudents(); else void currentScoreRoster.refetch(); }} />}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
                      <BookOpen className="h-5 w-5 text-primary" />
                      Score Entry
                    </CardTitle>
                    <CardDescription className="mt-0.5 text-xs">
                      CA1 /20 · CA2 /20 · Exam /60 · Total /100
                    </CardDescription>
                  </div>
                  {scoresClassId && scoresSubjectId && scoresTerm && scoresSession && (
                    <div className="text-right shrink-0">
                      <p className="text-xs text-muted-foreground">{scoresTerm}</p>
                      <p className="text-xs font-medium">{scoresSession}</p>
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent className="px-3 sm:px-6 pt-0 pb-4">
                {/* One green completion bar for every subject in the class.
                    It remains visible when switching the selected subject. */}
                {scoresClassId && scoresTerm && scoresSession && (
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 p-3 sm:p-4 mb-4"
                    data-testid="class-score-entry-progress">
                    <div className="flex items-end justify-between gap-2 mb-2">
                      <div>
                        <p className="text-sm font-semibold">Overall Class Score Entry</p>
                        <p className="text-xs text-muted-foreground">
                          Across all subjects in {classes.find((c: any) => c.id === scoresClassId)?.name || "this class"}
                        </p>
                      </div>
                      <span className="text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums"
                        data-testid="class-score-entry-percentage">
                        {isClassScoreProgressLoading && !classScoreProgress ? "…" :
                          classScoreProgressError ? "—" : `${classScoreProgress?.percent ?? 0}%`}
                      </span>
                    </div>
                    <div role="progressbar" aria-label="Overall class assessment components saved"
                      aria-valuemin={0} aria-valuemax={100}
                      aria-valuenow={classScoreProgress?.percent ?? 0}
                      className="h-3 sm:h-4 w-full rounded-full bg-emerald-100 dark:bg-emerald-950 overflow-hidden">
                      <div className="h-full rounded-full bg-green-600 transition-[width] duration-700 ease-out"
                        style={{ width: `${Math.max(0, Math.min(100, classScoreProgress?.percent ?? 0))}%` }} />
                    </div>
                    <p className="text-xs text-muted-foreground mt-2">
                      {classScoreProgressError
                        ? "Unable to load class progress. Please refresh."
                        : isClassScoreProgressLoading && !classScoreProgress
                          ? "Checking saved CA1, CA2 and exam marks across every subject…"
                          : "Progress updates automatically as scores are saved"}
                    </p>
                    {classScoreProgress?.historical && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">
                        Historical progress uses the available past-session roster and may omit students with no surviving enrolment records.
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground mt-1">
                      CA1, CA2 and Exam each count once when saved. Only registered students count for optional subjects.
                      Older unconfirmed zeros must be reviewed and entered explicitly; blank inputs do not overwrite saved marks.
                    </p>
                  </div>
                )}

                {/* Printable score sheets use the same class roster and student-ID order as Score Entry. */}
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!scoresClassId || !scoresSession || !classSubjects.length || !studentsForScores.length}
                    onClick={() => {
                      const selected = classes.find(c => c.id === scoresClassId);
                      if (!selected) return;
                      const className = selected.name || "";
                      const secondary = /^(?:JSS|JS|SSS|SS|Junior Secondary|Senior Secondary|Secondary)[\s-]*[1-6]\b/i.test(className.trim());
                      const roster = [...studentsForScores].sort((a, b) => a.studentId.localeCompare(b.studentId));
                      const selectedSchool = schools.find(s => s.id === selected.schoolId);
                      const schoolName = selectedSchool?.name || "Seat of Wisdom Academy";
                      try {
                        downloadPrintableScoreSheet({
                          school: schoolName,
                          className,
                          session: scoresSession,
                          term: scoresTerm,
                          level: secondary ? "secondary" : "primary",
                          subjects: classSubjects.map(s => s.name),
                          students: roster.map(student => ({
                            name: [student.user?.firstName, student.user?.middleName, student.user?.lastName]
                              .filter(Boolean).join(" "),
                            studentId: student.studentId,
                          })),
                        });
                      } catch (error) {
                        toast({
                          title: "Unable to download score sheet",
                          description: error instanceof Error ? error.message : "Please try again",
                          variant: "destructive",
                        });
                      }
                    }}
                  >
                    <Printer className="mr-2 h-4 w-4" />
                    Download Printable Score Sheet (PDF)
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {scoresClassId ? "A4 landscape · up to 40 students per page" : "Select a class to download"}
                  </span>
                </div>

                {/* Filters */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 mb-4">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wide">Term</Label>
                    <Select value={scoresTerm} onValueChange={(term) => { setScoresTerm(term); setScoreInputs({}); }}>
                      <SelectTrigger className="h-9 text-sm" data-testid="select-scores-term">
                        <SelectValue placeholder="Select term" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="First Term">First Term</SelectItem>
                        <SelectItem value="Second Term">Second Term</SelectItem>
                        <SelectItem value="Third Term">Third Term</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wide">Session</Label>
                    <Select value={scoresSession} onValueChange={(session) => { setScoresSession(session); setScoreInputs({}); }}>
                      <SelectTrigger className="h-9 text-sm" data-testid="select-academic-session">
                        <SelectValue placeholder="Session" />
                      </SelectTrigger>
                      <SelectContent>
                        {academicSessions.map((session) => (
                          <SelectItem key={session.id} value={session.sessionYear}>
                            {session.sessionYear}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wide">Class</Label>
                    <Select value={scoresClassId} onValueChange={(classId) => { setScoresClassId(classId); setScoresSubjectId(""); setScoreInputs({}); }}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue placeholder="Select class" />
                      </SelectTrigger>
                      <SelectContent>
                        {sortClassesByOrder(classes).map((classItem) => (
                          <SelectItem key={classItem.id} value={classItem.id}>
                            <span className="flex w-full min-w-[150px] items-center justify-between gap-4 pr-5">
                              <span className="truncate">{classItem.name}</span>
                              {scoresTerm && scoresSession && (
                                <span className="shrink-0 text-xs font-semibold tabular-nums text-green-700 dark:text-green-400">
                                  {classPickerPercentages.has(classItem.id)
                                    ? `${classPickerPercentages.get(classItem.id)}%`
                                    : classPickerProgressLoading ? "…" : "—"}
                                </span>
                              )}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wide">Subject</Label>
                    <Select value={scoresSubjectId} onValueChange={(subjectId) => {
                      setScoresSubjectId(subjectId);
                      setScoreInputs({});
                      if (scoresClassId && subjectId && scoresTerm && scoresSession) {
                        queryClient.invalidateQueries({ 
                          queryKey: ['/api/admin/assessments', scoresClassId, subjectId, scoresTerm, scoresSession] 
                        });
                      }
                    }} disabled={!scoresClassId}>
                      <SelectTrigger className="h-9 text-sm min-w-0" data-testid="scores-subject-picker">
                        <SelectValue placeholder={scoresClassId ? "Select subject" : "Select class first"}>
                          {classSubjects.find(subject => subject.id === scoresSubjectId) && (
                            <span className="flex min-w-0 w-full items-center justify-between gap-2">
                              <span className="truncate">{classSubjects.find(subject => subject.id === scoresSubjectId)?.name.toUpperCase()}</span>
                              <span className="shrink-0 text-xs font-semibold tabular-nums text-green-700 dark:text-green-400" data-testid="selected-subject-percentage">{subjectProgressLabel(scoresSubjectId)}</span>
                            </span>
                          )}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent className="max-w-[calc(100vw-2rem)]">
                        {classSubjects.map((subject) => (
                          <SelectItem key={subject.id} value={subject.id} textValue={subject.name.toUpperCase()}>
                            <span className="flex w-full min-w-[140px] items-center justify-between gap-3 pr-3">
                              <span className="whitespace-normal break-words">{subject.name.toUpperCase()}{subject.isOptional ? " (OPTIONAL)" : ""}</span>
                              <span className="shrink-0 text-xs font-semibold tabular-nums text-green-700 dark:text-green-400" data-testid={`subject-progress-${subject.id}`}>{subjectProgressLabel(subject.id)}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Class teacher remarks are selected once per student/term,
                    independent of the subject currently open in Score Entry. */}
                {scoresClassId && scoresTerm && scoresSession && perm('report_comments_teacher_access') && (
                  <div className="mb-4">
                    <ReportCommentSelector
                      key={`${scoresClassId}-${scoresTerm}-${scoresSession}`}
                      classId={scoresClassId}
                      term={scoresTerm}
                      session={scoresSession}
                      mode="teacher"
                    />
                  </div>
                )}

                <input
                  type="file"
                  id="excel-upload"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={handleExcelUpload}
                  disabled={!scoresClassId}
                />

                {scoresClassId && scoresSubjectId ? (
                  (() => {
                    const filteredStudents = [...(scoreEntryRoster ? scoreSheetStudents : [])]
                      .sort((a, b) => a.studentId.localeCompare(b.studentId));
                    // A field counts as scored if the user typed a value (non-empty),
                    // or (when untouched) the server has a saved value — 0 included.
                    const fieldHasScore = (typed: string | undefined, saved: number | null | undefined) => {
                      if (typed !== undefined) return typed !== '';
                      return saved !== null && saved !== undefined;
                    };
                    const filledCount = filteredStudents.filter(s => {
                      const sc = scoreInputs[s.id] || {};
                      const as = classAssessments.find(a => a.studentId === s.id);
                      return fieldHasScore(sc.firstCA, recordedScoreText(as, "firstCA") === "" ? null : as?.firstCA) || fieldHasScore(sc.secondCA, recordedScoreText(as, "secondCA") === "" ? null : as?.secondCA) || fieldHasScore(sc.exam, recordedScoreText(as, "exam") === "" ? null : as?.exam);
                    }).length;

                    return (
                      <div key={scoresSubjectId} className="rounded-xl border border-border overflow-hidden">
                        {isScoreRosterLoading && (
                          <div className="p-3 text-sm text-muted-foreground">
                            Loading registered students for the selected subject…
                          </div>
                        )}
                        {scoreRosterError && <RequestError message="Subject registration could not be loaded. Saving is disabled until it is available." retry={() => void retryScoreRoster()} busy={fetchingScoreRoster} />}
                        {assessmentsError && <RequestError message="Existing scores could not be refreshed. Your edits are retained; saving is disabled until scores are loaded." retry={() => void retryAssessments()} busy={fetchingAssessments} />}
                        {scoreEntryRoster?.isOptional && (
                          <div className="px-3 py-2 bg-blue-50 dark:bg-blue-950/20 text-xs border-b">
                            Optional subject: only students registered for this subject appear in the score sheet.
                            {unregisteredSubjectScores.length > 0 &&
                              <span className="text-amber-700 ml-1">
                                {unregisteredSubjectScores.length} existing score record(s) require registration review.
                              </span>}
                          </div>
                        )}
                        {/* Summary bar */}
                        <div className="flex items-center justify-between px-3 py-2 bg-muted/40 border-b text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">{scoreStudentsLoaded ? filteredStudents.length : "—"} students</span>
                          <div className="flex items-center gap-3">
                            {isHistoricalScores && (showInactiveInScores || hiddenInactiveScoresCount > 0) && (
                              <label className="flex items-center gap-1.5 cursor-pointer select-none" data-testid="toggle-show-inactive-scores">
                                <input
                                  type="checkbox"
                                  className="w-3.5 h-3.5 rounded"
                                  checked={showInactiveInScores}
                                  onChange={(e) => setShowInactiveInScores(e.target.checked)}
                                />
                                Show inactive{hiddenInactiveScoresCount > 0 ? ` (${hiddenInactiveScoresCount})` : ''}
                              </label>
                            )}
                            <span>{scoreStudentsLoaded ? `${filledCount} / ${filteredStudents.length} scored` : "—"}</span>
                          </div>
                        </div>

                        {/* Shared original Scores grid — also used for teachers */}
                        {scoreStudentsPending ? <div role="status" aria-label="Loading class students" className="p-4"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></div> : scoreStudentsLoaded && <ScoreEntryGrid
                          filteredStudents={filteredStudents}
                          classAssessments={classAssessments}
                          scoreInputs={scoreInputs}
                          handleScoreChange={handleScoreChange}
                          handleKeyDown={handleKeyDown}
                          calculateGrade={calculateGrade}
                          onDelete={(id) => deleteAssessmentMutation.mutate(id)}
                          deleting={deleteAssessmentMutation.isPending}
                        />}

                        {/* Save footer */}
                        <div className="flex items-center justify-between gap-3 px-3 py-3 bg-muted/40 border-t">
                          <p className="text-xs text-muted-foreground hidden sm:block">
                            Use Tab / Enter to move between cells
                          </p>
                          <Button
                            className="w-full sm:w-auto h-9 px-6 font-medium"
                            onClick={handleSaveAllScores}
                            disabled={updateScoresMutation.isPending || isLoadingAssessments || isScoreRosterLoading ||
                              scoreRosterError || assessmentsError || (!scoreStudentsLoaded || scoreStudentsError) || !scoreEntryRoster || !scoresTerm || !scoresSession}
                          >
                            {updateScoresMutation.isPending ? (
                              <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Saving…</>
                            ) : isLoadingAssessments ? (
                              <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Loading…</>
                            ) : (
                              <><Save className="h-4 w-4 mr-2" />Save All Scores</>
                            )}
                          </Button>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="flex flex-col items-center justify-center py-16 text-center border-2 border-dashed border-border rounded-xl">
                    <BookOpen className="h-10 w-10 text-muted-foreground mb-3" />
                    <h3 className="text-base font-semibold text-foreground mb-1">
                      {!scoresClassId ? 'Select a Class' : 'Select a Subject'}
                    </h3>
                    <p className="text-sm text-muted-foreground max-w-xs">
                      {!scoresTerm || !scoresSession
                        ? 'Start by choosing the term and session, then the class and subject.'
                        : !scoresClassId
                        ? 'Choose a class to see the students and enter their scores.'
                        : 'Choose a subject to begin entering scores for this class.'}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </AdminPagePanel>

          {/* Teacher Grading Interface Tab */}
          <AdminPagePanel activePage={activeTab} value="grading" className="space-y-6 table-container">
            <TeacherGradesInterface 
              currentTerm="First Term"
              currentSession="2024/2025"
              userSchoolId={user?.role === 'admin' ? selectedSchoolId : user?.schoolId}
            />
            <Separator className="my-6" />
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ClipboardCheck className="h-5 w-5" />
                  Attendance Management
                </CardTitle>
                <CardDescription>
                  Record and track student attendance by entering total attendance scores for each term and session
                </CardDescription>
              </CardHeader>
              <CardContent>
                <AttendanceManagement selectedSchoolId={user?.role === 'admin' ? selectedSchoolId : user?.schoolId} />
              </CardContent>
            </Card>
          </AdminPagePanel>

          {/* Finance Tab */}
          <AdminPagePanel activePage={activeTab} value="finance" className="finance-mobile min-w-0 space-y-6 table-container">
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <div className="flex items-center gap-2">
                <Label className="text-sm font-medium whitespace-nowrap">Term:</Label>
                <Select value={selectedFinanceTerm} onValueChange={setSelectedFinanceTerm}>
                  <SelectTrigger aria-label="Finance term" className="w-[150px]">
                    <SelectValue placeholder="Select term" />
                  </SelectTrigger>
                  <SelectContent>
                    {(academicTerms.length > 0
                      ? [...new Set(academicTerms.map((t) => t.termName))]
                      : ['First Term', 'Second Term', 'Third Term']
                    ).map((t) => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2">
                <Label className="text-sm font-medium whitespace-nowrap">Session:</Label>
                <Select value={selectedFinanceSession} onValueChange={setSelectedFinanceSession}>
                  <SelectTrigger aria-label="Finance session" className="w-[150px]">
                    <SelectValue placeholder="Select session" />
                  </SelectTrigger>
                  <SelectContent>
                    {(financeSessions.length > 0
                      ? financeSessions
                      : (() => {
                          const baseYear = selectedFinanceSession
                            ? parseInt(selectedFinanceSession.split('/')[0])
                            : new Date().getFullYear();
                          return [baseYear - 1, baseYear, baseYear + 1].map(y => `${y}/${y + 1}`);
                        })()
                    ).map((yr) => (
                      <SelectItem key={yr} value={yr}>{yr}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="min-w-0 mb-5">
              <div className="flex gap-2 overflow-x-auto pb-2 sm:flex-wrap" role="group" aria-label="Finance sections">
                {([
                  ["overview", "Overview"],
                  ["fees", "Fee Management"],
                  ["payments", "Payment Recording"],
                  ["ledger", "Payment Ledger"],
                  ...(perm('finance_bank_reconciliation') ? [["reconciliation", "Bank Reconciliation"]] : []),
                ] as Array<[typeof financeSection, string]>).map(([value, label]) => (
                  <Button key={value} type="button" size="sm"
                    variant={financeSection === value ? "default" : "outline"}
                    aria-pressed={financeSection === value}
                    className="shrink-0 min-h-11 rounded-lg"
                    onClick={() => setFinanceSection(value)}>
                    {label}
                  </Button>
                ))}
              </div>
            </div>

            {financeSection === "overview" && (<>
            <div className={`grid gap-2 sm:gap-4 mb-4 sm:mb-6 ${user?.role === 'admin' ? 'grid-cols-2 xl:grid-cols-5' : 'grid-cols-2'}`}>
              {perm('finance_total_revenue') && (
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 sm:p-6 pb-1 sm:pb-2">
                    <CardTitle className="text-xs sm:text-sm font-medium">Tuition Confirmed</CardTitle>
                    <DollarSign className="h-3 w-3 sm:h-4 sm:w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent className="p-3 sm:p-6 pt-0">
                    <div className="text-lg sm:text-2xl font-bold truncate">
                      {financialSummary ? `₦${financialSummary.totalPaid.toLocaleString()}` : "—"}
                    </div>
                    <p className="text-[10px] sm:text-xs text-muted-foreground">{selectedFinanceTerm} confirmed</p>
                    <p className="text-[10px] sm:text-xs text-muted-foreground mt-1" data-testid="text-actual-tuition">
                      Applied to tuition charges: ₦{(financialSummary?.actualTuitionCollected ?? 0).toLocaleString()}
                    </p>
                    {financialSummary?.typeBreakdown && (
                      <div className="mt-2 pt-2 border-t border-muted space-y-0.5">
                        <div className="flex justify-between text-[10px] text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <span className="inline-block w-1.5 h-1.5 rounded-full bg-blue-500" />
                            New
                          </span>
                          <span>₦{(financialSummary.typeBreakdown.new.actualCollected).toLocaleString()} / ₦{(financialSummary.typeBreakdown.new.totalFees).toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between text-[10px] text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <span className="inline-block w-1.5 h-1.5 rounded-full bg-gray-400" />
                            Returning
                          </span>
                          <span>₦{(financialSummary.typeBreakdown.returning.actualCollected).toLocaleString()} / ₦{(financialSummary.typeBreakdown.returning.totalFees).toLocaleString()}</span>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {perm('finance_outstanding_fees') && (
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 sm:p-6 pb-1 sm:pb-2">
                    <CardTitle className="text-xs sm:text-sm font-medium">{financialSummary?.tuitionUnverifiedCount ? "Verified Tuition Outstanding" : "Tuition Outstanding"}</CardTitle>
                    <CreditCard className="h-3 w-3 sm:h-4 sm:w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent className="p-3 sm:p-6 pt-0">
                    <div className="text-lg sm:text-2xl font-bold truncate">
                      {!financialSummary || financialSummary.tuitionUnverifiedCount > 0 && financialSummary.tuitionVerifiedCount === 0 ? "Not verified" : `₦${(financialSummary.totalOutstanding ?? 0).toLocaleString()}`}
                    </div>
                    {!!financialSummary?.tuitionUnverifiedCount && <p className="text-xs text-muted-foreground">Excludes {financialSummary.tuitionUnverifiedCount} students with unverified charges.</p>}
                    <p className="text-[10px] sm:text-xs text-muted-foreground">
                      {financialSummary?.totalFees ? "Assigned tuition minus actual collected" : "No fees assigned"}
                    </p>
                    {!!financialSummary?.typeBreakdown.unknown.totalFees && <p className="text-xs text-muted-foreground">Unclassified outstanding: ₦{(financialSummary.typeBreakdown.unknown.totalFees - financialSummary.typeBreakdown.unknown.actualCollected).toLocaleString()}</p>}
                    {financialSummary?.typeBreakdown && financialSummary.totalFees > 0 && (
                      <div className="mt-2 pt-2 border-t border-muted space-y-0.5">
                        <div className="flex justify-between text-[10px] text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <span className="inline-block w-1.5 h-1.5 rounded-full bg-blue-500" />
                            New outstanding
                          </span>
                          <span>₦{Math.max(0, financialSummary.typeBreakdown.new.totalFees - financialSummary.typeBreakdown.new.actualCollected).toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between text-[10px] text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <span className="inline-block w-1.5 h-1.5 rounded-full bg-gray-400" />
                            Returning outstanding
                          </span>
                          <span>₦{Math.max(0, financialSummary.typeBreakdown.returning.totalFees - financialSummary.typeBreakdown.returning.actualCollected).toLocaleString()}</span>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 sm:p-6 pb-1 sm:pb-2">
                  <CardTitle className="text-xs sm:text-sm font-medium">Tuition Collection Rate</CardTitle>
                  <TrendingUp className="h-3 w-3 sm:h-4 sm:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent className="p-3 sm:p-6 pt-0">
                  <div className="text-lg sm:text-2xl font-bold" data-testid="text-collection-rate">
                    {ledgerCollectionRate === null ? "—" : `${ledgerCollectionRate}%`}
                  </div>
                  <p className="text-[10px] sm:text-xs text-muted-foreground">
                    {ledgerCollectionRate === null ? "Tuition totals not fully verified" : "Of verified tuition collected"}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 sm:p-6 pb-1 sm:pb-2">
                  <CardTitle className="text-xs sm:text-sm font-medium">Students Owing</CardTitle>
                  <Wallet className="h-3 w-3 sm:h-4 sm:w-4 text-muted-foreground" />
                </CardHeader>
                <CardContent className="p-3 sm:p-6 pt-0">
                  <div className="text-lg sm:text-2xl font-bold">
                    {financialSummary?.studentsOwing ?? "—"}
                  </div>
                  <p className="text-[10px] sm:text-xs text-muted-foreground">Tuition not fully paid this term</p>
                  {financialSummary?.typeBreakdown && financialSummary.studentsOwing > 0 && (
                    <div className="mt-2 pt-2 border-t border-muted space-y-0.5">
                      <div className="flex justify-between text-[10px] text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <span className="inline-block w-1.5 h-1.5 rounded-full bg-blue-500" />
                          New
                        </span>
                        <span>{financialSummary.typeBreakdown.new.studentsOwing}</span>
                      </div>
                      <div className="flex justify-between text-[10px] text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <span className="inline-block w-1.5 h-1.5 rounded-full bg-gray-400" />
                          Returning
                        </span>
                        <span>{financialSummary.typeBreakdown.returning.studentsOwing}</span>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {(perm('finance_outstanding_fees') || perm('finance_total_revenue')) && <Card>
                <CardHeader className="p-3 sm:p-6 pb-1 sm:pb-2"><CardTitle className="text-xs sm:text-sm font-medium">Tuition Expected</CardTitle></CardHeader>
                <CardContent className="p-3 sm:p-6 pt-0"><div className="text-lg sm:text-2xl font-bold">{!financialSummary || financialSummary.tuitionUnverifiedCount > 0 && financialSummary.tuitionVerifiedCount === 0 ? "Not verified" : `₦${(financialSummary.totalFees ?? 0).toLocaleString()}`}</div><p className="text-[10px] sm:text-xs text-muted-foreground">Assigned tuition after applicable discounts</p></CardContent>
              </Card>}

            </div>

            <p className="text-xs text-muted-foreground mb-3">School-wide totals for {selectedFinanceTerm}, {selectedFinanceSession}. Uses active accounts in the payment ledger; class, search and payment-date filters apply to the table only.</p>
            {financeLedgerError && <RequestError message="Could not refresh the ledger and cards. Any displayed totals are from the last successful load." retry={() => void retryFinanceLedger()} busy={fetchingFinanceLedger} />}
            <FinanceDataDetails>
              <p>These cards show tuition only. Other payment purposes remain in payment records and the ledger. Pending payments do not count as confirmed collections.</p>
              {!!financialSummary?.studentTypeUnverifiedCount && <p>{financialSummary.studentTypeUnverifiedCount} student types are not historically verified. Their amounts are not classified as New or Returning.</p>}
              {!!financialSummary?.tuitionUnverifiedCount && <p>{financialSummary.tuitionUnverifiedCount} students have unverified tuition charges. Expected and outstanding figures include verified charges only; the overall collection rate is unavailable.</p>}
            </FinanceDataDetails>

            {perm('finance_class_tuition_breakdown') && (
              <div className="mb-4">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsClassTuitionDialogOpen(true)}
                  data-testid="button-class-tuition-breakdown"
                >
                  <BarChart3 className="h-4 w-4 mr-2" />
                  View class tuition breakdown
                </Button>
                <ClassTuitionBreakdownDialog
                  open={isClassTuitionDialogOpen}
                  onOpenChange={setIsClassTuitionDialogOpen}
                  schoolId={selectedSchoolId}
                  schoolName={schools.find((s) => s.id === selectedSchoolId)?.name || ''}
                  term={selectedFinanceTerm}
                  session={selectedFinanceSession}
                  sortClassesByOrder={sortClassesByOrder}
                />
              </div>
            )}

            </>)}

            {/* Fee Types Management */}
            {financeSection === "fees" && (<>
            {perm('finance_fee_types_management') && (<Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Fee Types Management</CardTitle>
                  <CardDescription>
                    Create and manage different types of fees for the school
                  </CardDescription>
                </div>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button onClick={() => setIsFeeTypeDialogOpen(true)}>
                      <Plus className="h-4 w-4 mr-2" />
                      Create Fee Type
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>Create a new fee type (tuition, registration, etc.)</p>
                  </TooltipContent>
                </Tooltip>
              </CardHeader>
              <CardContent>
                {feeTypes.length === 0 ? (
                  <p className="text-sm text-gray-500 py-4 text-center">
                    No fee types created yet. Click "Create Fee Type" to add one.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {feeTypes.map((feeType) => (
                      <FeeTypeCard
                        key={feeType.id}
                        feeType={feeType}
                        classes={classes}
                        sortClassesByOrder={sortClassesByOrder}
                        currentTerm={selectedFinanceTerm || undefined}
                        currentSession={selectedFinanceSession || undefined}
                        onAssign={() => {
                          assignFeeForm.setValue('feeTypeId', feeType.id);
                          setIsAssignFeeDialogOpen(true);
                        }}
                        onEdit={(tuitionAmounts) => {
                          setEditingFeeType(feeType);
                          setEditFeeTypeName(feeType.name);
                          setEditFeeTypeAmount(feeType.amount);
                          setEditFeeTypeCategory(feeType.category);
                          setEditFeeTypeDescription(feeType.description || "");
                          if (feeType.isTuition) {
                            // Default scope to school's current term/session, fall back to global.
                            setEditTuitionScopeTerm(selectedFinanceTerm || academicInfo?.currentTerm || "");
                            setEditTuitionScopeSession(selectedFinanceSession || academicInfo?.currentSession || "");
                            // Pre-populate map with global amounts (refetch effect will refine for scope).
                            if (tuitionAmounts) {
                              const map: Record<string, string> = {};
                              tuitionAmounts.forEach((ta: any) => { map[ta.classId] = ta.amount; });
                              setEditTuitionClassAmountsMap(map);
                            }
                          }
                          setIsEditFeeTypeDialogOpen(true);
                        }}
                        onDelete={() => {
                          setFeeTypeToDelete(feeType);
                          setIsDeleteFeeTypeDialogOpen(true);
                        }}
                      />
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
            )}


            </>)}

            {/* Payment Recording & Reconciliation */}
            {financeSection === "payments" && (<>
            <Card>
              <CardHeader>
                <CardTitle>Payment Recording</CardTitle>
                <CardDescription>
                  Record student fee payments for verification
                </CardDescription>
              </CardHeader>
              <CardContent>
                <PaymentRecording
                  schoolId={user?.role === 'admin' ? selectedSchoolId : user?.schoolId}
                  currentTerm={selectedFinanceTerm}
                  currentSession={selectedFinanceSession}
                  availableSessions={financeSessions}
                  onPeriodChange={(term, session) => { setSelectedFinanceTerm(term); setSelectedFinanceSession(session); }}
                  userRole={user?.role as "admin" | "sub-admin" | "bursar"}
                />
              </CardContent>
            </Card>

            </>)}
            {financeSection === "ledger" && (<>
            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div>
                  <CardTitle>Payment Ledger & Broadsheet</CardTitle>
                  <CardDescription>
                    Complete financial roll-call and class broadsheet for the selected term and session
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowFinanceDetails((v) => !v)}
                    className="print:hidden"
                  >
                    {showFinanceDetails ? "Hide" : "Show"} Details
                  </Button>
                </div>
              </CardHeader>
              {showFinanceDetails && (
                <CardContent className="space-y-4 finance-print-content">
                  <PaymentLedger
                    schoolId={user?.role === 'admin' ? selectedSchoolId : user?.schoolId}
                    schoolName={getSchoolName(user?.role === 'admin' ? selectedSchoolId : (user?.schoolId || ''))}
                    currentTerm={selectedFinanceTerm}
                    currentSession={selectedFinanceSession}
                  availableSessions={financeSessions}
                  onPeriodChange={(term, session) => { setSelectedFinanceTerm(term); setSelectedFinanceSession(session); }}
                    userRole={user?.role}
                    onOpenTuitionSetup={() => {
                      const tuitionFt = (feeTypes as FeeType[]).find((ft) => ft.isTuition);
                      if (tuitionFt) {
                        setEditingFeeType(tuitionFt);
                        setEditFeeTypeName(tuitionFt.name);
                        setEditFeeTypeAmount(tuitionFt.amount);
                        setEditFeeTypeCategory(tuitionFt.category);
                        setEditFeeTypeDescription(tuitionFt.description || "");
                        setEditTuitionScopeTerm(selectedFinanceTerm || academicInfo?.currentTerm || "");
                        setEditTuitionScopeSession(selectedFinanceSession || academicInfo?.currentSession || "");
                        setIsEditFeeTypeDialogOpen(true);
                      } else {
                        setIsTuitionMode(true);
                        setIsFeeTypeDialogOpen(true);
                      }
                    }}
                  />
                </CardContent>
              )}
            </Card>

            </>)}

            {/* Bank Statement Upload & Reconciliation */}
            {financeSection === "reconciliation" && perm('finance_bank_reconciliation') && (
              <Card>
                <CardHeader>
                  <CardTitle>Bank Statement Reconciliation</CardTitle>
                  <CardDescription>
                    Upload bank statements and verify payments (Owner/Admin only)
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <BankStatementReconciliation
                    schoolId={selectedSchoolId}
                  />
                </CardContent>
              </Card>
            )}
          </AdminPagePanel>

          {/* Report Cards Tab */}
          {perm('tab_reports') && (
            <AdminPagePanel activePage={activeTab} value="reports" className="space-y-6 table-container">
              <ReportCardManagement 
                classes={classes}
                user={user}
                selectedSchoolId={selectedSchoolId}
                schools={schools}
              />
            </AdminPagePanel>
          )}

          {/* User Management Tab - Admin Only */}
          {perm('tab_users') && <AdminPagePanel activePage={activeTab} value="users" className="space-y-6 table-container">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>User Management</CardTitle>
                  <CardDescription>
                    Manage admin accounts and create sub-administrators for schools
                  </CardDescription>
                </div>
                <div className="flex gap-2">
                  <Button 
                    variant="outline"
                    onClick={() => setIsCreateMainAdminDialogOpen(true)}
                  >
                    <UserPlus className="w-4 h-4 mr-2" />
                    Add Main Admin
                  </Button>
                  <Button onClick={() => setIsCreateSubAdminDialogOpen(true)}>
                    <UserPlus className="w-4 h-4 mr-2" />
                    Add Sub-Admin
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-2 mb-4">
                  <Users className="w-5 h-5" />
                  <span className="text-lg font-semibold">
                    Admin Accounts
                  </span>
                </div>
                
                {/* Users Table */}
                <div className="border rounded-lg">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead>Role</TableHead>
                        <TableHead>School</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {adminUsers.map((adminUser) => (
                        <TableRow key={adminUser.id}>
                          <TableCell className="font-medium">
                            {adminUser.firstName} {adminUser.lastName}
                          </TableCell>
                          <TableCell>{adminUser.email}</TableCell>
                          <TableCell>
                            <Badge className={`${getRoleBadgeColor(adminUser.role)} text-white`}>
                              {adminUser.role}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {adminUser.schoolId ? getSchoolName(adminUser.schoolId) : 'All Schools'}
                          </TableCell>
                          <TableCell>
                            <Badge variant={adminUser.isActive ? 'default' : 'secondary'}>
                              {adminUser.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Button 
                                variant="outline" 
                                size="sm"
                                onClick={() => {
                                  setSelectedUserForProfile(adminUser);
                                  setIsUserProfileDialogOpen(true);
                                }}
                              >
                                <Eye className="w-4 h-4" />
                              </Button>
                              <Button 
                                variant="outline" 
                                size="sm"
                                onClick={() => {
                                  setSelectedUserForEdit(adminUser);
                                  setEditFirstName(adminUser.firstName);
                                  setEditLastName(adminUser.lastName);
                                  setEditEmail(adminUser.email);
                                  setEditRole(adminUser.role);
                                  setEditSchoolId(adminUser.schoolId || "all");
                                  setEditIsActive(adminUser.isActive);
                                  // Reset password fields
                                  setEditPassword("");
                                  setEditConfirmPassword("");
                                  setEditChangePassword(false);
                                  setIsEditUserDialogOpen(true);
                                }}
                              >
                                <Edit className="w-4 h-4" />
                              </Button>
                              {user?.role === 'admin' && adminUser.role === 'sub-admin' && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setSelectedUserForAccess(adminUser);
                                    setPendingPermissions(
                                      adminUser.permissions && adminUser.permissions.length > 0
                                        ? adminUser.permissions
                                        : DEFAULT_SUB_ADMIN_PERMISSIONS
                                    );
                                    setIsManageAccessDialogOpen(true);
                                  }}
                                  data-testid={`button-manage-access-${adminUser.id}`}
                                >
                                  <Shield className="w-4 h-4 sm:mr-1" />
                                  <span className="hidden sm:inline">Manage Access</span>
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                
                {adminUsers.length === 0 && (
                  <div className="text-center py-8 text-muted-foreground">
                    <p className="text-sm">
                      No admin users found. Click "Add Main Admin" or "Add Sub-Admin" to create administrators.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Create Main Admin Dialog */}
            <Dialog open={isCreateMainAdminDialogOpen} onOpenChange={setIsCreateMainAdminDialogOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create Main Administrator</DialogTitle>
                  <DialogDescription>
                    Create a new main admin with full system access
                  </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="main-firstName">First Name</Label>
                      <Input
                        id="main-firstName"
                        value={adminFirstName}
                        onChange={(e) => setAdminFirstName(e.target.value)}
                        placeholder="Enter first name"
                      />
                    </div>
                    <div>
                      <Label htmlFor="main-lastName">Last Name</Label>
                      <Input
                        id="main-lastName"
                        value={adminLastName}
                        onChange={(e) => setAdminLastName(e.target.value)}
                        placeholder="Enter last name"
                      />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="main-email">Email</Label>
                    <Input
                      id="main-email"
                      type="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="Enter email address"
                    />
                  </div>
                  <div>
                    <Label htmlFor="main-password">Password</Label>
                    <div className="relative">
                      <Input
                        id="main-password"
                        type={showAdminPassword ? "text" : "password"}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="Enter password"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                        onClick={() => setShowAdminPassword(!showAdminPassword)}
                      >
                        {showAdminPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </Button>
                    </div>
                  </div>
                </div>
                <div className="flex justify-end gap-3">
                  <Button 
                    variant="outline"
                    onClick={() => setIsCreateMainAdminDialogOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => createMainAdminMutation.mutate({ 
                      firstName: adminFirstName, 
                      lastName: adminLastName, 
                      email: adminEmail, 
                      password: adminPassword 
                    })}
                    disabled={!adminFirstName || !adminLastName || !adminEmail || !adminPassword || createMainAdminMutation.isPending}
                  >
                    {createMainAdminMutation.isPending ? "Creating..." : "Create Main Admin"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>

            {/* Create Sub-Admin Dialog */}
            <Dialog open={isCreateSubAdminDialogOpen} onOpenChange={setIsCreateSubAdminDialogOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create Sub-Administrator</DialogTitle>
                  <DialogDescription>
                    Create a new sub-admin who will manage a specific school branch
                  </DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="sub-firstName">First Name</Label>
                      <Input
                        id="sub-firstName"
                        value={adminFirstName}
                        onChange={(e) => setAdminFirstName(e.target.value)}
                        placeholder="Enter first name"
                      />
                    </div>
                    <div>
                      <Label htmlFor="sub-lastName">Last Name</Label>
                      <Input
                        id="sub-lastName"
                        value={adminLastName}
                        onChange={(e) => setAdminLastName(e.target.value)}
                        placeholder="Enter last name"
                      />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="sub-email">Email</Label>
                    <Input
                      id="sub-email"
                      type="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="Enter email address"
                    />
                  </div>
                  <div>
                    <Label htmlFor="sub-password">Password</Label>
                    <div className="relative">
                      <Input
                        id="sub-password"
                        type={showAdminPassword ? "text" : "password"}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="Enter password"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                        onClick={() => setShowAdminPassword(!showAdminPassword)}
                      >
                        {showAdminPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </Button>
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="sub-school">Assign to School</Label>
                    <Select value={selectedSchoolForAdmin} onValueChange={setSelectedSchoolForAdmin}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select a school" />
                      </SelectTrigger>
                      <SelectContent>
                        {schools.map(school => (
                          <SelectItem key={school.id} value={school.id}>
                            {school.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex justify-end gap-3">
                  <Button 
                    variant="outline"
                    onClick={() => setIsCreateSubAdminDialogOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => createSubAdminMutation.mutate({ 
                      firstName: adminFirstName, 
                      lastName: adminLastName, 
                      email: adminEmail, 
                      password: adminPassword, 
                      schoolId: selectedSchoolForAdmin 
                    })}
                    disabled={!adminFirstName || !adminLastName || !adminEmail || !adminPassword || !selectedSchoolForAdmin || createSubAdminMutation.isPending}
                  >
                    {createSubAdminMutation.isPending ? "Creating..." : "Create Sub-Admin"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>

            {/* User Profile Dialog */}
            <Dialog open={isUserProfileDialogOpen} onOpenChange={setIsUserProfileDialogOpen}>
              <DialogContent className="max-w-2xl">
                <DialogHeader>
                  <DialogTitle>User Profile</DialogTitle>
                  <DialogDescription>
                    View detailed user information
                  </DialogDescription>
                </DialogHeader>
                {selectedUserForProfile && (
                  <div className="grid gap-6 py-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">Name</Label>
                        <p className="text-base">{formatStudentName(selectedUserForProfile)}</p>
                      </div>
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">Email</Label>
                        <p className="text-base">{selectedUserForProfile.email}</p>
                      </div>
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">Role</Label>
                        <Badge className={`${getRoleBadgeColor(selectedUserForProfile.role)} text-white`}>
                          {selectedUserForProfile.role}
                        </Badge>
                      </div>
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">School</Label>
                        <p className="text-base">
                          {selectedUserForProfile.schoolId ? getSchoolName(selectedUserForProfile.schoolId) : 'All Schools'}
                        </p>
                      </div>
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">Status</Label>
                        <Badge variant={selectedUserForProfile.isActive ? 'default' : 'secondary'}>
                          {selectedUserForProfile.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </div>
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">Created</Label>
                        <p className="text-base">
                          {selectedUserForProfile.createdAt ? new Date(selectedUserForProfile.createdAt).toLocaleDateString() : 'Unknown'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
                <div className="flex justify-end">
                  <Button variant="outline" onClick={() => setIsUserProfileDialogOpen(false)}>
                    Close
                  </Button>
                </div>
              </DialogContent>
            </Dialog>

            {/* Manage Access (Permissions) Dialog */}
            <Dialog open={isManageAccessDialogOpen} onOpenChange={setIsManageAccessDialogOpen}>
              <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Manage Access</DialogTitle>
                  <DialogDescription>
                    {selectedUserForAccess ? `Choose which tabs and features ${selectedUserForAccess.firstName} ${selectedUserForAccess.lastName} can access.` : ''}
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-6 py-2">
                  <div className="rounded-md border p-3 space-y-1">
                    <p className="text-sm font-semibold">Teacher Report Card Comments</p>
                    <p className="text-xs text-muted-foreground">
                      Hidden from staff by default. Tick “Allow Teacher Report Card Comments”
                      below only for the specific user you want to approve.
                      This permission controls access separately from Scores and Reports.
                      Principal remarks remain main-administrator only.
                    </p>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-2">Tabs</h4>
                    <div className="grid grid-cols-2 gap-2">
                      {TAB_PERMISSIONS.map((p) => (
                        <div key={p.key} className="flex items-center space-x-2">
                          <input
                            type="checkbox"
                            id={`perm-${p.key}`}
                            checked={pendingPermissions.includes(p.key)}
                            onChange={(e) => {
                              setPendingPermissions((prev) =>
                                e.target.checked
                                  ? Array.from(new Set([...prev, p.key]))
                                  : prev.filter((k) => k !== p.key)
                              );
                            }}
                            className="rounded border-gray-300"
                            data-testid={`checkbox-${p.key}`}
                          />
                          <Label htmlFor={`perm-${p.key}`} className="text-sm font-normal">{p.label}</Label>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold mb-2">Granular Features</h4>
                    <div className="grid grid-cols-2 gap-2">
                      {FEATURE_PERMISSIONS.map((p) => (
                        <div key={p.key} className="flex items-center space-x-2">
                          <input
                            type="checkbox"
                            id={`perm-${p.key}`}
                            checked={pendingPermissions.includes(p.key)}
                            onChange={(e) => {
                              setPendingPermissions((prev) =>
                                e.target.checked
                                  ? Array.from(new Set([...prev, p.key]))
                                  : prev.filter((k) => k !== p.key)
                              );
                            }}
                            className="rounded border-gray-300"
                            data-testid={`checkbox-${p.key}`}
                          />
                          <Label htmlFor={`perm-${p.key}`} className="text-sm font-normal">{p.label}</Label>
                        </div>
                      ))}
                    </div>
                  </div>
                  {pendingPermissions.filter((k) => TAB_PERMISSIONS.some((t) => t.key === k)).length === 0 && (
                    <p className="text-xs text-red-600">At least one tab must remain enabled.</p>
                  )}
                </div>
                <div className="flex justify-end gap-3">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setIsManageAccessDialogOpen(false);
                      setSelectedUserForAccess(null);
                      setPendingPermissions([]);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => {
                      if (!selectedUserForAccess) return;
                      updateUserPermissionsMutation.mutate({
                        id: selectedUserForAccess.id,
                        permissions: pendingPermissions,
                      });
                    }}
                    disabled={
                      !selectedUserForAccess ||
                      pendingPermissions.filter((k) => TAB_PERMISSIONS.some((t) => t.key === k)).length === 0 ||
                      updateUserPermissionsMutation.isPending
                    }
                    data-testid="button-save-access"
                  >
                    {updateUserPermissionsMutation.isPending ? "Saving..." : "Save Access"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>

            {/* Edit User Dialog */}
            <Dialog open={isEditUserDialogOpen} onOpenChange={setIsEditUserDialogOpen}>
              <DialogContent className="max-w-2xl">
                <DialogHeader>
                  <DialogTitle>Edit User</DialogTitle>
                  <DialogDescription>
                    Update user information and settings
                  </DialogDescription>
                </DialogHeader>
                {selectedUserForEdit && (
                  <div className="grid gap-4 py-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="edit-firstName">First Name</Label>
                        <Input
                          id="edit-firstName"
                          value={editFirstName}
                          onChange={(e) => setEditFirstName(e.target.value.toUpperCase())}
                          placeholder="Enter first name"
                        />
                      </div>
                      <div>
                        <Label htmlFor="edit-lastName">Last Name</Label>
                        <Input
                          id="edit-lastName"
                          value={editLastName}
                          onChange={(e) => setEditLastName(e.target.value.toUpperCase())}
                          placeholder="Enter last name"
                        />
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="edit-email">Email</Label>
                      <Input
                        id="edit-email"
                        type="email"
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        placeholder="Enter email address"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="edit-role">Role</Label>
                        <Select value={editRole} onValueChange={setEditRole}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select role" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="admin">Admin</SelectItem>
                            <SelectItem value="sub-admin">Sub-Admin</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label htmlFor="edit-school">School</Label>
                        <Select value={editSchoolId} onValueChange={setEditSchoolId}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select school (optional for admins)" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All Schools (Admin only)</SelectItem>
                            {schools.map(school => (
                              <SelectItem key={school.id} value={school.id}>
                                {school.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        id="edit-isActive"
                        checked={editIsActive}
                        onChange={(e) => setEditIsActive(e.target.checked)}
                        className="rounded border-gray-300"
                      />
                      <Label htmlFor="edit-isActive">User is active</Label>
                    </div>

                    {/* Password Change Section - Only for main admins */}
                    {user?.role === 'admin' && (
                      <div className="border rounded-lg p-4 bg-gray-50 dark:bg-gray-800">
                        <div className="flex items-center space-x-2 mb-3">
                          <input
                            type="checkbox"
                            id="edit-change-password"
                            checked={editChangePassword}
                            onChange={(e) => {
                              setEditChangePassword(e.target.checked);
                              if (!e.target.checked) {
                                setEditPassword("");
                                setEditConfirmPassword("");
                              }
                            }}
                            className="rounded border-gray-300"
                          />
                          <Label htmlFor="edit-change-password" className="text-sm font-medium">
                            Change user password
                          </Label>
                        </div>

                        {editChangePassword && (
                          <div className="space-y-3">
                            <div>
                              <Label htmlFor="edit-new-password">New Password</Label>
                              <div className="relative">
                                <Input
                                  id="edit-new-password"
                                  data-testid="input-edit-new-password"
                                  type={showEditPassword ? "text" : "password"}
                                  value={editPassword}
                                  onChange={(e) => setEditPassword(e.target.value)}
                                  placeholder="Enter new password"
                                />
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                                  onClick={() => setShowEditPassword(!showEditPassword)}
                                >
                                  {showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </Button>
                              </div>
                            </div>
                            <div>
                              <Label htmlFor="edit-confirm-password">Confirm New Password</Label>
                              <div className="relative">
                                <Input
                                  id="edit-confirm-password"
                                  data-testid="input-edit-confirm-password"
                                  type={showEditConfirmPassword ? "text" : "password"}
                                  value={editConfirmPassword}
                                  onChange={(e) => setEditConfirmPassword(e.target.value)}
                                  placeholder="Confirm new password"
                                />
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                                  onClick={() => setShowEditConfirmPassword(!showEditConfirmPassword)}
                                >
                                  {showEditConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </Button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <div className="flex justify-end gap-3">
                  <Button 
                    variant="outline"
                    onClick={() => setIsEditUserDialogOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={() => {
                      if (!selectedUserForEdit) return;
                      
                      // Password validation if changing password
                      if (editChangePassword) {
                        if (!editPassword || !editConfirmPassword) {
                          toast({
                            title: "Missing Password",
                            description: "Please fill in both password fields.",
                            variant: "destructive",
                          });
                          return;
                        }
                        
                        if (editPassword !== editConfirmPassword) {
                          toast({
                            title: "Password Mismatch",
                            description: "The passwords do not match. Please try again.",
                            variant: "destructive",
                          });
                          return;
                        }
                        
                        if (editPassword.length < 6) {
                          toast({
                            title: "Password Too Short",
                            description: "Password must be at least 6 characters long.",
                            variant: "destructive",
                          });
                          return;
                        }
                      }
                      
                      updateUserMutation.mutate({ 
                        id: selectedUserForEdit.id,
                        firstName: editFirstName, 
                        lastName: editLastName, 
                        email: editEmail, 
                        role: editRole,
                        schoolId: editRole === 'admin' || editSchoolId === 'all' ? undefined : editSchoolId,
                        isActive: editIsActive,
                        ...(editChangePassword && editPassword && {
                          password: editPassword
                        })
                      });
                    }}
                    disabled={!editFirstName || !editLastName || !editEmail || !editRole || updateUserMutation.isPending}
                    data-testid="button-save-edit"
                  >
                    {updateUserMutation.isPending ? "Updating..." : "Update User"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
            <Separator className="my-6" />
            <Card>
              <CardHeader>
                <CardTitle>Academy Settings</CardTitle>
                <CardDescription>
                  Configure academy-wide settings and branding
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {user?.role === "admin" && <ReportContactSettings />}
                {/* Logo Management Section */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-medium">Academy Logo</h3>
                      <p className="text-sm text-gray-500">Upload and manage the academy logo displayed across the system</p>
                    </div>
                    <Button
                      onClick={() => setIsLogoUploadDialogOpen(true)}
                      className="bg-blue-600 hover:bg-blue-700"
                    >
                      <Upload className="w-4 h-4 mr-2" />
                      Upload Logo
                    </Button>
                  </div>
                  
                  {/* Current Logo Preview */}
                  <div className="flex items-center space-x-4 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
                    <div className="flex-shrink-0">
                      <img 
                        src={currentLogoUrl} 
                        alt="Current Academy Logo" 
                        className="h-16 w-16 object-contain rounded-md border border-gray-200 bg-white p-2" 
                      />
                    </div>
                    <div>
                      <p className="font-medium">Current Logo</p>
                      <p className="text-sm text-gray-500">This logo appears in all headers and reports</p>
                    </div>
                  </div>
                </div>

                {/* Principal Signature Section */}
                <div className="border-t pt-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-medium">Principal Signature</h3>
                      <p className="text-sm text-gray-500">Upload the principal's signature shown at the bottom of report cards</p>
                    </div>
                    <Button
                      onClick={() => setIsSignatureUploadDialogOpen(true)}
                      className="bg-blue-600 hover:bg-blue-700"
                      data-testid="button-open-signature-upload"
                    >
                      <Upload className="w-4 h-4 mr-2" />
                      Upload Signature
                    </Button>
                  </div>
                  <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                    {schools?.map((school) => (
                      <div key={school.id} className="flex items-center space-x-4 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
                        <div className="flex-shrink-0 h-14 w-32 flex items-center justify-center rounded-md border border-gray-200 bg-white p-2">
                          {school.principalSignature ? (
                            <img
                              src={school.principalSignature}
                              alt={`${school.name} principal signature`}
                              className="max-h-10 max-w-28 object-contain"
                            />
                          ) : (
                            <span className="text-xs text-gray-400 italic">No signature</span>
                          )}
                        </div>
                        <div>
                          <p className="font-medium">{school.name}</p>
                          <p className="text-sm text-gray-500">
                            {school.principalSignature ? "Signature uploaded" : "No signature uploaded yet"}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* School Management Section */}
                <div className="border-t pt-6">
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-medium">School Branches</h3>
                      <p className="text-sm text-gray-500">Manage the academy's branch locations</p>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {schools?.map((school, index) => (
                        <div key={school.id} className="p-4 border rounded-lg">
                          <div className="flex items-center justify-between mb-2">
                            <h4 className="font-medium">{school.name}</h4>
                            <Badge variant="outline">Branch {index + 1}</Badge>
                          </div>
                          <p className="text-sm text-gray-500 mb-3">{school.description || 'No description'}</p>
                          <div className="flex space-x-2">
                            <Button 
                              size="sm" 
                              variant="outline"
                              onClick={() => {
                                setEditingSchool(school);
                                setIsSchoolEditDialogOpen(true);
                              }}
                            >
                              <Edit className="w-3 h-3 mr-1" />
                              Edit
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Universal Settings Management */}
                <div className="border-t pt-6">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-lg font-medium">Universal Settings</h3>
                        <p className="text-sm text-gray-500">Global term and session management for the entire academy</p>
                      </div>
                      <Button onClick={() => setIsSettingsDialogOpen(true)}>
                        <Settings className="w-4 h-4 mr-2" />
                        Manage Settings
                      </Button>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                        <div className="text-lg font-bold text-blue-600">Current Term</div>
                        <p className="text-sm text-blue-600">{academicInfo?.currentTerm || "Not Set"}</p>
                      </div>
                      <div className="p-4 bg-green-50 dark:bg-green-900/20 rounded-lg">
                        <div className="text-lg font-bold text-green-600">Current Session</div>
                        <p className="text-sm text-green-600">{academicInfo?.currentSession || "Not Set"}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Term Advancement */}
                <div className="border-t pt-6">
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-medium">Term Advancement</h3>
                      <p className="text-sm text-gray-500">Manually move a school branch to its next academic term</p>
                    </div>
                    <div className="space-y-3">
                      {schools?.map((school: any) => (
                        <div key={school.id} className="flex items-center justify-between p-4 border rounded-lg">
                          <div>
                            <h4 className="font-medium">{school.name}</h4>
                            <p className="text-sm text-muted-foreground">
                              {school.current_term || academicInfo?.currentTerm || '—'} &middot; {school.current_session || academicInfo?.currentSession || '—'}
                            </p>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => { setSchoolToAdvanceTerm(school); setIsAdvanceTermDialogOpen(true); }}
                          >
                            <ChevronRight className="h-4 w-4 mr-1" />
                            Advance Term
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* System Information */}
                <div className="border-t pt-6">
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-medium">System Information</h3>
                      <p className="text-sm text-gray-500">Academy management system details</p>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
                        <div className="text-2xl font-bold text-blue-600">{studentsLoaded ? allStudents.length : "—"}</div>
                        <p className="text-sm text-gray-600">Total Students</p>
                      </div>
                      <div className="p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
                        <div className="text-2xl font-bold text-green-600">{classes.length}</div>
                        <p className="text-sm text-gray-600">Active Classes</p>
                      </div>
                      <div className="p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
                        <div className="text-2xl font-bold text-purple-600">{schools?.length || 0}</div>
                        <p className="text-sm text-gray-600">School Branches</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Student Data Management Section */}
                <div className="border-t pt-6">
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-medium">Student Data Management</h3>
                      <p className="text-sm text-gray-500">Edit student details and export student data</p>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Edit Students Section */}
                      <Card>
                        <CardHeader>
                          <CardTitle className="flex items-center">
                            <Edit className="h-5 w-5 mr-2" />
                            Edit Student Details
                          </CardTitle>
                          <CardDescription>
                            Modify student information and contact details
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          <Button 
                            onClick={() => setActiveTab("students")}
                            className="w-full"
                          >
                            <Users className="h-4 w-4 mr-2" />
                            Go to Students Tab
                          </Button>
                        </CardContent>
                      </Card>

                      {/* Export Data Section */}
                      <Card>
                        <CardHeader>
                          <CardTitle className="flex items-center">
                            <Download className="h-5 w-5 mr-2" />
                            Export Student Data
                          </CardTitle>
                          <CardDescription>
                            Download student contact information and details
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-2">
                          <Button 
                            onClick={showExportDialog}
                            variant="outline"
                            className="w-full"
                          >
                            <FileText className="h-4 w-4 mr-2" />
                            Export Student Data
                          </Button>
                        </CardContent>
                      </Card>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Inactive Students Section */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <UserX className="w-5 h-5 text-muted-foreground" />
                  Inactive Students
                </CardTitle>
                <CardDescription>
                  Students who have been deactivated. You can restore their access by reactivating them.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {inactiveStudentsLoading ? (
                  <div className="text-center py-6 text-muted-foreground">Loading inactive students...</div>
                ) : inactiveStudents.length === 0 ? (
                  <div className="text-center py-6 text-muted-foreground">No inactive students found.</div>
                ) : (
                  <div className="border rounded-lg">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Student ID</TableHead>
                          <TableHead>Name</TableHead>
                          <TableHead>Class</TableHead>
                          <TableHead>School</TableHead>
                          <TableHead>Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {inactiveStudents.map((student) => (
                          <TableRow key={student.id}>
                            <TableCell className="font-mono text-sm">{student.studentId}</TableCell>
                            <TableCell className="font-medium">
                              {formatStudentName(student.user)}
                            </TableCell>
                            <TableCell>{student.class?.name || '—'}</TableCell>
                            <TableCell>
                              {student.class?.schoolId ? getSchoolName(student.class.schoolId) : '—'}
                            </TableCell>
                            <TableCell>
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-green-600 border-green-600 hover:bg-green-50"
                                onClick={() => reactivateStudentMutation.mutate(student.id)}
                                disabled={reactivateStudentMutation.isPending}
                              >
                                <UserCheck className="w-4 h-4 mr-1" />
                                Reactivate
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </AdminPagePanel>}

          {/* News & Notifications Tab */}
          {perm('tab_news') && (
            <AdminPagePanel activePage={activeTab} value="news" className="space-y-6">
              <NewsManagement />
              <Separator />
              <NotificationsManagement />
            </AdminPagePanel>
          )}

          {/* Inquiries Tab */}
          {perm('tab_inquiries') && (
            <AdminPagePanel activePage={activeTab} value="inquiries" className="space-y-6">
              <InquiriesManagement />
            </AdminPagePanel>
          )}

          {/* Activity Log Tab (Task #215) */}
          {perm('tab_activity') && (
            <AdminPagePanel activePage={activeTab} value="activity" className="space-y-6">
              <ActivityLog />
            </AdminPagePanel>
          )}

        </div>
      </main>

      {/* Class Details Dialog */}
        <Dialog open={isClassDetailsDialogOpen} onOpenChange={setIsClassDetailsDialogOpen}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-full sm:max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] overflow-y-auto overflow-x-hidden p-3 sm:p-6">
            <DialogHeader>
              <DialogTitle>Class Details: {selectedClassForDetails?.name}</DialogTitle>
              <DialogDescription>
                {selectedClassForDetails?.description}
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-2 border-b pb-3" role="tablist" aria-label="Class details sections">
              {(["subjects", "students", "settings"] as const).map(tab => (
                <Button key={tab} type="button" size="sm"
                  variant={classDetailsTab === tab ? "default" : "outline"}
                  role="tab" aria-selected={classDetailsTab === tab}
                  onClick={() => setClassDetailsTab(tab)}>
                  {tab === "subjects" ? "Subjects" : tab === "students" ? `Students (${classStudents.length})` : "Settings"}
                </Button>
              ))}
            </div>
            <div className="min-h-0">
              {/* Subjects Section */}
              <div className={classDetailsTab === "subjects" ? "space-y-4" : "hidden"}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="text-lg font-semibold">Subject Overview</h3>
                  <div className="flex flex-wrap gap-2">
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button 
                            size="sm" 
                            variant="outline"
                            onClick={() => {
                              // Set the selected class, current term and session for scores
                              setScoresClassId(selectedClassForDetails?.id || "");
                              setScoresSubjectId("");
                              // Set current academic term and session
                              setScoresTerm(academicInfo?.currentTerm || "First Term");
                              setScoresSession(academicInfo?.currentSession || "2024/2025");
                              // Close dialog and switch to scores tab
                              setIsClassDetailsDialogOpen(false);
                              setActiveTab("scores");
                            }}
                          >
                            <Edit className="h-4 w-4 mr-2" />
                            Record Scores
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>Record student scores for this class</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button 
                            size="sm" 
                            variant="outline"
                            onClick={() => setIsSubjectManagementDialogOpen(true)}
                          >
                            <Plus className="h-4 w-4 mr-2" />
                            Manage Subjects
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>Add or remove subjects for this class</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                </div>
                
                {subjectRegisterAvailable && (
                  <div className="space-y-3 rounded-lg border p-3">
                    <Button type="button" variant="outline" size="sm"
                      data-testid="toggle-senior-subject-register"
                      aria-expanded={subjectRegisterOpen}
                      disabled={!registerSession || registerAcademicInfo.isError}
                      onClick={() => setOpenSubjectRegisterKey(subjectRegisterOpen ? "" : subjectRegisterKey)}>
                      {subjectRegisterOpen ? "Close Subject Register" : "Manage Optional Subjects"}
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      {registerAcademicInfo.isError ? "Unable to load the academic session." :
                        registerAcademicInfo.isLoading ? "Checking academic session…" :
                        registerSession ? `Current academic session: ${registerSession}` : "Set the school's current academic session before registering optional subjects."}
                    </p>
                    {registerAcademicInfo.isError && (
                      <Button variant="outline" size="sm" onClick={() => void registerAcademicInfo.refetch()}>Retry session</Button>
                    )}
                    {subjectRegisterOpen && (
                      subjectRegisterStudentsQuery.isError ? (
                        <div role="alert" className="rounded-md border p-3 text-sm">
                          Unable to load the class register.
                          <Button variant="outline" size="sm" className="ml-2" onClick={() => void subjectRegisterStudentsQuery.refetch()}>Retry</Button>
                        </div>
                      ) : !subjectRegisterStudentsQuery.isSuccess ? (
                        <div role="status" aria-label="Loading class register" className="space-y-2 rounded-md border p-3">
                          {[0, 1, 2].map(i => <div key={i} className="h-5 w-full rounded bg-muted animate-pulse motion-reduce:animate-none" />)}
                        </div>
                      ) : (
                        <SeniorSubjectRegistration
                          key={subjectRegisterKey}
                          classId={registerClassId}
                          session={registerSession}
                          students={subjectRegisterStudentsQuery.data}
                          onSaved={() => {
                            // Refresh the class subjects, score rosters and report validation data.
                            void queryClient.invalidateQueries({ queryKey: ['/api/admin/classes', registerClassId] });
                            void queryClient.invalidateQueries({ queryKey: ['/api/admin/report-subjects', registerClassId] });
                            void queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/roster', registerClassId] });
                            void queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/class-progress', registerClassId] });
                            void queryClient.invalidateQueries({ queryKey: ['/api/admin/score-entry/classes-progress'] });
                            void queryClient.invalidateQueries({ queryKey: ['/api/teacher/subjects'] });
                            void queryClient.invalidateQueries({ queryKey: ['/api/teacher/score-entry'] });
                          }}
                        />
                      )
                    )}
                  </div>
                )}

                {/* Display current subjects */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {selectedClassSubjects.map((subject) => (
                    <div key={subject.id} className="flex items-center justify-between p-2 bg-blue-50 dark:bg-blue-900/20 rounded-md border border-blue-200 dark:border-blue-800">
                      {editingClassSubjectId === subject.id ? (
                        <div className="flex items-center gap-1 flex-1 mr-1">
                          <input
                            className="text-xs font-medium flex-1 min-w-0 border border-blue-400 rounded px-1 py-0.5 bg-white dark:bg-blue-950 text-blue-800 dark:text-blue-200 focus:outline-none"
                            value={editingClassSubjectName}
                            onChange={e => setEditingClassSubjectName(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter' && editingClassSubjectName.trim() && selectedClassForDetails?.id) {
                                updateClassSubjectNameMutation.mutate({ classId: selectedClassForDetails.id, subjectId: subject.id, customName: editingClassSubjectName });
                              }
                              if (e.key === 'Escape') { setEditingClassSubjectId(null); setEditingClassSubjectName(""); }
                            }}
                            autoFocus
                          />
                          <Button
                            size="sm"
                            className="h-5 px-1 text-xs"
                            onClick={() => { if (selectedClassForDetails?.id) updateClassSubjectNameMutation.mutate({ classId: selectedClassForDetails.id, subjectId: subject.id, customName: editingClassSubjectName }); }}
                            disabled={updateClassSubjectNameMutation.isPending || !editingClassSubjectName.trim()}
                          >✓</Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-5 px-1 text-xs"
                            onClick={() => { setEditingClassSubjectId(null); setEditingClassSubjectName(""); }}
                          >✕</Button>
                        </div>
                      ) : (
                        <span className="text-sm font-medium text-blue-800 dark:text-blue-200 flex-1 truncate">
                          {subject.name.toUpperCase()}
                          {(subject as any).customName && (
                            <span className="ml-1 text-xs text-blue-400 font-normal">(custom)</span>
                          )}
                        </span>
                      )}
                      {editingClassSubjectId !== subject.id && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 w-6 p-0 text-blue-400 hover:text-blue-700"
                            title="Rename for this class"
                            onClick={() => {
                              setEditingClassSubjectId(subject.id);
                              setEditingClassSubjectName(subject.name);
                            }}
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 w-6 p-0 text-blue-600 hover:text-red-600"
                            onClick={() => {
                              if (selectedClassForDetails?.id) {
                                removeSubjectMutation.mutate({
                                  classId: selectedClassForDetails.id,
                                  subjectId: subject.id
                                });
                              }
                            }}
                            disabled={removeSubjectMutation.isPending}
                          >
                            <X className="h-3 w-3" />
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {selectedClassSubjects.length === 0 && (
                  <div className="text-center py-4 text-gray-500">
                    <BookOpen className="h-8 w-8 mx-auto mb-2 text-gray-300" />
                    <p className="text-sm">No subjects assigned to this class yet.</p>
                  </div>
                )}
              </div>
              </div>

              {/* Report Card Settings */}
              <div className={classDetailsTab === "settings" ? "border-t pt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" : "hidden"}>
                <div>
                  <p className="text-sm font-medium">Skip Attendance on Report Cards</p>
                  <p className="text-xs text-gray-500">For finance-only or non-report-card classes</p>
                </div>
                <Switch
                  checked={!!(selectedClassForDetails as any)?.ignoreAttendance}
                  onCheckedChange={(checked) => {
                    if (selectedClassForDetails?.id) {
                      updateClassSettingsMutation.mutate({ classId: selectedClassForDetails.id, ignoreAttendance: checked });
                    }
                  }}
                  disabled={updateClassSettingsMutation.isPending}
                />
              </div>

              {/* Students Section */}
              <div className={classDetailsTab === "students" ? "space-y-4 pt-3" : "hidden"}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="text-lg font-semibold">Students in this Class</h3>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center space-x-2">
                      <Users className="h-4 w-4" />
                      <span className="text-sm text-gray-600">{classStudents.length} students</span>
                    </div>
                    <Button 
                      size="sm" 
                      onClick={() => {
                        // Reset student form first
                        setStudentFirstName("");
                        setStudentLastName("");
                        setStudentEmail("");
                        setStudentPassword("");
                        setStudentId("");
                        
                        // Set the selected class from the current class details
                        const classId = selectedClassForDetails?.id || "";
                        setSelectedClassId(classId);
                        console.log("Setting selected class ID from class details:", classId);
                        console.log("Opening student dialog with pre-selected class");
                        
                        // Generate a new student ID for this new student
                        generateStudentId();
                        
                        // Open the student dialog and close class details
                        setIsStudentDialogOpen(true);
                        setIsClassDetailsDialogOpen(false);
                        
                        console.log("Student dialog should now be open:", true);
                      }}
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      Add Student
                    </Button>
                  </div>
                </div>
              
              <Input placeholder="Search students by name or ID" value={classStudentSearch} onChange={e => setClassStudentSearch(e.target.value)} />
              {classStudents.length > 0 ? (
                <div className="border rounded-lg w-full max-w-full overflow-x-auto">
                  <table className="min-w-[650px] w-full">
                    <thead className="bg-gray-50 dark:bg-gray-800">
                      <tr>
                        <th className="px-4 py-3 text-left text-sm font-medium text-gray-900 dark:text-white">Student ID</th>
                        <th className="px-4 py-3 text-left text-sm font-medium text-gray-900 dark:text-white">Name</th>
                        <th className="px-4 py-3 text-left text-sm font-medium text-gray-900 dark:text-white">Email</th>
                        <th className="px-4 py-3 text-left text-sm font-medium text-gray-900 dark:text-white">Parent WhatsApp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                      {classStudents.filter(student => (
                        `${formatStudentName(student.user)} ${student.studentId}`.toLowerCase().includes(classStudentSearch.toLowerCase())
                      )).map((student) => (
                        <tr key={student.id}>
                          <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-white">
                            {student.studentId}
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">
                            {formatStudentName(student.user)}
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">
                            {student.user.email}
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">
                            {student.parentWhatsapp || 'Not provided'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-8 text-gray-500">
                  <Users className="h-12 w-12 mx-auto mb-3 text-gray-300" />
                  <p>No students enrolled in this class yet.</p>
                  <p className="text-sm">Add students to see them here.</p>
                </div>
              )}
            </div>
            <div className="sticky bottom-0 bg-background border-t pt-3 flex justify-end">
              <Button type="button" variant="outline" onClick={() => setIsClassDetailsDialogOpen(false)}>Close</Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Logo Upload Dialog */}
        <Dialog open={isLogoUploadDialogOpen} onOpenChange={setIsLogoUploadDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Upload Academy Logo</DialogTitle>
              <DialogDescription>
                Upload a new logo for Seat of Wisdom Academy. Recommended size: 200x200px
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <label htmlFor="logo-upload" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Choose Logo File
                </label>
                <input
                  id="logo-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleLogoFileChange}
                  className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                />
              </div>
              
              {logoPreview && (
                <div className="text-center">
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">Preview:</p>
                  <img 
                    src={logoPreview} 
                    alt="Logo preview" 
                    className="max-w-32 max-h-32 mx-auto rounded-lg border border-gray-200"
                  />
                </div>
              )}
              
              <div className="flex justify-end space-x-2">
                <Button
                  variant="outline"
                  onClick={handleLogoCancelation}
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleLogoUpload}
                  disabled={!logoFile || uploadLogoMutation.isPending}
                  className="bg-blue-600 hover:bg-blue-700"
                >
                  {uploadLogoMutation.isPending ? (
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4 mr-2" />
                  )}
                  {uploadLogoMutation.isPending ? "Uploading..." : "Upload Logo"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Principal Signature Upload Dialog */}
        <Dialog open={isSignatureUploadDialogOpen} onOpenChange={setIsSignatureUploadDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Upload Principal's Signature</DialogTitle>
              <DialogDescription>
                Upload a signature image for the principal. Recommended: PNG with transparent background, 400x150px
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              {/* School Selection */}
              <div>
                <label htmlFor="school-select" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Select School Branch
                </label>
                <select
                  id="school-select"
                  value={selectedSchoolForSignature}
                  onChange={(e) => setSelectedSchoolForSignature(e.target.value)}
                  className="block w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
                  data-testid="select-school-signature"
                >
                  <option value="">Select a school...</option>
                  {schools?.map((school) => (
                    <option key={school.id} value={school.id}>
                      {school.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="signature-upload" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Choose Signature File
                </label>
                <input
                  id="signature-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleSignatureFileChange}
                  className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                  data-testid="input-signature-file"
                />
              </div>
              
              {signaturePreview && (
                <div className="text-center">
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-2">Preview:</p>
                  <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-white">
                    <img 
                      src={signaturePreview} 
                      alt="Signature preview" 
                      className="max-w-full max-h-32 mx-auto"
                    />
                  </div>
                </div>
              )}
              
              <div className="flex justify-end space-x-2">
                <Button
                  variant="outline"
                  onClick={handleSignatureCancelation}
                  data-testid="button-cancel-signature"
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleSignatureUpload}
                  disabled={!signatureFile || !selectedSchoolForSignature || uploadSignatureMutation.isPending}
                  className="bg-blue-600 hover:bg-blue-700"
                  data-testid="button-upload-signature-submit"
                >
                  {uploadSignatureMutation.isPending ? (
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4 mr-2" />
                  )}
                  {uploadSignatureMutation.isPending ? "Uploading..." : "Upload Signature"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Subject Management Dialog */}
        <Dialog open={isSubjectManagementDialogOpen} onOpenChange={setIsSubjectManagementDialogOpen}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-full sm:max-w-xl max-h-[calc(100dvh-1rem)] sm:max-h-[90dvh] overflow-y-auto overflow-x-hidden p-3 sm:p-6">
            <DialogHeader>
              <DialogTitle>Manage Subjects for {selectedClassForDetails?.name}</DialogTitle>
              <DialogDescription>Search, copy and assign subjects across classes.</DialogDescription>
            </DialogHeader>
            {selectedClassForDetails && (
              <BulkSubjectAssignments
                key={selectedClassForDetails.id}
                currentClass={selectedClassForDetails}
                classes={classes}
                schools={schools}
                subjects={subjects}
                onSaved={() => setIsSubjectManagementDialogOpen(false)}
              />
            )}
            <Button variant="outline" type="button" onClick={() => setIsNewSubjectDialogOpen(true)}>Create New Subject</Button>
          </DialogContent>
        </Dialog>

        {/* New Subject Creation Dialog */}
        <Dialog open={isNewSubjectDialogOpen} onOpenChange={setIsNewSubjectDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Create New Subject</DialogTitle>
              <DialogDescription>
                Add a new subject to the academy curriculum
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <label htmlFor="subject-name" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Subject Name <span className="text-red-500">*</span>
                </label>
                <input
                  id="subject-name"
                  type="text"
                  value={newSubjectName}
                  onChange={(e) => {
                    const name = e.target.value;
                    setNewSubjectName(name);
                    // Auto-generate code from name
                    const code = name
                      .replace(/[^a-zA-Z0-9\s]/g, '') // Remove special characters
                      .split(' ')
                      .map(word => word.slice(0, 3).toUpperCase())
                      .join('')
                      .slice(0, 10); // Limit to 10 characters
                    setNewSubjectCode(code);
                  }}
                  placeholder="e.g., Physics, Chemistry, Literature"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                />
              </div>
              
              <div>
                <label htmlFor="subject-code" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Subject Code <span className="text-red-500">*</span>
                </label>
                <input
                  id="subject-code"
                  type="text"
                  value={newSubjectCode}
                  onChange={(e) => setNewSubjectCode(e.target.value.toUpperCase().slice(0, 10))}
                  placeholder="e.g., PHY, CHEM, LIT"
                  maxLength={10}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                />
                <p className="text-xs text-gray-500 mt-1">Auto-generated from subject name, but you can edit it</p>
              </div>
              
              <div>
                <label htmlFor="subject-description" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Description (Optional)
                </label>
                <textarea
                  id="subject-description"
                  value={newSubjectDescription}
                  onChange={(e) => setNewSubjectDescription(e.target.value)}
                  placeholder="Brief description of the subject"
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                />
              </div>
              
              <div className="flex justify-end space-x-2 pt-4">
                <Button
                  variant="outline"
                  onClick={() => {
                    setIsNewSubjectDialogOpen(false);
                    setNewSubjectName("");
                    setNewSubjectCode("");
                    setNewSubjectDescription("");
                  }}
                >
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    if (newSubjectName.trim() && newSubjectCode.trim()) {
                      createSubjectMutation.mutate({
                        name: newSubjectName.trim(),
                        code: newSubjectCode.trim(),
                        description: newSubjectDescription.trim() || undefined
                      });
                    }
                  }}
                  disabled={!newSubjectName.trim() || !newSubjectCode.trim() || createSubjectMutation.isPending}
                  className="bg-blue-600 hover:bg-blue-700"
                >
                  {createSubjectMutation.isPending ? (
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4 mr-2" />
                  )}
                  {createSubjectMutation.isPending ? "Creating..." : "Create Subject"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Global Student Dialog - can be opened from anywhere */}
        <Dialog open={isStudentDialogOpen} onOpenChange={(open) => {
          setIsStudentDialogOpen(open);
          if (!open) {
            // Reset form to step 1 when dialog is closed
            resetFormToStep1();
          }
          // Student ID will be auto-generated by backend
        }}>
          <DialogContent className="w-[95vw] sm:max-w-2xl flex flex-col max-h-[85dvh] overflow-hidden p-0 student-dialog-content">
            {/* Sticky header */}
            <div className="px-4 sm:px-6 pt-5 pb-3 border-b shrink-0">
              <DialogHeader>
                <DialogTitle className="text-center">Create New Student — Step {currentStep} of 3</DialogTitle>
              </DialogHeader>
              {/* Progress Bar */}
              <div className="flex items-center justify-center space-x-2 mt-3">
                {[1, 2, 3].map((step) => (
                  <div key={step} className="flex items-center">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold ${
                      step === currentStep ? 'bg-blue-600 text-white' : step < currentStep ? 'bg-green-600 text-white' : 'bg-gray-200 text-gray-600'
                    }`}>
                      {step < currentStep ? '✓' : step}
                    </div>
                    {step < 3 && <div className={`w-10 h-1 ${step < currentStep ? 'bg-green-600' : 'bg-gray-200'}`} />}
                  </div>
                ))}
              </div>
            </div>

            {/* Scrollable content */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
              {/* Step 1: Basic Information */}
              {currentStep === 1 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b">
                    <GraduationCap className="h-5 w-5 text-blue-600" />
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Step 1: Personal Details</h3>
                  </div>
                  
                  <div>
                    <Label htmlFor="student-class" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Class</Label>
                    <Select 
                      value={studentCreationForm.classId || selectedClassForStudents} 
                      onValueChange={(value) => handleStudentFormChange('classId', value)}
                    >
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Select a class" />
                      </SelectTrigger>
                      <SelectContent>
                        {classes.map((classItem) => (
                          <SelectItem key={classItem.id} value={classItem.id}>
                            {classItem.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="rounded-lg bg-blue-50 dark:bg-blue-900/20 p-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor="student-firstname" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">First Name</Label>
                        <Input
                          id="student-firstname"
                          value={studentCreationForm.firstName}
                          onChange={(e) => handleStudentFormChange('firstName', e.target.value)}
                          placeholder="JOHN"
                          className={`mt-1 ${studentFormErrors.firstName ? "border-red-500 bg-red-50" : ""}`}
                        />
                        {studentFormErrors.firstName && (
                          <p className="text-red-600 text-xs mt-0.5 flex items-center gap-1"><AlertCircle className="h-3 w-3" />{studentFormErrors.firstName}</p>
                        )}
                      </div>
                      <div>
                        <Label htmlFor="student-lastname" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Last Name</Label>
                        <Input
                          id="student-lastname"
                          value={studentCreationForm.lastName}
                          onChange={(e) => handleStudentFormChange('lastName', e.target.value)}
                          placeholder="DOE"
                          className={`mt-1 ${studentFormErrors.lastName ? "border-red-500 bg-red-50" : ""}`}
                        />
                        {studentFormErrors.lastName && (
                          <p className="text-red-600 text-xs mt-0.5 flex items-center gap-1"><AlertCircle className="h-3 w-3" />{studentFormErrors.lastName}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="student-middlename" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Middle Name <span className="text-blue-600 font-normal">(Optional)</span></Label>
                    <Input
                      id="student-middlename"
                      value={studentCreationForm.middleName}
                      onChange={(e) => handleStudentFormChange('middleName', e.target.value)}
                      placeholder="Optional"
                      className={`mt-1 ${studentFormErrors.middleName ? "border-red-500 bg-red-50" : ""}`}
                    />
                    {studentFormErrors.middleName && (
                      <p className="text-red-600 text-xs mt-0.5 flex items-center gap-1"><AlertCircle className="h-3 w-3" />{studentFormErrors.middleName}</p>
                    )}
                  </div>

                  {/* Student Type selector */}
                  <div>
                    <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Student Type</Label>
                    {user?.role === 'sub-admin' ? (
                      // Sub-admins can only register new students — show a locked read-only badge.
                      <div className="mt-1">
                        <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-blue-200 bg-blue-50 dark:bg-blue-950/30 dark:border-blue-800">
                          <span className="text-sm font-medium text-blue-700 dark:text-blue-300">New Student</span>
                          <span className="ml-auto text-[10px] text-blue-500 dark:text-blue-400 uppercase tracking-wide">locked</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-1">
                          Only the Main Admin can register a student as Returning. Sub-admins may only register new students.
                        </p>
                      </div>
                    ) : (
                      // Main Admin: full New / Returning selector.
                      <>
                        <div className="mt-1 flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleStudentFormChange('studentType', 'new')}
                            className={`flex-1 py-2 rounded-md text-sm font-medium border transition-colors ${studentCreationForm.studentType === 'new' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white dark:bg-gray-900 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:border-blue-400'}`}
                          >
                            New Student
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStudentFormChange('studentType', 'returning')}
                            className={`flex-1 py-2 rounded-md text-sm font-medium border transition-colors ${studentCreationForm.studentType === 'returning' ? 'bg-green-600 text-white border-green-600' : 'bg-white dark:bg-gray-900 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:border-green-400'}`}
                          >
                            Returning Student
                          </button>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-1">
                          {studentCreationForm.studentType === 'new'
                            ? "New students may qualify for a different tuition rate. They are automatically reclassified as Returning after their first term's payment is confirmed."
                            : "Returning students use the standard returning-student tuition rate."}
                        </p>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Step 2: Personal & Contact Details */}
              {currentStep === 2 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b">
                    <Users className="h-5 w-5 text-green-600" />
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Step 2: Contact Information</h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="student-gender" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Gender</Label>
                      <Select 
                        value={studentCreationForm.gender} 
                        onValueChange={(value) => handleStudentFormChange('gender', value)}
                      >
                        <SelectTrigger className="mt-1">
                          <SelectValue placeholder="Select gender" />
                        </SelectTrigger>
                        <SelectContent className="z-50">
                          <SelectItem value="Male">Male</SelectItem>
                          <SelectItem value="Female">Female</SelectItem>
                          <SelectItem value="Other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="student-dob" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Date of Birth <span className="text-blue-600 font-normal">(Optional)</span></Label>
                    <div className="grid grid-cols-3 gap-2 mt-1">
                      <Select 
                        value={studentCreationForm.dateOfBirth ? new Date(studentCreationForm.dateOfBirth).getDate().toString() : ""} 
                        onValueChange={(day) => {
                          const current = studentCreationForm.dateOfBirth ? new Date(studentCreationForm.dateOfBirth) : new Date(2010, 0, 1);
                          const year = current.getFullYear();
                          const month = current.getMonth() + 1;
                          const newDate = `${year}-${month.toString().padStart(2, '0')}-${day.padStart(2, '0')}`;
                          handleStudentFormChange('dateOfBirth', newDate);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Day" />
                        </SelectTrigger>
                        <SelectContent className="max-h-60">
                          {Array.from({length: 31}, (_, i) => i + 1).map(day => (
                            <SelectItem key={day} value={day.toString()}>{day}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select 
                        value={studentCreationForm.dateOfBirth ? (new Date(studentCreationForm.dateOfBirth).getMonth() + 1).toString() : ""} 
                        onValueChange={(month) => {
                          const current = studentCreationForm.dateOfBirth ? new Date(studentCreationForm.dateOfBirth) : new Date(2010, 0, 1);
                          const year = current.getFullYear();
                          const day = current.getDate();
                          const newDate = `${year}-${month.padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
                          handleStudentFormChange('dateOfBirth', newDate);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Month" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1">January</SelectItem>
                          <SelectItem value="2">February</SelectItem>
                          <SelectItem value="3">March</SelectItem>
                          <SelectItem value="4">April</SelectItem>
                          <SelectItem value="5">May</SelectItem>
                          <SelectItem value="6">June</SelectItem>
                          <SelectItem value="7">July</SelectItem>
                          <SelectItem value="8">August</SelectItem>
                          <SelectItem value="9">September</SelectItem>
                          <SelectItem value="10">October</SelectItem>
                          <SelectItem value="11">November</SelectItem>
                          <SelectItem value="12">December</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select 
                        value={studentCreationForm.dateOfBirth ? new Date(studentCreationForm.dateOfBirth).getFullYear().toString() : ""} 
                        onValueChange={(year) => {
                          const current = studentCreationForm.dateOfBirth ? new Date(studentCreationForm.dateOfBirth) : new Date(2010, 0, 1);
                          const month = current.getMonth() + 1;
                          const day = current.getDate();
                          const newDate = `${year}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
                          handleStudentFormChange('dateOfBirth', newDate);
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Year" />
                        </SelectTrigger>
                        <SelectContent className="max-h-60">
                          {Array.from({length: 30}, (_, i) => new Date().getFullYear() - 3 - i).map(year => (
                            <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      Select day, month, and year
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="student-email" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Email <span className="text-blue-600 font-normal">(Optional)</span></Label>
                      <Input
                        id="student-email"
                        type="email"
                        value={studentCreationForm.email}
                        onChange={(e) => handleStudentFormChange('email', e.target.value)}
                        placeholder="john@student.com"
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <Label htmlFor="student-whatsapp" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Parent WhatsApp</Label>
                      <Input
                        id="student-whatsapp"
                        value={studentCreationForm.parentWhatsApp}
                        onChange={(e) => handleStudentFormChange('parentWhatsApp', e.target.value)}
                        placeholder="+234 XXX XXX XXXX"
                        className="mt-1"
                        required
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Step 3: Additional Information (All Optional) */}
              {currentStep === 3 && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b">
                    <FileText className="h-5 w-5 text-orange-600" />
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Step 3: Extra Details</h3>
                  </div>

                  <div>
                    <Label htmlFor="student-address" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Address <span className="text-blue-600 font-normal">(Optional)</span></Label>
                    <Input
                      id="student-address"
                      value={studentCreationForm.address}
                      onChange={(e) => handleStudentFormChange('address', e.target.value)}
                      placeholder="Home address"
                      className="mt-1"
                    />
                  </div>

                  <div>
                    <Label htmlFor="student-profile-image" className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Profile Photo <span className="text-blue-600 font-normal">(Optional)</span></Label>
                    <Input
                      id="student-profile-image"
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onload = (event) => {
                            const result = event.target?.result as string;
                            handleStudentFormChange('profileImage', result);
                          };
                          reader.readAsDataURL(file);
                        }
                      }}
                      className="mt-1"
                    />
                    <p className="text-xs text-muted-foreground mt-1">JPG, PNG, or GIF • Max 5MB</p>
                  </div>
                </div>
              )}

            </div>

            {/* Sticky footer — always visible, dismisses keyboard on touch */}
            <div
              className="flex flex-col-reverse sm:flex-row justify-between gap-2 px-4 sm:px-6 py-3 border-t bg-background shrink-0"
              onPointerDown={() => {
                if (document.activeElement instanceof HTMLElement) {
                  document.activeElement.blur();
                }
              }}
            >
              <Button 
                variant="outline"
                className="h-10 w-full sm:w-auto px-6"
                onClick={currentStep === 1 ? () => setIsStudentDialogOpen(false) : prevStep}
              >
                {currentStep === 1 ? 'Cancel' : 'Previous'}
              </Button>
              
              {currentStep < 3 ? (
                <Button 
                  className="h-10 w-full sm:w-auto px-6"
                  onClick={nextStep}
                  disabled={
                    (currentStep === 1 && !isStep1Valid()) ||
                    (currentStep === 2 && !isStep2Valid())
                  }
                >
                  Next →
                </Button>
              ) : (
                <Button 
                  onClick={handleCreateStudent}
                  disabled={createStudentMutation.isPending || !isStudentFormValid()}
                  className="h-10 w-full sm:w-auto px-6 bg-green-600 hover:bg-green-700"
                >
                  {createStudentMutation.isPending ? (
                    !navigator.onLine ? (
                      <><CloudOff className="w-4 h-4 mr-2" />Saving offline…</>
                    ) : (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Creating…</>
                    )
                  ) : (
                    <><UserPlus className="w-4 h-4 mr-2" />Create Student</>
                  )}
                </Button>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Batch Student Upload Dialog */}
        <Dialog open={isBatchUploadDialogOpen} onOpenChange={closeBatchUploadDialog}>
          <DialogContent className="max-w-2xl dialog-content-scrollable">
            <DialogHeader>
              <DialogTitle>Batch Student Upload</DialogTitle>
              <DialogDescription>
                Upload multiple students from Excel
              </DialogDescription>
            </DialogHeader>
            
            <div className="space-y-4">
              {!batchUploadResults ? (
                <>
                  {/* Class Selection */}
                  <div>
                    <Label htmlFor="batch-class-select">Select Class *</Label>
                    <Select 
                      value={selectedBatchUploadClassId} 
                      onValueChange={(value) => {
                        console.log('Class selected for batch upload:', value);
                        setSelectedBatchUploadClassId(value);
                      }}
                    >
                      <SelectTrigger id="batch-class-select" data-testid="select-batch-upload-class">
                        <SelectValue placeholder="Choose a class for batch upload..." />
                      </SelectTrigger>
                      <SelectContent>
                        {sortClassesByOrder(classes).map((classItem) => (
                          <SelectItem key={classItem.id} value={classItem.id}>
                            {classItem.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-lg border border-blue-200 dark:border-blue-800">
                    <h4 className="font-medium text-sm mb-2 text-blue-900 dark:text-blue-100">Instructions:</h4>
                    <ol className="text-sm text-blue-800 dark:text-blue-200 space-y-1 list-decimal list-inside">
                      <li>Select a class above</li>
                      <li>Download the Excel template</li>
                      <li>Fill in student details (all students will be assigned password: <strong>password@123</strong>)</li>
                      <li>Parent WhatsApp is required for all students</li>
                      <li>Upload the completed Excel file</li>
                    </ol>
                  </div>

                  <div className="flex gap-2">
                    <Button 
                      onClick={handleDownloadBatchStudentTemplate}
                      variant="outline"
                      className="flex-1"
                      disabled={!selectedBatchUploadClassId}
                      data-testid="button-download-batch-template"
                    >
                      <Download className="h-4 w-4 mr-2" />
                      Download Template
                    </Button>
                  </div>

                  <div className="border-2 border-dashed rounded-lg p-4 sm:p-6 space-y-3">
                    <Upload className="h-10 w-10 sm:h-12 sm:w-12 mx-auto text-gray-400" />
                    
                    <div className="text-center">
                      <p className="text-sm font-medium mb-3">
                        {batchUploadFile ? 'Selected: ' + batchUploadFile.name : 'Choose Excel File'}
                      </p>
                      
                      {/* Traditional form for mobile compatibility - bypasses JavaScript file APIs */}
                      <form 
                        id="batch-upload-form" 
                        method="POST" 
                        action="/api/admin/students/batch-upload" 
                        encType="multipart/form-data"
                        style={{ display: 'none' }}
                      >
                        <input type="hidden" name="classId" value={selectedBatchUploadClassId || ''} />
                        <input
                          type="file"
                          name="file"
                          id="mobile-file-input"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              setBatchUploadFile(file);
                            }
                          }}
                        />
                      </form>
                      
                      {/* Desktop/working file input */}
                      <input
                        id="batch-file-input"
                        type="file"
                        accept=".xlsx,.xls"
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          console.log('File selected:', file);
                          
                          if (file) {
                            const fileName = file.name.toLowerCase();
                            const validExtensions = ['.xlsx', '.xls'];
                            const isValid = validExtensions.some(ext => fileName.endsWith(ext));
                            
                            if (!isValid) {
                              toast({
                                title: "Invalid File Type",
                                description: "Please select an Excel file (.xlsx or .xls)",
                                variant: "destructive",
                              });
                              e.target.value = '';
                              return;
                            }
                            
                            if (file.size > 10 * 1024 * 1024) {
                              toast({
                                title: "File Too Large",
                                description: "Please select a file under 10MB",
                                variant: "destructive",
                              });
                              e.target.value = '';
                              return;
                            }
                          }
                          
                          setBatchUploadFile(file);
                        }}
                        className="block w-full text-sm text-gray-900 dark:text-gray-100
                                   file:mr-2 sm:file:mr-4 file:py-2 file:px-3 sm:file:px-4
                                   file:rounded-md file:border-0
                                   file:text-xs sm:file:text-sm file:font-semibold
                                   file:bg-primary file:text-primary-foreground
                                   hover:file:bg-primary/90
                                   cursor-pointer"
                        data-testid="input-batch-upload-file"
                      />
                      
                      <p className="text-xs text-gray-500 mt-2">
                        If file selection doesn't work, try using a desktop browser
                      </p>
                    </div>
                  </div>

                  <div className="flex gap-2 pt-4">
                    <Button 
                      variant="outline" 
                      onClick={closeBatchUploadDialog}
                      className="flex-1"
                      data-testid="button-cancel-batch-upload"
                    >
                      Cancel
                    </Button>
                    <Button 
                      type="button"
                      onClick={handleBatchStudentUpload}
                      disabled={!batchUploadFile || !selectedBatchUploadClassId || batchUploadMutation.isPending}
                      className="flex-1"
                      data-testid="button-submit-batch-upload"
                    >
                      {batchUploadMutation.isPending ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Uploading...
                        </>
                      ) : (
                        <>
                          <Upload className="h-4 w-4 mr-2" />
                          Upload Students
                        </>
                      )}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                      <div className="bg-green-50 dark:bg-green-900/20 p-3 sm:p-4 rounded-lg border border-green-200 dark:border-green-800">
                        <div className="flex items-center gap-2 mb-1">
                          <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
                          <h4 className="font-medium text-sm sm:text-base text-green-900 dark:text-green-100">Successful</h4>
                        </div>
                        <p className="text-xl sm:text-2xl font-bold text-green-600 dark:text-green-400">{batchUploadResults.successful.length}</p>
                      </div>
                      <div className="bg-red-50 dark:bg-red-900/20 p-3 sm:p-4 rounded-lg border border-red-200 dark:border-red-800">
                        <div className="flex items-center gap-2 mb-1">
                          <XCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
                          <h4 className="font-medium text-sm sm:text-base text-red-900 dark:text-red-100">Failed</h4>
                        </div>
                        <p className="text-xl sm:text-2xl font-bold text-red-600 dark:text-red-400">{batchUploadResults.failed.length}</p>
                      </div>
                    </div>

                    {batchUploadResults.successful.length > 0 && (
                      <div className="border rounded-lg p-3 sm:p-4 max-h-48 sm:max-h-60 overflow-y-auto">
                        <h4 className="font-medium mb-2 text-sm sm:text-base text-green-900 dark:text-green-100">Successfully Created Students:</h4>
                        <div className="space-y-1">
                          {batchUploadResults.successful.map((student: any, index: number) => (
                            <div key={index} className="text-xs sm:text-sm text-gray-700 dark:text-gray-300 break-words">
                              ✓ {student.name} ({student.studentId}) - {student.email}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {batchUploadResults.failed.length > 0 && (
                      <div className="border border-red-200 dark:border-red-800 rounded-lg p-3 sm:p-4 max-h-48 sm:max-h-60 overflow-y-auto">
                        <h4 className="font-medium mb-2 text-sm sm:text-base text-red-900 dark:text-red-100">Failed Uploads:</h4>
                        <div className="space-y-2">
                          {batchUploadResults.failed.map((failure: any, index: number) => (
                            <div key={index} className="text-xs sm:text-sm break-words">
                              <p className="font-medium text-red-700 dark:text-red-300">Error: {failure.error}</p>
                              <p className="text-gray-600 dark:text-gray-400 text-xs mt-1">Row data: {JSON.stringify(failure.row)}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <Button 
                    onClick={closeBatchUploadDialog}
                    className="w-full"
                    data-testid="button-close-batch-results"
                  >
                    Close
                  </Button>
                </>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Fee Type Creation Dialog */}
        <Dialog open={isFeeTypeDialogOpen} onOpenChange={(open) => {
          setIsFeeTypeDialogOpen(open);
          if (open) {
            setTuitionScopeTerm(academicInfo?.currentTerm || "");
            setTuitionScopeSession(academicInfo?.currentSession || "");
          } else {
            setIsTuitionMode(false);
            setTuitionClassAmountsMap({});
            setFeeTypeAssignClassIds([]);
            setTuitionScopeTerm("");
            setTuitionScopeSession("");
          }
        }}>
          <DialogContent className="max-w-md dialog-content-scrollable form-container">
            <DialogHeader>
              <DialogTitle>Create New Fee Type</DialogTitle>
              <DialogDescription>
                Add a new fee category for school payments
              </DialogDescription>
            </DialogHeader>
            <Form {...feeTypeForm}>
              <form onSubmit={feeTypeForm.handleSubmit(handleFeeTypeSubmit)} className="space-y-4">
                <div className="flex items-center gap-3 p-3 border rounded-lg bg-muted/30">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300"
                    checked={isTuitionMode}
                    disabled={feeTypes.some((ft: FeeType) => ft.isTuition)}
                    onChange={(e) => {
                      setIsTuitionMode(e.target.checked);
                      if (e.target.checked) {
                        feeTypeForm.setValue('name', 'Tuition Fee');
                        feeTypeForm.setValue('category', 'Tuition');
                        feeTypeForm.setValue('amount', '0');
                      } else {
                        feeTypeForm.setValue('name', '');
                        feeTypeForm.setValue('category', '');
                        feeTypeForm.setValue('amount', '');
                      }
                    }}
                  />
                  <div>
                    <span className="text-sm font-medium">This is a Tuition Fee</span>
                    <p className="text-xs text-muted-foreground">Compulsory fee with different amounts per class</p>
                    {feeTypes.some((ft: FeeType) => ft.isTuition) && (
                      <p className="text-xs text-orange-600 mt-0.5">A tuition fee type already exists for this school</p>
                    )}
                  </div>
                </div>

                <FormField
                  control={feeTypeForm.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Fee Type Name *</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g., Tuition, Registration, Textbooks" {...field} disabled={isTuitionMode} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {!isTuitionMode && (
                  <FormField
                    control={feeTypeForm.control}
                    name="amount"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Amount (₦) *</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g., 25000" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                
                <FormField
                  control={feeTypeForm.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Category *</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g., Academic, Administrative, Miscellaneous" {...field} disabled={isTuitionMode} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={feeTypeForm.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Description (Optional)</FormLabel>
                      <FormControl>
                        <Textarea 
                          placeholder="Brief description of this fee type"
                          rows={2}
                          value={field.value || ''}
                          onChange={field.onChange}
                          onBlur={field.onBlur}
                          name={field.name}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {isTuitionMode && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-xs font-medium">Term</label>
                      <Select value={tuitionScopeTerm || "__all__"} onValueChange={(v) => setTuitionScopeTerm(v === "__all__" ? "" : v)}>
                        <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__all__">All terms (global)</SelectItem>
                          <SelectItem value="First Term">First Term</SelectItem>
                          <SelectItem value="Second Term">Second Term</SelectItem>
                          <SelectItem value="Third Term">Third Term</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium">Session</label>
                      <Select value={tuitionScopeSession || "__all__"} onValueChange={(v) => setTuitionScopeSession(v === "__all__" ? "" : v)}>
                        <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__all__">All sessions (global)</SelectItem>
                          {(academicSessions || []).map((s: any) => (
                            <SelectItem key={s.id} value={s.sessionYear}>{s.sessionYear}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <p className="text-[11px] text-muted-foreground col-span-2">
                      Leave both as "All" to set global amounts that apply to every term/session. Pick a specific term and session to override globals only for that scope.
                    </p>
                  </div>
                )}

                {isTuitionMode ? (
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Amount per Class *</label>
                    <div className="border rounded-md max-h-[250px] overflow-y-auto divide-y">
                      {sortClassesByOrder(classes).map((cls) => (
                        <div key={cls.id} className="flex items-center gap-3 px-3 py-2">
                          <span className="text-sm flex-1 min-w-0 truncate">{cls.name}</span>
                          <div className="relative w-32 shrink-0">
                            <span className="absolute left-2 top-2 text-xs text-muted-foreground">₦</span>
                            <Input
                              type="number"
                              placeholder="0"
                              className="pl-6 h-8 text-sm"
                              value={tuitionClassAmountsMap[cls.id] || ""}
                              onChange={(e) => setTuitionClassAmountsMap(prev => ({ ...prev, [cls.id]: e.target.value }))}
                              min={0}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground">Set the tuition amount for each class. Leave empty for an unset rate. Enter 0 to save an explicit zero rate.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Assign to Classes (Optional)</label>
                    <div className="border rounded-md max-h-[180px] overflow-y-auto divide-y">
                      {sortClassesByOrder(classes).map((cls) => (
                        <label key={cls.id} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-muted">
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-gray-300"
                            checked={feeTypeAssignClassIds.includes(cls.id)}
                            onChange={(e) => {
                              setFeeTypeAssignClassIds(prev =>
                                e.target.checked ? [...prev, cls.id] : prev.filter(id => id !== cls.id)
                              );
                            }}
                          />
                          <span className="text-sm">{cls.name}</span>
                        </label>
                      ))}
                    </div>
                    {feeTypeAssignClassIds.length > 0 && (
                      <p className="text-xs text-blue-600">{feeTypeAssignClassIds.length} class{feeTypeAssignClassIds.length > 1 ? "es" : ""} selected — fee will be assigned to all students in those classes</p>
                    )}
                    {feeTypeAssignClassIds.length === 0 && (
                      <p className="text-xs text-muted-foreground">Optionally tick one or more classes to auto-assign this fee on creation</p>
                    )}
                  </div>
                )}

                <div className="flex justify-end space-x-2 pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => { setIsFeeTypeDialogOpen(false); setFeeTypeAssignClassIds([]); setIsTuitionMode(false); setTuitionClassAmountsMap({}); }}
                  >
                    Cancel
                  </Button>
                  <Button 
                    type="submit" 
                    disabled={createFeeTypeMutation.isPending}
                    className="bg-blue-600 hover:bg-blue-700"
                  >
                    {createFeeTypeMutation.isPending ? (
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4 mr-2" />
                    )}
                    {createFeeTypeMutation.isPending ? "Creating..." : isTuitionMode ? "Create Tuition Fee" : feeTypeAssignClassIds.length > 0 ? `Create & Assign to ${feeTypeAssignClassIds.length} Class${feeTypeAssignClassIds.length > 1 ? "es" : ""}` : "Create Fee Type"}
                  </Button>
                </div>
              </form>
            </Form>
          </DialogContent>
        </Dialog>

        {/* Assign Fee Dialog */}
        <Dialog open={isAssignFeeDialogOpen} onOpenChange={(open) => { setIsAssignFeeDialogOpen(open); if (!open) { setAssignFeeClassIds([]); assignFeeForm.reset(); } }}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Assign Fee to Classes</DialogTitle>
              <DialogDescription>
                Assign a fee type to all students in one or more classes for a specific term and session
              </DialogDescription>
            </DialogHeader>
            <Form {...assignFeeForm}>
              <form onSubmit={assignFeeForm.handleSubmit(handleAssignFeeSubmit)} className="space-y-4">
                <FormField
                  control={assignFeeForm.control}
                  name="feeTypeId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Fee Type *</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select fee type" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {feeTypes.map((feeType) => (
                            <SelectItem key={feeType.id} value={feeType.id}>
                              {feeType.name} - ₦{Number(feeType.amount).toLocaleString()}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                
                <div className="space-y-2">
                  <label className="text-sm font-medium">Classes *</label>
                  <div className="border rounded-md max-h-[200px] overflow-y-auto divide-y">
                    {sortClassesByOrder(classes).map((cls) => (
                      <label key={cls.id} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-muted">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-gray-300"
                          checked={assignFeeClassIds.includes(cls.id)}
                          onChange={(e) => {
                            setAssignFeeClassIds(prev =>
                              e.target.checked ? [...prev, cls.id] : prev.filter(id => id !== cls.id)
                            );
                          }}
                        />
                        <span className="text-sm">{cls.name}</span>
                      </label>
                    ))}
                  </div>
                  {assignFeeClassIds.length > 0 ? (
                    <p className="text-xs text-blue-600">{assignFeeClassIds.length} class{assignFeeClassIds.length > 1 ? "es" : ""} selected</p>
                  ) : (
                    <p className="text-xs text-muted-foreground">Select one or more classes</p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={assignFeeForm.control}
                    name="term"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Term *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select term" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="First Term">First Term</SelectItem>
                            <SelectItem value="Second Term">Second Term</SelectItem>
                            <SelectItem value="Third Term">Third Term</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={assignFeeForm.control}
                    name="session"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Session *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select session" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="2023/2024">2023/2024</SelectItem>
                            <SelectItem value="2024/2025">2024/2025</SelectItem>
                            <SelectItem value="2025/2026">2025/2026</SelectItem>
                            <SelectItem value="2026/2027">2026/2027</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                
                <div className="flex justify-end space-x-2 pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => { setIsAssignFeeDialogOpen(false); setAssignFeeClassIds([]); assignFeeForm.reset(); }}
                  >
                    Cancel
                  </Button>
                  <Button 
                    type="submit" 
                    disabled={assignFeeMutation.isPending || assignFeeClassIds.length === 0}
                    className="bg-blue-600 hover:bg-blue-700"
                  >
                    {assignFeeMutation.isPending ? (
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4 mr-2" />
                    )}
                    {assignFeeMutation.isPending ? "Assigning..." : assignFeeClassIds.length > 1 ? `Assign to ${assignFeeClassIds.length} Classes` : "Assign Fee"}
                  </Button>
                </div>
              </form>
            </Form>
          </DialogContent>
        </Dialog>

        {/* Edit Fee Type Dialog */}
        <Dialog open={isEditFeeTypeDialogOpen} onOpenChange={(open) => { setIsEditFeeTypeDialogOpen(open); if (!open) { setEditTuitionClassAmountsMap({}); setEditTuitionUseTypedRates(false); setEditTuitionNewAmountsMap({}); setEditTuitionReturningAmountsMap({}); } }}>
          <DialogContent className="max-w-md dialog-content-scrollable form-container">
            <DialogHeader>
              <DialogTitle>Edit Fee Type</DialogTitle>
              <DialogDescription>
                Update the fee type details
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label htmlFor="edit-fee-name">Fee Name *</Label>
                <Input
                  id="edit-fee-name"
                  value={editFeeTypeName}
                  onChange={(e) => setEditFeeTypeName(e.target.value)}
                  placeholder="e.g. Tuition Fee"
                  disabled={!!editingFeeType?.isTuition}
                />
              </div>
              {!editingFeeType?.isTuition && (
                <div>
                  <Label htmlFor="edit-fee-amount">Amount (₦) *</Label>
                  <Input
                    id="edit-fee-amount"
                    value={editFeeTypeAmount}
                    onChange={(e) => setEditFeeTypeAmount(e.target.value)}
                    placeholder="e.g. 50000"
                  />
                </div>
              )}
              {!editingFeeType?.isTuition && (
                <div>
                  <Label htmlFor="edit-fee-category">Category</Label>
                  <Select value={editFeeTypeCategory} onValueChange={setEditFeeTypeCategory}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="tuition">Tuition</SelectItem>
                      <SelectItem value="registration">Registration</SelectItem>
                      <SelectItem value="uniform">Uniform</SelectItem>
                      <SelectItem value="books">Books</SelectItem>
                      <SelectItem value="transport">Transport</SelectItem>
                      <SelectItem value="feeding">Feeding</SelectItem>
                      <SelectItem value="exam">Exam</SelectItem>
                      <SelectItem value="other">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div>
                <Label htmlFor="edit-fee-description">Description</Label>
                <Input
                  id="edit-fee-description"
                  value={editFeeTypeDescription}
                  disabled={editingHistoricalRate && !!editingFeeType?.isTuition}
                  onChange={(e) => setEditFeeTypeDescription(e.target.value)}
                  placeholder="Optional description"
                />
              </div>
              {editingFeeType?.isTuition && (
                <>
                  {rateScopeError && <p role="alert" className="text-sm text-red-700">{rateScopeError}</p>}
                  {editingHistoricalRate && <div className="space-y-3 rounded-md border border-amber-300 p-3 text-sm">
                    <p>Enter only the historical class rates verified against school records. Current defaults are not copied into this period. Only these historical rates will be saved; general fee details stay unchanged.</p>
                    <label className="flex items-start gap-2"><input type="checkbox" checked={historicalRateVerified} onChange={event => setHistoricalRateVerified(event.target.checked)} className="mt-1 h-4 w-4" />I have verified these historical rates against school records.</label>
                    <Label htmlFor="historical-rate-reason">Verification reason / source</Label>
                    <Input id="historical-rate-reason" value={historicalRateReason} onChange={event => setHistoricalRateReason(event.target.value)} placeholder="For example: approved fee schedule for this period" />
                  </div>}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-xs">Term</Label>
                      <Select value={editTuitionScopeTerm || "__all__"} onValueChange={(v) => setEditTuitionScopeTerm(v === "__all__" ? "" : v)}>
                        <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__all__">All terms (global)</SelectItem>
                          <SelectItem value="First Term">First Term</SelectItem>
                          <SelectItem value="Second Term">Second Term</SelectItem>
                          <SelectItem value="Third Term">Third Term</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Session</Label>
                      <Select value={editTuitionScopeSession || "__all__"} onValueChange={(v) => setEditTuitionScopeSession(v === "__all__" ? "" : v)}>
                        <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__all__">All sessions (global)</SelectItem>
                          {financeSessions.map(session => (
                            <SelectItem key={session} value={session}>{session}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <p className="text-[11px] text-muted-foreground col-span-2 leading-snug">
                      {(!editTuitionScopeTerm || !editTuitionScopeSession) ? (
                        <>
                          Saving with <strong>All terms / All sessions</strong> updates the{" "}
                          <strong>global default</strong> used only for the current period when no period-specific amount is set. Historical periods require saved period-specific rates.
                        </>
                      ) : (
                        <>
                          Editing amounts for <strong>{editTuitionScopeTerm}</strong> ·{" "}
                          <strong>{editTuitionScopeSession}</strong>. Saving here overrides the global
                          default for this term/session only. Pre-filled values inherit from the global
                          default until you save.
                        </>
                      )}
                    </p>
                  </div>
                  <div className="space-y-2">
                    {/* Typed-rates toggle */}
                    <div className="flex items-center justify-between">
                      <Label>Amount per Class</Label>
                      <button
                        type="button"
                        onClick={() => {
                          if (!editTuitionUseTypedRates) {
                            // Switching ON: pre-fill both typed maps from the universal map
                            // so existing universal amounts aren't lost when the admin opens typed mode.
                            setEditTuitionNewAmountsMap(prev => {
                              const seed = { ...editTuitionClassAmountsMap };
                              return Object.keys(seed).length > 0 ? { ...seed, ...prev } : prev;
                            });
                            setEditTuitionReturningAmountsMap(prev => {
                              const seed = { ...editTuitionClassAmountsMap };
                              return Object.keys(seed).length > 0 ? { ...seed, ...prev } : prev;
                            });
                          } else {
                            // Switching OFF (typed→universal): seed the universal map from the typed maps
                            // so no rate data is silently erased when the admin saves.
                            // Priority: returning amount → new amount → existing universal.
                            setEditTuitionClassAmountsMap(prev => {
                              const merged: Record<string, string> = { ...prev };
                              const allClassIds = new Set(
                                Object.keys(editTuitionNewAmountsMap).concat(
                                  Object.keys(editTuitionReturningAmountsMap)
                                )
                              );
                              allClassIds.forEach(classId => {
                                const ret = editTuitionReturningAmountsMap[classId];
                                const nw  = editTuitionNewAmountsMap[classId];
                                const chosen = ret || nw;
                                if (chosen !== undefined && chosen.trim() !== '' && Number(chosen) >= 0) merged[classId] = chosen;
                              });
                              return merged;
                            });
                          }
                          setEditTuitionUseTypedRates(v => !v);
                        }}
                        className={`text-xs px-2 py-1 rounded border transition-colors ${editTuitionUseTypedRates ? 'bg-indigo-600 text-white border-indigo-600' : 'border-gray-300 dark:border-gray-600 text-muted-foreground hover:border-indigo-400'}`}
                      >
                        {editTuitionUseTypedRates ? '✓ Different rates (New / Returning)' : 'Same rate for all'}
                      </button>
                    </div>
                    {editScopeIsInherited && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300">
                        Pre-filled with the <strong>global default</strong> amounts. Edit any
                        value and save to create a term/session-specific override.
                      </p>
                    )}
                    {!editTuitionUseTypedRates ? (
                      /* ── Unified rate ── */
                      <div className="border rounded-md max-h-[250px] overflow-y-auto divide-y">
                        {sortClassesByOrder(classes).map((cls) => {
                          const isInheritedRow = editScopeIsInherited && editInheritedClassIds.has(cls.id);
                          return (
                            <div key={cls.id} className="flex items-center gap-3 px-3 py-2">
                              <div className="flex-1 min-w-0">
                                <div className="text-sm truncate">{cls.name}</div>
                                {isInheritedRow && (
                                  <div className="text-[10px] text-muted-foreground italic">Inherited from global</div>
                                )}
                              </div>
                              <div className="relative w-32 shrink-0">
                                <span className="absolute left-2 top-2 text-xs text-muted-foreground">₦</span>
                                <Input
                                  type="number"
                                  placeholder="0"
                                  className={`pl-6 h-8 text-sm ${isInheritedRow ? 'border-dashed text-muted-foreground' : ''}`}
                                  value={editTuitionClassAmountsMap[cls.id] || ""}
                                  onChange={(e) => {
                                    setEditTuitionClassAmountsMap(prev => ({ ...prev, [cls.id]: e.target.value }));
                                    if (editInheritedClassIds.has(cls.id)) {
                                      setEditInheritedClassIds(prev => { const next = new Set(prev); next.delete(cls.id); return next; });
                                    }
                                  }}
                                  min={0}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      /* ── Typed rates: New + Returning columns ── */
                      <div className="border rounded-md max-h-[280px] overflow-y-auto divide-y">
                        <div className="flex items-center gap-2 px-3 py-1.5 bg-muted/40 text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                          <span className="flex-1">Class</span>
                          <span className="w-28 text-center text-blue-600">New (₦)</span>
                          <span className="w-28 text-center text-green-600">Returning (₦)</span>
                        </div>
                        {sortClassesByOrder(classes).map((cls) => (
                          <div key={cls.id} className="flex items-center gap-2 px-3 py-2">
                            <div className="flex-1 text-sm truncate">{cls.name}</div>
                            <div className="relative w-28 shrink-0">
                              <span className="absolute left-2 top-2 text-xs text-muted-foreground">₦</span>
                              <Input
                                type="number"
                                placeholder="0"
                                className="pl-6 h-8 text-sm border-blue-300 focus:border-blue-500"
                                value={editTuitionNewAmountsMap[cls.id] || ""}
                                onChange={(e) => setEditTuitionNewAmountsMap(prev => ({ ...prev, [cls.id]: e.target.value }))}
                                min={0}
                              />
                            </div>
                            <div className="relative w-28 shrink-0">
                              <span className="absolute left-2 top-2 text-xs text-muted-foreground">₦</span>
                              <Input
                                type="number"
                                placeholder="0"
                                className="pl-6 h-8 text-sm border-green-300 focus:border-green-500"
                                value={editTuitionReturningAmountsMap[cls.id] || ""}
                                onChange={(e) => setEditTuitionReturningAmountsMap(prev => ({ ...prev, [cls.id]: e.target.value }))}
                                min={0}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
              <div className="flex justify-end space-x-2 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => { setIsEditFeeTypeDialogOpen(false); setEditTuitionClassAmountsMap({}); setEditTuitionUseTypedRates(false); setEditTuitionNewAmountsMap({}); setEditTuitionReturningAmountsMap({}); }}
                >
                  Cancel
                </Button>
                <Button
                  onClick={async () => {
                    if (!editingFeeType || !editFeeTypeName.trim()) return;
                    if (!editingFeeType.isTuition && !editFeeTypeAmount.trim()) return;
                    try {
                    if (editingFeeType.isTuition) {
                      let classAmounts: { classId: string; amount: string; studentType?: string | null }[];
                      if (editTuitionUseTypedRates) {
                        // Collect new-student and returning-student rows separately
                        const newRows = Object.entries(editTuitionNewAmountsMap)
                          .filter(([_, amt]) => amt.trim() !== "" && Number.isFinite(Number(amt)) && Number(amt) >= 0)
                          .map(([classId, amount]) => ({ classId, amount, studentType: 'new' }));
                        const returningRows = Object.entries(editTuitionReturningAmountsMap)
                          .filter(([_, amt]) => amt.trim() !== "" && Number.isFinite(Number(amt)) && Number(amt) >= 0)
                          .map(([classId, amount]) => ({ classId, amount, studentType: 'returning' }));
                        classAmounts = [...newRows, ...returningRows];
                      } else {
                        classAmounts = Object.entries(editTuitionClassAmountsMap)
                          .filter(([_, amt]) => amt.trim() !== "" && Number.isFinite(Number(amt)) && Number(amt) >= 0)
                          .map(([classId, amount]) => ({ classId, amount, studentType: null }));
                      }
                      await apiRequest(`/api/admin/tuition-amounts/${editingFeeType.id}`, {
                        method: 'PUT',
                        body: {
                          amounts: classAmounts,
                          verifiedHistoricalRate: historicalRateVerified,
                          verificationReason: historicalRateReason.trim(),
                          ...(editTuitionScopeTerm ? { term: editTuitionScopeTerm } : {}),
                          ...(editTuitionScopeSession ? { session: editTuitionScopeSession } : {}),
                        },
                      });
                      queryClient.invalidateQueries({ queryKey: ['/api/admin/tuition-amounts', editingFeeType.id] });
                      queryClient.invalidateQueries({ queryKey: ['/api/payments/ledger'] });
                      queryClient.invalidateQueries({ queryKey: ['/api/payments/tuition-balances'] });
                      queryClient.invalidateQueries({ queryKey: ['/api/admin/payment-broadsheet'] });
                      queryClient.invalidateQueries({ queryKey: ['/api/admin/financial-summary/by-class'] });
                      queryClient.invalidateQueries({ queryKey: ['/api/payments/finance-periods'] });
                    }
                    if (editingHistoricalRate && editingFeeType.isTuition) {
                      setIsEditFeeTypeDialogOpen(false);
                      toast({title:'Historical tuition rates saved',description:'The selected period was updated and the verification reason recorded.'});
                    } else {
                    await updateFeeTypeMutation.mutateAsync({
                      id: editingFeeType.id,
                      data: {
                        name: editFeeTypeName,
                        amount: editingFeeType.isTuition ? '0' : editFeeTypeAmount.replace(/,/g, ''),
                        category: editFeeTypeCategory,
                        description: editFeeTypeDescription,
                      }
                    });
                    }
                    } catch (error) { toast({title:'Tuition rates were not saved',description:error instanceof Error ? error.message : 'Please try again.',variant:'destructive'}); }
                  }}
                  disabled={updateFeeTypeMutation.isPending || !editFeeTypeName.trim() || (!editingFeeType?.isTuition && !editFeeTypeAmount.trim()) || (!!editingFeeType?.isTuition && (loadedRateScope !== rateScopeKey || !!rateScopeError || !!editTuitionScopeTerm !== !!editTuitionScopeSession || (editingHistoricalRate && (!historicalRateVerified || historicalRateReason.trim().length < 10))))}
                  className="bg-blue-600 hover:bg-blue-700"
                >
                  {updateFeeTypeMutation.isPending ? (
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Edit className="h-4 w-4 mr-2" />
                  )}
                  {updateFeeTypeMutation.isPending ? "Saving..." : "Save Changes"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Delete Fee Type Confirmation Dialog */}
        <Dialog open={isDeleteFeeTypeDialogOpen} onOpenChange={setIsDeleteFeeTypeDialogOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-red-600">
                <Trash2 className="h-5 w-5" />
                Delete Fee Type
              </DialogTitle>
              <DialogDescription>
                Are you sure you want to delete this fee type? This action will deactivate it.
              </DialogDescription>
            </DialogHeader>
            {feeTypeToDelete && (
              <div className="p-4 border rounded-lg bg-red-50 dark:bg-red-950/20">
                <p className="font-semibold text-gray-900 dark:text-white">{feeTypeToDelete.name}</p>
                <p className="text-lg font-bold text-green-600 mt-1">
                  ₦{parseFloat(feeTypeToDelete.amount).toLocaleString()}
                </p>
                <p className="text-xs text-muted-foreground capitalize mt-1">{feeTypeToDelete.category}</p>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                onClick={() => {
                  setIsDeleteFeeTypeDialogOpen(false);
                  setFeeTypeToDelete(null);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={deleteFeeTypeMutation.isPending}
                onClick={() => {
                  if (feeTypeToDelete) {
                    deleteFeeTypeMutation.mutate(feeTypeToDelete.id);
                  }
                }}
              >
                {deleteFeeTypeMutation.isPending ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete
                  </>
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Universal Settings Dialog */}
        <Dialog open={isSettingsDialogOpen} onOpenChange={setIsSettingsDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Universal Settings</DialogTitle>
              <DialogDescription>
                Set global term and session for the entire academy
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label htmlFor="globalTerm">Current Term</Label>
                <Select value={globalTerm} onValueChange={setGlobalTerm}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select term" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="First Term">First Term</SelectItem>
                    <SelectItem value="Second Term">Second Term</SelectItem>
                    <SelectItem value="Third Term">Third Term</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="globalSession">Current Session</Label>
                <Select value={globalSession} onValueChange={setGlobalSession}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select session" />
                  </SelectTrigger>
                  <SelectContent>
                    {academicSessions.map((session) => (
                      <SelectItem key={session.id} value={session.sessionYear}>
                        {session.sessionYear}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              <div className="flex justify-between pt-4">
                <Button variant="outline" onClick={() => setIsSettingsDialogOpen(false)}>
                  Cancel
                </Button>
                <Button 
                  onClick={() => updateGlobalSettings.mutate({term: globalTerm, session: globalSession, schoolId: selectedSchoolId || undefined})}
                  disabled={updateGlobalSettings.isPending}
                >
                  {updateGlobalSettings.isPending ? "Updating..." : "Update Settings"}
                </Button>
              </div>

              {/* Download App Section */}
              <div className="mt-8 pt-6 border-t">
                <div className="space-y-3">
                  <h3 className="font-semibold text-sm flex items-center gap-2">
                    <Download className="w-4 h-4" />
                    Download App
                  </h3>
                  <p className="text-xs text-gray-600">
                    Install Seat of Wisdom Academy as a desktop application. It will work offline and appear in your Start menu.
                  </p>
                  <Button 
                    className="w-full"
                    onClick={() => {
                      if (window.location.protocol === 'https:') {
                        toast({
                          title: "Install Instructions",
                          description: "Click the install icon (⬇️) in your address bar at the top right, then click 'Install'.",
                        });
                      } else {
                        toast({
                          title: "HTTPS Required",
                          description: "The app must be accessed over HTTPS to install. It's already secure on https://yourdomain.com",
                          variant: "destructive"
                        });
                      }
                    }}
                  >
                    <Download className="w-4 h-4 mr-2" />
                    Install App
                  </Button>
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Subject Assignment Dialog */}
        <Dialog open={isAssignSubjectDialogOpen} onOpenChange={setIsAssignSubjectDialogOpen}>
          <DialogContent className="w-[95vw] max-w-md">
            <DialogHeader>
              <DialogTitle>Assign Subject to Class</DialogTitle>
              <DialogDescription>
                Select a class and subject to create the assignment
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label htmlFor="classForSubject">Select Class</Label>
                <Select value={selectedClassForSubject} onValueChange={setSelectedClassForSubject}>
                  <SelectTrigger className="w-full h-11">
                    <SelectValue placeholder="Choose a class" />
                  </SelectTrigger>
                  <SelectContent>
                    {sortClassesByOrder(classes).map((classItem) => (
                      <SelectItem key={classItem.id} value={classItem.id}>
                        {classItem.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="subjectToAssign">Select Subject</Label>
                <Select value={selectedSubjectToAssign} onValueChange={setSelectedSubjectToAssign}>
                  <SelectTrigger className="w-full h-11">
                    <SelectValue placeholder="Choose a subject" />
                  </SelectTrigger>
                  <SelectContent>
                    {subjects.map((subject) => (
                      <SelectItem key={subject.id} value={subject.id}>
                        {subject.name.toUpperCase()} ({subject.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              <div className="flex flex-col sm:flex-row gap-2 sm:justify-between pt-4">
                <Button 
                  variant="outline" 
                  onClick={() => setIsAssignSubjectDialogOpen(false)}
                  className="w-full sm:w-auto h-11"
                >
                  Cancel
                </Button>
                <Button 
                  onClick={() => assignSubjectToClassMutation.mutate({
                    classId: selectedClassForSubject,
                    subjectId: selectedSubjectToAssign
                  })}
                  disabled={!selectedClassForSubject || !selectedSubjectToAssign || assignSubjectToClassMutation.isPending}
                  className="w-full sm:w-auto h-11"
                >
                  {assignSubjectToClassMutation.isPending ? "Assigning..." : "Assign Subject"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Edit Student Dialog */}
        <Dialog open={isEditStudentDialogOpen} onOpenChange={setIsEditStudentDialogOpen}>
          <DialogContent className="w-[95vw] max-w-4xl max-h-[90vh] overflow-y-auto">
            <DialogHeader className="text-center pb-4">
              <DialogTitle className="text-2xl font-bold text-gray-800 dark:text-gray-200">Edit Student Profile</DialogTitle>
              <DialogDescription className="text-gray-600 dark:text-gray-400">
                Update student information and profile details
              </DialogDescription>
            </DialogHeader>
            
            <div className="space-y-8">
              {/* Profile Image Section */}
              <div className="flex flex-col items-center space-y-4 p-6 bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-gray-800 dark:to-gray-700 rounded-lg border">
                <div className="relative">
                  <Avatar className="w-32 h-32 border-4 border-white shadow-lg">
                    <AvatarImage 
                      src={profileImagePreview || studentEditForm.profileImage || editingStudent?.profileImage || ''} 
                      alt={formatStudentName(studentEditForm)}
                    />
                    <AvatarFallback className="text-2xl font-bold bg-gradient-to-br from-blue-400 to-purple-500 text-white">
                      {studentEditForm.firstName?.charAt(0)}{studentEditForm.lastName?.charAt(0)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="absolute -bottom-2 -right-2">
                    <ObjectUploader
                      maxNumberOfFiles={1}
                      maxFileSize={5242880}
                      onGetUploadParameters={async () => {
                        const response = await fetch('/api/objects/upload', {
                          method: 'POST',
                          headers: {
                            'Authorization': `Bearer ${localStorage.getItem('auth_token')}`
                          }
                        });
                        const data = await response.json();
                        return { method: 'PUT' as const, url: data.uploadURL };
                      }}
                      onComplete={async (result) => {
                        if (result.successful?.[0]?.uploadURL && editingStudent) {
                          setIsUploadingProfileImage(true);
                          try {
                            const response = await fetch(`/api/students/${editingStudent.id}/profile-image`, {
                              method: 'PUT',
                              headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer ${localStorage.getItem('auth_token')}`
                              },
                              body: JSON.stringify({ profileImageURL: result.successful[0].uploadURL })
                            });
                            
                            if (response.ok) {
                              const data = await response.json();
                              setStudentEditForm(prev => ({ ...prev, profileImage: data.objectPath }));
                              setProfileImagePreview(data.objectPath);
                              
                              // Refresh the students data to show updated profile image
                              queryClient.invalidateQueries({ queryKey: ['/api/admin/students'] });
                              
                              toast({
                                title: "Success",
                                description: "Profile image updated successfully!"
                              });
                            } else {
                              throw new Error('Failed to update profile image');
                            }
                          } catch (error) {
                            toast({
                              title: "Error",
                              description: "Failed to update profile image",
                              variant: "destructive"
                            });
                          } finally {
                            setIsUploadingProfileImage(false);
                          }
                        }
                      }}
                      buttonClassName="bg-blue-500 hover:bg-blue-600 text-white rounded-full p-2 shadow-lg transition-all duration-200 hover:scale-105"
                    >
                      {isUploadingProfileImage ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Camera className="h-4 w-4" />
                      )}
                    </ObjectUploader>
                  </div>
                </div>
                <div className="text-center">
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Profile Photo</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Click the camera icon to upload a new photo</p>
                </div>
              </div>

              {/* Personal Information */}
              <Card className="border-l-4 border-l-blue-500">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <User className="h-5 w-5 text-blue-500" />
                    Personal Information
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="firstName" className="text-sm font-medium text-gray-700 dark:text-gray-300">First Name *</Label>
                      <Input
                        id="firstName"
                        value={studentEditForm.firstName}
                        onChange={(e) => setStudentEditForm(prev => ({...prev, firstName: e.target.value}))}
                        placeholder="Enter first name"
                        className="transition-all duration-200 focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="lastName" className="text-sm font-medium text-gray-700 dark:text-gray-300">Last Name *</Label>
                      <Input
                        id="lastName"
                        value={studentEditForm.lastName}
                        onChange={(e) => setStudentEditForm(prev => ({...prev, lastName: e.target.value}))}
                        placeholder="Enter last name"
                        className="transition-all duration-200 focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="middleName" className="text-sm font-medium text-gray-700 dark:text-gray-300">Middle Name</Label>
                      <Input
                        id="middleName"
                        value={studentEditForm.middleName}
                        onChange={(e) => setStudentEditForm(prev => ({...prev, middleName: e.target.value}))}
                        placeholder="Enter middle name"
                        className="transition-all duration-200 focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="email" className="text-sm font-medium text-gray-700 dark:text-gray-300">Email Address</Label>
                      <Input
                        id="email"
                        type="email"
                        value={studentEditForm.email}
                        onChange={(e) => setStudentEditForm(prev => ({...prev, email: e.target.value}))}
                        placeholder="Enter email address"
                        className="transition-all duration-200 focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="dateOfBirth" className="text-sm font-medium text-gray-700 dark:text-gray-300">Date of Birth</Label>
                      <Input
                        id="dateOfBirth"
                        type="date"
                        value={studentEditForm.dateOfBirth}
                        onChange={(e) => setStudentEditForm(prev => ({...prev, dateOfBirth: e.target.value}))}
                        className="transition-all duration-200 focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="gender" className="text-sm font-medium text-gray-700 dark:text-gray-300">Gender</Label>
                      <Select value={studentEditForm.gender} onValueChange={(value) => setStudentEditForm(prev => ({...prev, gender: value}))}>
                        <SelectTrigger className="transition-all duration-200 focus:ring-2 focus:ring-blue-500">
                          <SelectValue placeholder="Select gender" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Male">Male</SelectItem>
                          <SelectItem value="Female">Female</SelectItem>
                          <SelectItem value="Other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Academic Information */}
              <Card className="border-l-4 border-l-green-500">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <GraduationCap className="h-5 w-5 text-green-500" />
                    Academic Information
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    <Label htmlFor="classId" className="text-sm font-medium text-gray-700 dark:text-gray-300">Class *</Label>
                    <Select value={studentEditForm.classId} onValueChange={(value) => setStudentEditForm(prev => ({...prev, classId: value}))}>
                      <SelectTrigger className="transition-all duration-200 focus:ring-2 focus:ring-green-500">
                        <SelectValue placeholder="Select class" />
                      </SelectTrigger>
                      <SelectContent>
                        {sortClassesByOrder(classes).map((classItem) => (
                          <SelectItem key={classItem.id} value={classItem.id}>
                            {classItem.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </CardContent>
              </Card>

              {/* Security Information */}
              <Card className="border-l-4 border-l-orange-500">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Shield className="h-5 w-5 text-orange-500" />
                    Security & Status Settings
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="newPassword" className="text-sm font-medium text-gray-700 dark:text-gray-300">New Password</Label>
                    <div className="relative">
                      <Input
                        id="newPassword"
                        type={showNewPassword ? "text" : "password"}
                        value={studentEditForm.newPassword}
                        onChange={(e) => setStudentEditForm(prev => ({...prev, newPassword: e.target.value}))}
                        placeholder="Enter new password (leave blank to keep current)"
                        className="transition-all duration-200 focus:ring-2 focus:ring-orange-500 pr-10"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                        onClick={() => setShowNewPassword(!showNewPassword)}
                      >
                        {showNewPassword ? (
                          <EyeOff className="h-4 w-4 text-gray-400" />
                        ) : (
                          <Eye className="h-4 w-4 text-gray-400" />
                        )}
                      </Button>
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      Leave blank to keep the current password unchanged
                    </p>
                  </div>
                  
                  <div className="flex items-center justify-between p-4 border rounded-lg bg-gray-50 dark:bg-gray-800">
                    <div className="space-y-0.5">
                      <Label htmlFor="isActive" className="text-sm font-medium text-gray-700 dark:text-gray-300">Student Status</Label>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {studentEditForm.isActive ? "Active - Student can access the system" : "Inactive - Student is no longer in school"}
                      </p>
                    </div>
                    <Switch
                      id="isActive"
                      checked={studentEditForm.isActive}
                      onCheckedChange={(checked) => setStudentEditForm(prev => ({...prev, isActive: checked}))}
                      data-testid="switch-student-active"
                    />
                  </div>
                </CardContent>
              </Card>

              {/* Contact Information */}
              <Card className="border-l-4 border-l-purple-500">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Phone className="h-5 w-5 text-purple-500" />
                    Contact Information
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="parentWhatsApp" className="text-sm font-medium text-gray-700 dark:text-gray-300">Parent WhatsApp *</Label>
                      <Input
                        id="parentWhatsApp"
                        value={studentEditForm.parentWhatsApp}
                        onChange={(e) => setStudentEditForm(prev => ({...prev, parentWhatsApp: e.target.value}))}
                        placeholder="Enter parent WhatsApp number"
                        className="transition-all duration-200 focus:ring-2 focus:ring-purple-500"
                        required
                      />
                    </div>
                    <div className="md:col-span-2 space-y-2">
                      <Label htmlFor="address" className="text-sm font-medium text-gray-700 dark:text-gray-300">Home Address</Label>
                      <Textarea
                        id="address"
                        value={studentEditForm.address}
                        onChange={(e) => setStudentEditForm(prev => ({...prev, address: e.target.value}))}
                        placeholder="Enter complete home address"
                        className="transition-all duration-200 focus:ring-2 focus:ring-purple-500 min-h-[80px]"
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Financial Information */}
              <Card className="border-l-4 border-l-emerald-500">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <DollarSign className="h-5 w-5 text-emerald-500" />
                    Financial Information
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {user?.role === 'admin' && (
                    <div className="mb-5 space-y-2">
                      <p className="text-sm font-medium">Student type: {editingStudent?.studentType === 'new' ? 'New Student' : 'Returning (Old Student)'}</p>
                      {editingStudent?.studentType === 'new' && (
                        <>
                          <label className="flex min-h-11 items-center gap-3 rounded-md border p-3 cursor-pointer">
                            <input type="checkbox" className="h-5 w-5 shrink-0" checked={markStudentReturning}
                              onChange={event => setMarkStudentReturning(event.target.checked)}
                              data-testid="checkbox-mark-student-returning" />
                            <span className="text-sm">Change to Returning (Old Student)</span>
                          </label>
                          <p className="text-xs text-muted-foreground">
                            Applies when you save. Current tuition will use the returning-student rate unless an individual charge is already saved. Recorded payments and saved past-term charges are unchanged.
                          </p>
                        </>
                      )}
                    </div>
                  )}

                  <div className="space-y-2 max-w-xs">
                    <Label htmlFor="discount" className="text-sm font-medium text-gray-700 dark:text-gray-300">Tuition Discount (₦)</Label>
                    <Input
                      id="discount"
                      type="number"
                      min="0"
                      step="0.01"
                      value={studentEditForm.discount}
                      onChange={(e) => setStudentEditForm(prev => ({...prev, discount: e.target.value}))}
                      placeholder="0"
                      className="transition-all duration-200 focus:ring-2 focus:ring-emerald-500"
                      data-testid="input-student-discount"
                    />
                    <p className="text-xs text-muted-foreground">
                      Fixed amount deducted from this student's tuition every term. Leave as 0 if no discount applies.
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>
            
            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row justify-between gap-3 pt-6 border-t">
              <Button
                variant="outline"
                onClick={() => {
                  setIsEditStudentDialogOpen(false);
                  setProfileImagePreview("");
                  setStudentEditForm(prev => ({...prev, newPassword: ""}));
                }}
                className="transition-all duration-200 hover:bg-gray-50 dark:hover:bg-gray-800"
              >
                <X className="h-4 w-4 mr-2" />
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (editingStudent) {
                    updateStudentMutation.mutate({
                      id: editingStudent.id,
                      ...studentEditForm,
                      ...(user?.role === 'admin' && markStudentReturning && editingStudent.studentType === 'new'
                        ? { studentType: 'returning', reason: 'Main Admin changed New Student to Returning (Old Student)' } : {}),
                      discount: studentEditForm.discount === "" ? 0 : parseFloat(studentEditForm.discount)
                    });
                  }
                }}
                disabled={updateStudentMutation.isPending || !editingStudent}
                className="bg-gradient-to-r from-blue-500 to-purple-600 hover:from-blue-600 hover:to-purple-700 text-white transition-all duration-200 transform hover:scale-105"
              >
                {updateStudentMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Updating...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4 mr-2" />
                    Update Student
                  </>
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>


        {/* Report Generation Dialog */}
        <Dialog open={isReportDialogOpen} onOpenChange={setIsReportDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Generate Report Card</DialogTitle>
              <DialogDescription>
                Generate report card for {formatStudentName(selectedStudentForReport?.user)}
              </DialogDescription>
            </DialogHeader>
            
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Term and Session</Label>
                <Select 
                  value={`${reportTerm}|${reportSession}`} 
                  onValueChange={(value) => {
                    const [term, session] = value.split('|');
                    setReportTerm(term);
                    setReportSession(session);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select term and session" />
                  </SelectTrigger>
                  <SelectContent>
                    {academicTerms.map((term) => {
                      const session = academicSessions.find(s => s.id === term.sessionId);
                      if (!session) return null;
                      return (
                        <SelectItem key={term.id} value={`${term.termName}|${session.sessionYear}`}>
                          {term.termName}, {session.sessionYear}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Next Term Resumption Date</Label>
                <input
                  type="date"
                  value={nextTermResumptionDate}
                  onChange={(e) => setNextTermResumptionDate(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-4">
                <Button
                  variant="outline"
                  onClick={() => setIsReportDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  onClick={async () => {
                    if (selectedStudentForReport && nextTermResumptionDate) {
                      if (isThirdTerm(reportTerm)) {
                        let nextClassResult: { nextClass: string | null; nextClassId: string | null; isGraduation: boolean };
                        try {
                          nextClassResult = await queryClient.fetchQuery({
                            queryKey: ['/api/admin/classes', selectedStudentForReport.classId, 'next-class'],
                            queryFn: () => apiRequest(`/api/admin/classes/${selectedStudentForReport.classId}/next-class`),
                            staleTime: 5 * 60 * 1000,
                          });
                        } catch {
                          nextClassResult = getNextClass(selectedStudentForReport.class);
                        }
                        const { nextClass } = nextClassResult;
                        if (nextClass) {
                          setStudentsToPromote([selectedStudentForReport.id]);
                          setIsPromotionDialogOpen(true);
                          setIsReportDialogOpen(false);
                        } else {
                          setIsReportDialogOpen(false);
                          await generateReportCard(selectedStudentForReport, nextTermResumptionDate, reportTerm, reportSession);
                        }
                      } else {
                        setIsReportDialogOpen(false);
                        await generateReportCard(selectedStudentForReport, nextTermResumptionDate, reportTerm, reportSession);
                      }
                    }
                  }}
                  disabled={!nextTermResumptionDate}
                  className="bg-blue-600 hover:bg-blue-700"
                >
                  <FileText className="h-4 w-4 mr-2" />
                  Generate Report
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Promotion Dialog */}
        <Dialog open={isPromotionDialogOpen} onOpenChange={setIsPromotionDialogOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Student Promotion</DialogTitle>
              <DialogDescription>
                This is a Third Term report. Would you like to promote this student to the next class?
              </DialogDescription>
            </DialogHeader>
            
            <div className="space-y-4">
              {selectedStudentForReport && (() => {
                const { nextClass, isGraduation } = resolvedReportNextClass;
                
                return (
                  <div className="p-4 bg-blue-50 rounded-lg">
                    <div className="flex items-center space-x-3 mb-3">
                      <UserCheck className="h-8 w-8 text-blue-600" />
                      <div>
                        <p className="font-medium">
                          {formatStudentName(selectedStudentForReport.user)}
                        </p>
                        <p className="text-sm text-gray-600">
                          ID: {selectedStudentForReport.studentId}
                        </p>
                      </div>
                    </div>
                    
                    <div className="space-y-2">
                      <div className="flex justify-between">
                        <span className="text-sm">Current Class:</span>
                        <span className="text-sm font-medium">{selectedStudentForReport.class.name}</span>
                      </div>
                      
                      {nextClass && (
                        <div className="flex justify-between">
                          <span className="text-sm">Promote to:</span>
                          <span className="text-sm font-medium text-green-600">
                            {isGraduation ? "🎓 Graduated" : nextClass}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="flex justify-between space-x-3">
                <Button
                  variant="outline"
                  onClick={async () => {
                    if (selectedStudentForReport && nextTermResumptionDate) {
                      setIsPromotionDialogOpen(false);
                      await generateReportCard(selectedStudentForReport, nextTermResumptionDate, reportTerm, reportSession);
                    }
                  }}
                  className="flex-1"
                >
                  Skip Promotion
                </Button>
                <Button
                  onClick={async () => {
                    if (selectedStudentForReport) {
                      let nextClassResult2: { nextClass: string | null; nextClassId: string | null; isGraduation: boolean };
                      try {
                        nextClassResult2 = await queryClient.fetchQuery({
                          queryKey: ['/api/admin/classes', selectedStudentForReport.classId, 'next-class'],
                          queryFn: () => apiRequest(`/api/admin/classes/${selectedStudentForReport.classId}/next-class`),
                          staleTime: 5 * 60 * 1000,
                        });
                      } catch {
                        nextClassResult2 = getNextClass(selectedStudentForReport.class);
                      }
                      const { nextClass, nextClassId, isGraduation } = nextClassResult2;
                      
                      if (nextClass && nextTermResumptionDate) {
                        setIsPromotionDialogOpen(false);
                        await generateReportCard(
                          selectedStudentForReport,
                          nextTermResumptionDate,
                          reportTerm,
                          reportSession,
                          nextClass
                        );
                        
                        if (isGraduation) {
                          // Final class: mark the student as graduated instead of moving them
                          promoteStudentsMutation.mutate({
                            currentClassId: selectedStudentForReport.classId,
                            nextClassId: 'graduated',
                            studentIds: [selectedStudentForReport.id]
                          });
                        } else if (nextClassId) {
                          promoteStudentsMutation.mutate({
                            currentClassId: selectedStudentForReport.classId,
                            nextClassId: nextClassId,
                            studentIds: [selectedStudentForReport.id]
                          });
                        }
                      }
                    }
                    setIsPromotionDialogOpen(false);
                  }}
                  className="flex-1 bg-green-600 hover:bg-green-700"
                >
                  <UserCheck className="h-4 w-4 mr-2" />
                  Promote & Generate
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Export Dialog */}
        <Dialog open={isExportDialogOpen} onOpenChange={setIsExportDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Export Student Data</DialogTitle>
              <DialogDescription>
                Choose which class data to export
              </DialogDescription>
            </DialogHeader>
            
            <div className="space-y-4">
              <div>
                <Label htmlFor="exportClass">Select Class</Label>
                <Select value={selectedExportClass} onValueChange={setSelectedExportClass}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose class to export" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Classes</SelectItem>
                    {sortClassesByOrder(classes).map((classItem) => (
                      <SelectItem key={classItem.id} value={classItem.id}>
                        {classItem.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex justify-center">
                <Button 
                  onClick={() => {
                    exportStudentData('excel');
                    setIsExportDialogOpen(false);
                  }}
                  disabled={!selectedExportClass}
                  variant="outline"
                  className="w-full"
                >
                  <FileText className="h-4 w-4 mr-2" />
                  Export as Excel
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Delete Class Confirmation Dialog */}
        <Dialog open={isDeleteClassDialogOpen} onOpenChange={setIsDeleteClassDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="text-red-600">Delete Class</DialogTitle>
              <DialogDescription>
                Are you sure you want to delete this class? This action cannot be undone and may affect associated data including student enrollments, scores, and attendance records.
              </DialogDescription>
            </DialogHeader>
            {selectedClassForDeletion && (
              <div className="py-4">
                <div className="p-4 bg-red-50 rounded-lg border border-red-200">
                  <div className="flex items-center space-x-2 mb-2">
                    <BookOpen className="h-4 w-4 text-red-600" />
                    <span className="font-medium text-red-800">
                      {selectedClassForDeletion.name}
                    </span>
                  </div>
                  <p className="text-sm text-red-700">Class ID: {selectedClassForDeletion.id}</p>
                  <p className="text-sm text-red-700">School: {selectedClassForDeletion.school?.name}</p>
                </div>
              </div>
            )}
            <div className="flex justify-end space-x-3">
              <Button
                variant="outline"
                onClick={() => {
                  setIsDeleteClassDialogOpen(false);
                  setSelectedClassForDeletion(null);
                }}
                data-testid="button-cancel-delete-class"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (selectedClassForDeletion) {
                    deleteClassMutation.mutate(selectedClassForDeletion.id);
                  }
                }}
                disabled={deleteClassMutation.isPending}
                data-testid="button-confirm-delete-class"
              >
                {deleteClassMutation.isPending ? "Deleting..." : "Delete Class"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Delete Student Confirmation Dialog */}
        <Dialog open={isDeleteStudentDialogOpen} onOpenChange={setIsDeleteStudentDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="text-red-600">Delete Student</DialogTitle>
              <DialogDescription>
                Are you sure you want to delete this student? This action cannot be undone and will remove all associated data including grades, attendance records, and financial information.
              </DialogDescription>
            </DialogHeader>
            {selectedStudentForDeletion && (
              <div className="py-4">
                <div className="p-4 bg-red-50 rounded-lg border border-red-200">
                  <div className="flex items-center space-x-2 mb-2">
                    <User className="h-4 w-4 text-red-600" />
                    <span className="font-medium text-red-800">
                      {formatStudentName(selectedStudentForDeletion.user)}
                    </span>
                  </div>
                  <p className="text-sm text-red-700">{selectedStudentForDeletion.user.email}</p>
                  <p className="text-sm text-red-700">Student ID: {selectedStudentForDeletion.studentId}</p>
                  <Badge className="bg-blue-500 text-white mt-2">
                    Student
                  </Badge>
                </div>
              </div>
            )}
            <div className="flex justify-end space-x-3">
              <Button
                variant="outline"
                onClick={() => {
                  setIsDeleteStudentDialogOpen(false);
                  setSelectedStudentForDeletion(null);
                }}
                data-testid="button-cancel-delete"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (selectedStudentForDeletion) {
                    deleteStudentMutation.mutate(selectedStudentForDeletion.user.id);
                  }
                }}
                disabled={deleteStudentMutation.isPending}
                data-testid="button-confirm-delete"
              >
                {deleteStudentMutation.isPending ? "Deleting..." : "Delete Student"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      {/* Advance Term Dialog */}
      <Dialog open={isAdvanceTermDialogOpen} onOpenChange={(open) => { setIsAdvanceTermDialogOpen(open); if (!open) setSchoolToAdvanceTerm(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Advance Term</DialogTitle>
            <DialogDescription>
              Move <strong>{schoolToAdvanceTerm?.name}</strong> to the next academic term.
            </DialogDescription>
          </DialogHeader>
          {advanceTermSchoolInfo ? (() => {
            const cur = { term: advanceTermSchoolInfo.currentTerm, session: advanceTermSchoolInfo.currentSession };
            const next = getNextTermInfo(cur.term, cur.session);
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 bg-muted rounded-lg text-center">
                    <p className="text-xs text-muted-foreground mb-1">Current</p>
                    <p className="text-sm font-semibold">{cur.term}</p>
                    <p className="text-xs text-muted-foreground">{cur.session}</p>
                  </div>
                  <div className="p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg text-center border border-blue-200 dark:border-blue-800">
                    <p className="text-xs text-muted-foreground mb-1">Will become</p>
                    <p className="text-sm font-semibold text-blue-700 dark:text-blue-300">{next.term}</p>
                    <p className="text-xs text-muted-foreground">{next.session}</p>
                  </div>
                </div>
                {next.session !== cur.session && (
                  <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 p-2.5 rounded-lg">
                    ⚠ This will also start a new session: <strong>{next.session}</strong>
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setIsAdvanceTermDialogOpen(false)}>Cancel</Button>
                  <Button
                    onClick={() => advanceTermMutation.mutate(schoolToAdvanceTerm!.id)}
                    disabled={advanceTermMutation.isPending}
                    className="bg-blue-600 hover:bg-blue-700"
                  >
                    {advanceTermMutation.isPending ? "Advancing…" : "Confirm Advance"}
                  </Button>
                </div>
              </div>
            );
          })() : (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!deactivationSelection} onOpenChange={open => { if (!open && !deactivateStudentsMutation.isPending) setDeactivationSelection(null); }}>
        <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>Deactivate {deactivationSelection?.students.length} students?</DialogTitle>
            <DialogDescription>These students will be unable to log in and will leave the active student list. Their scores, payments and class records will be kept. This does not mark them as withdrawn. You can reactivate them using Show inactive and Edit Student.</DialogDescription></DialogHeader>
          <div className="max-h-52 overflow-y-auto space-y-2">{deactivationSelection?.students.map(s => <p key={s.id} className="text-sm break-words">{formatStudentName(s.user)} <span className="text-muted-foreground">({s.studentId})</span></p>)}</div>
          <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={deactivateStudentsMutation.isPending} onClick={() => setDeactivationSelection(null)}>Cancel</Button>
            <Button variant="destructive" disabled={deactivateStudentsMutation.isPending || !deactivationSelection?.students.length} onClick={() => deactivationSelection && deactivateStudentsMutation.mutate(deactivationSelection)}>{deactivateStudentsMutation.isPending ? 'Deactivating…' : 'Confirm deactivation'}</Button></div>
        </DialogContent>
      </Dialog>

      {/* Change Student Class Dialog */}
      <Dialog open={isChangeClassDialogOpen} onOpenChange={(open) => { if (changeStudentClassMutation.isPending) return; setIsChangeClassDialogOpen(open); if (!open) { setTargetClassForChange(""); setCarryScoresOnChange(false); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Change Class</DialogTitle>
            <DialogDescription>
              Move {selectedStudentsForClassChange.size} student{selectedStudentsForClassChange.size !== 1 ? 's' : ''} to a different class.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="text-sm font-medium">Move to class</Label>
              <Select value={targetClassForChange} onValueChange={setTargetClassForChange} disabled={changeStudentClassMutation.isPending}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select target class..." />
                </SelectTrigger>
                <SelectContent>
                  {sortClassesByOrder(
                    classes.filter((c: any) => c.id !== selectedClassForStudents)
                  ).map((c: any) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="rounded-md border p-3 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="carry-class-scores" className="font-medium">Carry scores to new class</Label>
                <Switch id="carry-class-scores" checked={carryScoresOnChange} onCheckedChange={setCarryScoresOnChange}
                  disabled={changeStudentClassMutation.isPending || !academicInfo?.currentTerm || !academicInfo?.currentSession} />
              </div>
              <p className="text-xs text-muted-foreground">{academicInfo?.currentTerm && academicInfo?.currentSession
                ? academicInfo.currentTerm + " · " + academicInfo.currentSession
                : "Active term/session unavailable"}</p>
              <p className="text-xs text-muted-foreground">Copy recorded CA1, CA2 and exam marks for subjects shared by both classes. Original scores stay intact. Existing destination marks are never overwritten; unmatched and unregistered optional subjects are skipped.</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={changeStudentClassMutation.isPending} onClick={() => setIsChangeClassDialogOpen(false)}>Cancel</Button>
              <Button
                disabled={!targetClassForChange || changeStudentClassMutation.isPending || (carryScoresOnChange && (!academicInfo?.currentTerm || !academicInfo?.currentSession))}
                onClick={() => changeStudentClassMutation.mutate({ studentIds: Array.from(selectedStudentsForClassChange), nextClassId: targetClassForChange })}
                className="bg-blue-600 hover:bg-blue-700"
              >
                {changeStudentClassMutation.isPending ? "Moving..." : carryScoresOnChange ? "Move & carry scores" : "Move Students"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      </div>
    </TooltipProvider>
  );
}
