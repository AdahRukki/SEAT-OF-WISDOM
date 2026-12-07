import { matchesTotalPaymentStatus } from "@/lib/total-payment-balance";
import { RequestError } from "@/components/request-error";
import { ledgerQueryOptions } from "@/lib/ledger-query";
import { formatStudentName } from "@shared/student-name";
import { FinanceDataDetails } from "./finance-data-details";
import { BulkPaymentReceipts, receiptCandidates, type ReceiptCandidate } from "./bulk-payment-receipts";
import { PaymentDateFilters } from "./payment-date-filters";
import { buildLedgerWorkbook } from "@/lib/ledger-workbook";
import type { LedgerPayment } from "@shared/ledger-payments";
import { confirmationRangeLabel } from "@/components/confirmation-date-filter";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent, DropdownMenuCheckboxItem } from "@/components/ui/dropdown-menu";
import "@/components/finance-mobile.css";

function formatRecordedAt(value: string | Date | null | undefined): string {
  if (!value) return "Not available";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos", day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).format(date) + " WAT";
}

import { useState, useEffect, Fragment } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Users, Eye, Search, Loader2, Printer, FileText, FileSpreadsheet, Columns3, Wallet } from "lucide-react";
import { DuplicateReviewSheet } from "@/components/duplicate-review-sheet";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import * as XLSX from "xlsx";
import { useAuth } from "@/hooks/use-auth";

const COLUMN_DEFS = [
  { key: "name", label: "Student Name", required: true },
  { key: "studentId", label: "SOWA ID" },
  { key: "className", label: "Class" },
  { key: "studentType", label: "Student Type" },
  { key: "parentWhatsapp", label: "Parent WhatsApp" },
  { key: "tuition", label: "Tuition Fee (₦)" },
  { key: "discount", label: "Discount (₦)" },
  { key: "paid", label: "Total Paid (₦)" },
  { key: "misc", label: "Other payments (₦)" },
  { key: "balance", label: "Balance (₦)" },
  { key: "status", label: "Status" },
  { key: "lastPayment", label: "Last Payment" },
] as const;
type ColKey = typeof COLUMN_DEFS[number]["key"];
const ALL_COL_KEYS: ColKey[] = COLUMN_DEFS.map((c) => c.key);
const COLUMNS_STORAGE_KEY_PREFIX = "sowa_finance_visible_columns";
// Sensitive columns are OFF by default for confidentiality on first use.
const DEFAULT_OFF: Set<ColKey> = new Set<ColKey>(["parentWhatsapp"]);

function storageKeyFor(userId?: string | null): string {
  return `${COLUMNS_STORAGE_KEY_PREFIX}:${userId || "anon"}`;
}

function loadVisibleColumns(userId?: string | null): Set<ColKey> {
  try {
    const raw = localStorage.getItem(storageKeyFor(userId));
    if (raw) {
      const arr = JSON.parse(raw) as string[];
      const valid = arr.filter((k): k is ColKey => (ALL_COL_KEYS as string[]).includes(k));
      const set = new Set<ColKey>(valid);
      set.add("name");
      return set;
    }
  } catch {}
  return new Set<ColKey>(ALL_COL_KEYS.filter((k) => !DEFAULT_OFF.has(k)));
}

function getEntryStatus(e: { tuitionAssigned: number; tuitionPaid: number; tuitionKnown: boolean }): string {
  if (!e.tuitionKnown) return "Not verified";
  if (!e.tuitionAssigned) return "—";
  if (e.tuitionPaid >= e.tuitionAssigned) return "Paid";
  if (e.tuitionPaid > 0) return "Partial";
  return "Owing";
}

function sanitizeFilenamePart(s: string): string {
  return (s || "").trim().replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "all";
}

function formatLedgerDate(value: string | Date | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  let d: Date;
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, day] = value.split("-").map(Number);
      d = new Date(y, m - 1, day);
    } else {
      const normalized = value.includes("T") ? value : value.replace(" ", "T");
      d = new Date(normalized);
    }
  } else {
    d = value;
  }
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

interface LedgerEntry {
  studentDbId: string;
  studentId: string;
  firstName: string; middleName?: string | null;
  lastName: string;
  className: string;
  classId: string;
  parentWhatsapp: string | null;
  /** 'new' | 'returning' — effective type for the requested term/session */
  studentType: string;
  totalPaid: number;
  tuitionPaid: number;
  nonTuitionPaid: number;
  tuitionKnown: boolean;
  discountKnown: boolean;
  tuitionSource: string;
  tuitionReason?: string | null;
  historicalDiscountNote?: string | null;
  accountActive?: boolean;
  totalAssigned: number;
  tuitionAssigned: number;
  discount: number;
  balance: number;
  paymentCount: number;
  lastPaymentDate: string | null;
  lastConfirmedAt?: string | null;
}

interface SchoolClass {
  id: string;
  name: string;
  sortOrder?: number | null;
}

interface PaymentRecord {
  id: string;
  paymentRecordId?: string;
  amount: string;
  purpose: string | null;
  paymentMethod: string | null;
  reference: string | null;
  status: string;
  paymentDate: string | null;
  createdAt?: string | null;
  confirmedAt?: string | null;
  isSplit?: boolean;
  possibleDuplicate?: boolean;
}

interface LedgerMeta {
  hasTuitionFeeType: boolean;
  hasGlobalTuition: boolean;
  hasScopedTuition: boolean; historical?: boolean;
}

export interface LedgerResponse {
  classBreakdown: ReturnType<typeof import("@shared/tuition-summary").summarizeTuitionByClass>;
  summary: ReturnType<typeof import("@shared/tuition-summary").summarizeTuition>;
  entries: LedgerEntry[];
  meta: LedgerMeta;
}

interface PaymentLedgerProps {
  schoolId?: string;
  schoolName?: string;
  currentTerm?: string;
  currentSession?: string;
  userRole?: string;
  onOpenTuitionSetup?: () => void;
  onPeriodChange?: (term: string, session: string) => void;
  availableSessions?: string[];
}

export function PaymentLedger({ schoolId, schoolName, currentTerm, currentSession, userRole, onOpenTuitionSetup, onPeriodChange, availableSessions }: PaymentLedgerProps) {
  const { user } = useAuth();
  const userId = user?.id;
  const [selectedClassId, setSelectedClassId] = useState<string>("all");
  const [localTerm, setLocalTerm] = useState<string>(currentTerm || "");
  const selectedTerm = onPeriodChange ? currentTerm || "" : localTerm;
  const setSelectedTerm = (term: string) => onPeriodChange ? onPeriodChange(term, currentSession || "") : setLocalTerm(term);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [firstPaymentOnly, setFirstPaymentOnly] = useState(false);
  const [exportingRecords, setExportingRecords] = useState(false);
  const [exportingTuitionReport, setExportingTuitionReport] = useState(false);
  const [exportError, setExportError] = useState("");
  const [receiptChoices,setReceiptChoices] = useState<ReceiptCandidate[] | null>(null);
  const [confirmedFrom, setConfirmedFrom] = useState("");
  const [confirmedTo, setConfirmedTo] = useState("");
  const confirmationFiltered = !!(confirmedFrom || confirmedTo);
  const invalidConfirmationRange = !!(confirmedFrom && confirmedTo && confirmedFrom > confirmedTo);
  const [localSession, setLocalSession] = useState<string>(currentSession || "");
  const selectedSession = onPeriodChange ? currentSession || "" : localSession;
  const setSelectedSession = (session: string) => onPeriodChange ? onPeriodChange(currentTerm || "", session) : setLocalSession(session);
  const [nameSearch, setNameSearch] = useState<string>("");
  const [selectedStudent, setSelectedStudent] = useState<LedgerEntry | null>(null);
  const [reviewPair, setReviewPair] = useState<{ kind: 'transaction' | 'payment'; id: string } | null>(null);
  const [tuitionBannerDismissed, setTuitionBannerDismissed] = useState<string>("");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<"all" | "no-payment" | "partial" | "fully-paid">("all");
  const [studentTypeFilter, setStudentTypeFilter] = useState<string>("all");
  const [visibleColumns, setVisibleColumns] = useState<Set<ColKey>>(() => loadVisibleColumns(userId));

  // Re-hydrate per-user preferences when the signed-in user changes.
  useEffect(() => {
    setVisibleColumns(loadVisibleColumns(userId));
  }, [userId]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKeyFor(userId), JSON.stringify(Array.from(visibleColumns)));
    } catch {}
  }, [visibleColumns, userId]);

  const toggleColumn = (key: ColKey) => {
    if (key === "name") return;
    setVisibleColumns((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      next.add("name");
      return next;
    });
  };
  const isCol = (k: ColKey) => visibleColumns.has(k) && !(confirmationFiltered && ["balance", "status", "misc"].includes(k));

  useEffect(() => {
    if (currentTerm) setLocalTerm(currentTerm);
  }, [currentTerm]);
  useEffect(() => {
    if (currentSession) setLocalSession(currentSession);
  }, [currentSession]);

  const { data: sessions = [] } = useQuery<{ id: string; sessionYear: string }[]>({
    queryKey: ["/api/admin/academic-sessions"],
    queryFn: async () => {
      const token = localStorage.getItem("auth_token");
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const res = await fetch("/api/admin/academic-sessions", { credentials: "include", headers });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const sessionOptions: string[] = availableSessions?.length ? availableSessions : sessions.length > 0
    ? sessions.map((s) => s.sessionYear)
    : (() => {
        const base = currentSession
          ? parseInt(currentSession.split("/")[0]) || new Date().getFullYear()
          : new Date().getFullYear();
        return [`${base - 1}/${base}`, `${base}/${base + 1}`, `${base + 1}/${base + 2}`];
      })();

  const { data: schoolClasses = [] } = useQuery<SchoolClass[]>({
    queryKey: ["/api/admin/classes", schoolId],
    queryFn: async () => {
      const token = localStorage.getItem("auth_token");
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const res = await fetch(`/api/admin/classes?schoolId=${schoolId}`, { credentials: "include", headers });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!schoolId && !invalidConfirmationRange && (!onPeriodChange || !!selectedTerm && !!selectedSession),
  });

  const firstPaymentActive = firstPaymentOnly && !!selectedTerm && !!selectedSession && confirmationFiltered;
  const params = new URLSearchParams();
  if (firstPaymentActive) params.set("firstPaymentOnly", "true");
  if (schoolId) params.set("schoolId", schoolId);
  if (selectedClassId && selectedClassId !== "all") params.set("classId", selectedClassId);
  if (selectedTerm) params.set("term", selectedTerm);
  if (selectedSession) params.set("session", selectedSession);
  if (confirmedFrom) params.set("confirmedFrom", confirmedFrom);
  if (confirmedTo) params.set("confirmedTo", confirmedTo);

  // The unfiltered query is also observed by the Finance cards. Class selection
  // filters these rows locally; date filters intentionally use a separate view.
  const { data: ledgerResponse, isLoading, isError: ledgerError, refetch: retryLedger, isFetching: fetchingLedger } = useQuery<LedgerResponse>(
    ledgerQueryOptions(schoolId, selectedTerm, selectedSession, confirmedFrom, confirmedTo, firstPaymentActive, !invalidConfirmationRange)
  );
  const ledger: LedgerEntry[] = (ledgerResponse?.entries ?? []).filter(entry => selectedClassId === "all" || entry.classId === selectedClassId);
  useEffect(() => {
    setSelectedStudent(previous => previous
      ? ledgerResponse?.entries.find(entry => entry.studentDbId === previous.studentDbId) ?? null
      : null);
  }, [ledgerResponse]);
  const classOptions = Array.from(new Map([...schoolClasses.map(cls => [cls.id,cls] as const),...ledger.filter(entry => !!entry.classId).map(entry => [entry.classId,{id:entry.classId,name:entry.className}] as const)]).values());
  const ledgerMeta: LedgerMeta = ledgerResponse?.meta ?? { hasTuitionFeeType: false, hasGlobalTuition: false, hasScopedTuition: false };

  const { data: allStudentRecords = [], isLoading: recordsLoading } = useQuery<PaymentRecord[]>({
    queryKey: ["/api/payments/student-history", schoolId, selectedStudent?.studentDbId, selectedTerm, selectedSession],
    queryFn: async () => {
      const token = localStorage.getItem("auth_token");
      const headers: Record<string, string> = {};
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const url = `/api/payments/student-history/${selectedStudent!.studentDbId}?schoolId=${schoolId}&status=confirmed` +
        (selectedTerm ? `&term=${encodeURIComponent(selectedTerm)}` : "") +
        (selectedSession ? `&session=${encodeURIComponent(selectedSession)}` : "");
      const res = await fetch(url, { credentials: "include", headers });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!selectedStudent && !!schoolId,
  });

  const studentRecords = allStudentRecords.filter(rec => {
    if (!confirmationFiltered) return true;
    if (!rec.confirmedAt) return false;
    const value = Date.parse(rec.confirmedAt);
    return Number.isFinite(value)
      && (!confirmedFrom || value >= Date.parse(confirmedFrom + "T00:00:00+01:00"))
      && (!confirmedTo || value < Date.parse(confirmedTo + "T00:00:00+01:00") + 86400000);
  });
  const filterEntries = (ledger: LedgerEntry[], forBalanceDownload = false) => {
    const searchedLedger = nameSearch.trim()
      ? (Array.isArray(ledger) ? ledger : []).filter((e) => {
          const q = nameSearch.toLowerCase();
          const name = formatStudentName(e).toLowerCase();
          const sid = (e?.studentId ?? "").toLowerCase();
          return name.includes(q) || sid.includes(q);
        })
      : (Array.isArray(ledger) ? ledger : []);

    // Payment status uses the existing tuition-paid values, independent of
    // payments for other items. Type filter narrows to new or returning students.
    // Both flow through to the table, count, Excel export, Print view, and
    // admin grand total because they all read from filteredLedger.
    return (() => {
      let result = searchedLedger.filter((e) => {
        if (e.accountActive === false) return false;
        if (confirmationFiltered) return e.paymentCount > 0;
        if (forBalanceDownload) return matchesTotalPaymentStatus(e, paymentStatusFilter);
        const assigned = e.tuitionAssigned;
        const paid = e.tuitionPaid;
        if (paymentStatusFilter === "no-payment") return paid === 0;
        if (paymentStatusFilter === "partial") return e.tuitionKnown && paid > 0 && paid < assigned;
        if (paymentStatusFilter === "fully-paid") return e.tuitionKnown && assigned > 0 && paid >= assigned;
        return true;
      });
      if (studentTypeFilter !== "all") {
        result = result.filter((e) => (e.studentType ?? "returning") === studentTypeFilter);
      }
      return result;
    })();

  };
  const filteredLedger = filterEntries(ledger);

  const handlePrint = () => {
    document.body.classList.add("printing-finance");
    const cleanup = () => {
      document.body.classList.remove("printing-finance");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.print();
    // Safety net for browsers that don't fire afterprint reliably.
    setTimeout(cleanup, 5000);
  };

  const buildExportRows = () => {
    return filteredLedger.map((e, idx) => {
      const tuition = e.tuitionAssigned || 0;
      const paid = e.totalPaid || 0;
      const misc = e.nonTuitionPaid || 0;
      const balance = e.balance || 0;
      // Order matches the on-screen table for predictability.
      const row: Record<string, string | number> = { "#": idx + 1 };
      if (isCol("name")) row["Student Name"] = formatStudentName(e);
      if (isCol("className")) row["Class"] = e.className || "";
      if (isCol("studentId")) row["SOWA ID"] = e.studentId || "";
      if (isCol("studentType")) row["Student Type"] = e.studentType === "new" ? "New" : "Returning";
      if (isCol("parentWhatsapp")) row["Parent WhatsApp"] = e.parentWhatsapp || "";
      if (isCol("tuition")) row["Tuition Fee (NGN)"] = e.tuitionKnown ? tuition : "Not verified";
      row["Charge source"] = e.tuitionSource;
      row["Verification notes"] = e.tuitionReason || e.historicalDiscountNote || "";
      if (isCol("discount")) row["Discount (NGN)"] = e.discountKnown ? e.discount || 0 : "Not verified";
      if (isCol("paid")) row[confirmationFiltered ? "Confirmed in range (NGN)" : "Total Paid (NGN)"] = paid;
      if (isCol("misc")) row["Other payments (NGN)"] = misc;
      if (isCol("balance")) row["Balance (NGN)"] = e.tuitionKnown ? balance : "Not verified";
      if (isCol("status")) row["Status"] = getEntryStatus(e);
      if (isCol("lastPayment")) { row["Last Payment"] = formatLedgerDate(e.lastPaymentDate); row["Last Confirmed (WAT)"] = formatRecordedAt(e.lastConfirmedAt); }
      return row;
    });
  };

  const handleExportExcel = () => {
    const rows = buildExportRows();
    if (rows.length === 0) return;
    const className = selectedClassId === "all"
      ? "all-classes"
      : (classOptions.find((c) => c.id === selectedClassId)?.name || "class");

    // Append a Grand Total row mirroring the on-screen totals (admin-only).
    if (userRole === "admin" && filteredLedger.length > 0) {
      const totals = filteredLedger.reduce(
        (acc, e) => {
          const tuition = e.tuitionAssigned || 0;
          const paid = e.totalPaid || 0;
          acc.tuition += tuition;
          acc.discount += e.discount || 0;
          acc.tuitionPaid += e.tuitionPaid || 0;
          acc.paid += paid;
          acc.misc += e.nonTuitionPaid || 0;
          acc.balance += e.tuitionKnown ? e.balance : 0;
          return acc;
        },
        { tuition: 0, discount: 0, tuitionPaid: 0, paid: 0, misc: 0, balance: 0 },
      );
      const totalRow: Record<string, string | number> = { "#": "" };
      if (isCol("name")) totalRow["Student Name"] = filteredLedger.some(e => !e.tuitionKnown) ? "GRAND TOTAL (tuition charges/balances: verified only)" : "GRAND TOTAL";
      if (isCol("className")) totalRow["Class"] = "";
      if (isCol("studentId")) totalRow["SOWA ID"] = "";
      if (isCol("parentWhatsapp")) totalRow["Parent WhatsApp"] = "";
      if (isCol("tuition")) totalRow["Tuition Fee (NGN)"] = totals.tuition;
      if (isCol("discount")) totalRow["Discount (NGN)"] = totals.discount;
      if (isCol("paid")) totalRow[confirmationFiltered ? "Confirmed in range (NGN)" : "Total Paid (NGN)"] = totals.paid;
      if (isCol("misc")) totalRow["Other payments (NGN)"] = totals.misc;
      if (isCol("balance")) totalRow["Balance (NGN)"] = totals.balance;
      if (isCol("status")) totalRow["Status"] = "";
      if (isCol("lastPayment")) totalRow["Last Payment"] = "";
      rows.push(totalRow);
    }

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, "Finance");
    if (confirmationFiltered) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ "Confirmed from (WAT)": confirmedFrom || "Earliest", "Confirmed to (WAT)": confirmedTo || "Latest", "Amounts": "Only payments confirmed in this range", "Students": firstPaymentActive ? "First payment in selected dates" : "All matching students" }]), "Confirmation filter");
    const fname = `finance-${sanitizeFilenamePart(schoolName || "school")}-${sanitizeFilenamePart(className)}-${sanitizeFilenamePart(selectedTerm || "all-terms")}-${sanitizeFilenamePart(selectedSession || "all-sessions")}.xlsx`;
    XLSX.writeFile(wb, fname);
  };

  const handleExportTuitionReport = async () => {
    if (exportingTuitionReport || confirmationFiltered || !schoolId || !selectedTerm || !selectedSession) return;
    setExportingTuitionReport(true);
    setExportError("");
    try {
      const [{ buildTuitionBalanceReport }, data] = await Promise.all([
        import("@/lib/tuition-balance-report"),
        ledgerQueryOptions(schoolId, selectedTerm, selectedSession).queryFn(),
      ]);
      const entries = filterEntries(data.entries.filter(entry => selectedClassId === "all" || entry.classId === selectedClassId), true);
      const classOrder = new Map(schoolClasses.map(cls => [cls.id, cls.sortOrder ?? Infinity]));
      const scope = { school: schoolName || "School", term: selectedTerm, session: selectedSession };
      const blob = await buildTuitionBalanceReport(entries, scope, classOrder);
      if (!blob) {
        setExportError("No students matching these filters have both a confirmed payment and a positive balance after all confirmed payments are deducted.");
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `tuition-balances-${[scope.school, printClassName, scope.term, scope.session].map(sanitizeFilenamePart).join("-")}.docx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      setExportError("Could not download the tuition balance report. Please try again.");
    } finally {
      setExportingTuitionReport(false);
    }
  };

  const handleExportWithRecords = async () => {
    if (exportingRecords) return;
    setExportingRecords(true); setExportError("");
    try {
      const exportParams = new URLSearchParams(params);
      exportParams.set("includeRecords", "true");
      const token = localStorage.getItem("auth_token");
      const response = await fetch(`/api/payments/ledger?${exportParams}`, { credentials: "include", headers: token ? {Authorization: `Bearer ${token}`} : {} });
      if (!response.ok) throw new Error("Could not download payment records. Please try again.");
      const data: LedgerResponse & {paymentRecords?: LedgerPayment[]} = await response.json();
      if (!Array.isArray(data.paymentRecords)) throw new Error("The server needs the latest update before this download is available.");
      const entries = filterEntries(data.entries);
      if (!entries.length) throw new Error("No students match these filters. Clear a filter and try again.");
      const workbook = buildLedgerWorkbook(entries, data.paymentRecords, {
        School: schoolName || "School", Class: printClassName, Term: selectedTerm || "All terms", Session: selectedSession || "All sessions",
        "Confirmed from (WAT)": confirmedFrom || "Earliest", "Confirmed to (WAT)": confirmedTo || "Latest",
        Students: firstPaymentActive ? "First payment in these dates" : "All matching students",
        "Payment status filter": confirmationFiltered ? "Confirmed in range" : paymentStatusFilter,
        "Student type": studentTypeFilter, Search: nameSearch || "None",
        "Generated at": formatRecordedAt(new Date()),
      }, confirmationFiltered);
      XLSX.writeFile(workbook, `ledger-with-payments-${sanitizeFilenamePart(schoolName || "school")}-${sanitizeFilenamePart(selectedTerm)}-${sanitizeFilenamePart(selectedSession)}.xlsx`);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Download failed. Please try again.");
    } finally { setExportingRecords(false); }
  };

  const prepareReceipts = async () => {
    if (exportingRecords) return;
    setExportingRecords(true); setExportError("");
    try {
      const query = new URLSearchParams(params); query.set('includeRecords','true');
      const token=localStorage.getItem('auth_token');
      const response=await fetch(`/api/payments/ledger?${query}`,{credentials:'include',headers:token?{Authorization:`Bearer ${token}`}:{}});
      if(!response.ok)throw new Error('Could not load confirmed payments. Please try again.');
      const data=await response.json();
      if(!Array.isArray(data.paymentRecords))throw new Error('Update the server before printing receipts.');
      const choices=receiptCandidates(filterEntries(data.entries),data.paymentRecords);
      if(!choices.length)throw new Error('No confirmed payments match these filters.');
      setReceiptChoices(choices);
    }catch(error){setExportError(error instanceof Error?error.message:'Could not load receipts');}
    finally{setExportingRecords(false);}
  };

  const printClassName = selectedClassId === "all"
    ? "All Classes"
    : (classOptions.find((c) => c.id === selectedClassId)?.name || "—");

  const getStatusBadge = (status: string) => {
    if (status === "confirmed") return <Badge className="bg-green-100 text-green-800 text-[10px]">Confirmed</Badge>;
    if (status === "recorded") return <Badge className="bg-yellow-100 text-yellow-800 text-[10px]">Pending</Badge>;
    if (status === "reversed") return <Badge className="bg-red-100 text-red-800 text-[10px]">Reversed</Badge>;
    return <Badge variant="outline" className="text-[10px]">{status}</Badge>;
  };

  return (
    <div className="finance-mobile space-y-4">
      {ledgerError && <RequestError message="Payment ledger could not be refreshed. Any displayed entries are from the last successful load." retry={() => void retryLedger()} busy={fetchingLedger} />}
      {receiptChoices && schoolId && <BulkPaymentReceipts schoolId={schoolId} candidates={receiptChoices} onClose={()=>setReceiptChoices(null)}/>}
      {/* Print-only header */}
      <div className="hidden print:block mb-3">
        <div className="text-center">
          <div className="text-lg font-bold uppercase tracking-wide">{schoolName || "Seat of Wisdom Academy"}</div>
          <div className="text-sm font-semibold mt-0.5">Finance Summary</div>
          <div className="text-xs mt-1">
            Class: <strong>{printClassName}</strong>
            {" · "}Term: <strong>{selectedTerm || "All"}</strong>
            {" · "}Session: <strong>{selectedSession || "All"}</strong>
          </div>
          <div className="text-[10px] mt-0.5">
            Printed: {new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
          </div>
        </div>
      </div>

<PaymentDateFilters from={confirmedFrom} to={confirmedTo} firstOnly={firstPaymentOnly} onFirstChange={setFirstPaymentOnly} scopeReady={!!selectedTerm && !!selectedSession} onApply={(from, to) => { setConfirmedFrom(from); setConfirmedTo(to); setSelectedStudent(null); }} />
      {firstPaymentActive && <p className="text-sm font-medium" role="status">First payment in selected dates · {selectedTerm}, {selectedSession}</p>}
      {exportingTuitionReport && <p className="text-sm" role="status">Preparing tuition balance report…</p>}
      {exportingRecords && <p className="text-sm" role="status">Preparing ledger and payment records…</p>}
      {exportError && <p className="text-sm text-destructive" role="alert">{exportError}</p>}
      {confirmationFiltered && <p className="text-sm text-muted-foreground" role="status">Confirmed collections · {confirmationRangeLabel(confirmedFrom, confirmedTo)} · Nigerian time. Only amounts confirmed in this range are shown; full-term balances and payment status are hidden.</p>}
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <div className="flex-1 min-w-[180px] sm:flex-none sm:w-56 space-y-1">
          <label className="text-sm font-medium" htmlFor="ledger-payment-status">Payment Status</label>
          <Select value={confirmationFiltered ? "all" : paymentStatusFilter}
            onValueChange={value => setPaymentStatusFilter(value as typeof paymentStatusFilter)} disabled={confirmationFiltered}>
            <SelectTrigger id="ledger-payment-status" className="min-h-11" aria-describedby={confirmationFiltered ? "ledger-status-help" : undefined}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Students</SelectItem>
              <SelectItem value="no-payment">No Payment (₦0 paid)</SelectItem>
              <SelectItem value="partial">Partially Paid</SelectItem>
              <SelectItem value="fully-paid">Fully Paid</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button variant="outline" className="min-h-11 sm:hidden" aria-expanded={showAdvancedFilters} aria-controls="ledger-advanced-filters" onClick={() => setShowAdvancedFilters(value => !value)}>Filters</Button>
        <Button variant="outline" className="min-h-11 w-full sm:w-auto"
          onClick={handleExportTuitionReport}
          disabled={exportingTuitionReport || confirmationFiltered || !schoolId || !selectedTerm || !selectedSession}
          data-testid="download-student-balances">
          <FileText className="h-4 w-4 mr-2 shrink-0" />{exportingTuitionReport ? "Preparing download…" : "Download student balances (Word)"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="outline" className="min-h-11 ml-auto">Actions <span aria-hidden="true" className="ml-2">▾</span></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[min(20rem,calc(100vw-2rem))]">
            <DropdownMenuItem className="min-h-11" onSelect={handlePrint} disabled={!filteredLedger.length}><Printer className="h-4 w-4 mr-2" />Print</DropdownMenuItem>
            <DropdownMenuItem className="min-h-11" onSelect={handleExportExcel} disabled={!filteredLedger.length}><FileSpreadsheet className="h-4 w-4 mr-2" />Export Excel</DropdownMenuItem>
            <DropdownMenuItem className="min-h-11" onSelect={handleExportTuitionReport}
              disabled={exportingTuitionReport || confirmationFiltered || !schoolId || !selectedTerm || !selectedSession}>
              <FileText className="h-4 w-4 mr-2" />Download Student Balance Report (Word)
            </DropdownMenuItem>
            <DropdownMenuItem className="min-h-11" onSelect={prepareReceipts} disabled={exportingRecords || isLoading || !filteredLedger.length}><Printer className="h-4 w-4 mr-2"/>Print / download student receipts</DropdownMenuItem>
            <DropdownMenuItem className="min-h-11" onSelect={handleExportWithRecords} disabled={exportingRecords || isLoading || !filteredLedger.length}><FileSpreadsheet className="h-4 w-4 mr-2" />{exportingRecords ? "Preparing download…" : "Ledger with payment records"}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="min-h-11"><Columns3 className="h-4 w-4 mr-2" />Columns (table / export)</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-[60dvh] overflow-y-auto">
                {COLUMN_DEFS.map(c => <DropdownMenuCheckboxItem key={c.key} className="min-h-11"
                  checked={visibleColumns.has(c.key)} disabled={"required" in c && c.required}
                  onSelect={event => event.preventDefault()} onCheckedChange={() => toggleColumn(c.key)}>{c.label}</DropdownMenuCheckboxItem>)}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
        {confirmationFiltered && <p id="ledger-status-help" className="w-full text-xs text-muted-foreground">Clear confirmation dates to filter by tuition payment status or download student balances.</p>}
      </div>
      <p className="text-sm text-muted-foreground sm:hidden print:hidden">{selectedTerm} · {selectedSession} · {printClassName}</p>
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3 items-start sm:items-end print:hidden">
        <div id="ledger-advanced-filters" className={`${showAdvancedFilters ? "flex" : "hidden"} sm:flex w-full sm:w-auto flex-col sm:flex-row sm:flex-wrap gap-3`}>
        <div className="space-y-1 w-full sm:w-auto">
          <label className="text-xs text-muted-foreground font-medium">Term</label>
          <Select value={selectedTerm} onValueChange={setSelectedTerm}>
            <SelectTrigger aria-label="Ledger term" className="h-8 text-sm w-full sm:w-[140px]">
              <SelectValue placeholder="All terms" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="First Term">First Term</SelectItem>
              <SelectItem value="Second Term">Second Term</SelectItem>
              <SelectItem value="Third Term">Third Term</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1 w-full sm:w-auto">
          <label className="text-xs text-muted-foreground font-medium">Session</label>
          <Select value={selectedSession} onValueChange={setSelectedSession}>
            <SelectTrigger aria-label="Ledger session" className="h-8 text-sm w-full sm:w-[140px]">
              <SelectValue placeholder="Select session" />
            </SelectTrigger>
            <SelectContent>
              {sessionOptions.map((s) => (
                <SelectItem key={s} value={s}>{s}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1 w-full sm:w-auto">
          <label className="text-xs text-muted-foreground font-medium">Class</label>
          <Select value={selectedClassId} onValueChange={setSelectedClassId}>
            <SelectTrigger className="h-8 text-sm w-full sm:w-[160px]">
              <SelectValue placeholder="All Classes" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Classes</SelectItem>
              {classOptions.map((cls) => (
                <SelectItem key={cls.id} value={cls.id}>{cls.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1 w-full sm:w-auto">
          <label className="text-xs text-muted-foreground font-medium">Student Type</label>
          <Select value={studentTypeFilter} onValueChange={setStudentTypeFilter}>
            <SelectTrigger className="h-8 text-sm w-full sm:w-[130px]">
              <SelectValue placeholder="All Types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="new">New</SelectItem>
              <SelectItem value="returning">Returning</SelectItem>
            </SelectContent>
          </Select>
        </div>
        </div>
        <div className="relative w-full sm:w-auto sm:flex-1 sm:max-w-xs space-y-1">
          <label className="text-xs text-muted-foreground font-medium">Search</label>
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Name or SOWA ID..."
              value={nameSearch}
              onChange={(e) => setNameSearch(e.target.value)}
              className="pl-8 h-8 text-sm"
            />
          </div>
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground ml-auto">
          <Users className="h-4 w-4" />
          <span>{filteredLedger.length} student{filteredLedger.length !== 1 ? "s" : ""}</span>
        </div>
      </div>

      <FinanceDataDetails label="Ledger details">
        {!confirmationFiltered && ledger.some(e => !e.tuitionKnown) && <p>
          Some tuition charges are not verified for this period. Their balances and paid status are not calculated; tuition totals include verified charges only. Past discounts and current fee settings are not used to guess old charges.
        </p>}
        <p>Tuition ledger balances use tuition payments only. The Word student balance download instead deducts all confirmed payments from assigned tuition, and applies the payment-status filter on that basis. For past periods, students without recorded class history appear under All classes as “Historical class not verified”.</p>
        <p>Open a student’s payment details to see the tuition source and verification notes.</p>
      </FinanceDataDetails>
      {ledgerError ? (<p role="alert" className="text-destructive">Could not load confirmed collections. Please refresh to try again.</p>) : isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : filteredLedger.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <Users className="h-10 w-10 mx-auto mb-3 opacity-40" />
          <p className="text-sm">{ledger.length === 0 ? "No students found for the selected filters." : "No students match your search."}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {(() => {
            const bannerKey = `${selectedTerm}|${selectedSession}`;
            // Fallback-aware: show the "not configured" banner only when
            // every visible student has 0 tuition AND there is no global or
            // scoped tuition fallback that could supply a value. This still
            // surfaces the banner if scoped rows exist but don't match any
            // student's class.
            const allZeroTuition = ledger.length > 0 && ledger.every((e) => !e.tuitionAssigned);
            const noFallback = !ledgerMeta.hasTuitionFeeType || (!ledgerMeta.hasGlobalTuition && !ledgerMeta.hasScopedTuition);
            const showBanner =
              allZeroTuition &&
              noFallback &&
              tuitionBannerDismissed !== bannerKey;
            if (!showBanner) return null;
            return (
              <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm text-amber-900 dark:text-amber-100 flex flex-col sm:flex-row sm:items-center gap-2 print:hidden">
                <div className="flex-1">
                  <div className="font-medium">Tuition not configured for this term/session</div>
                  <div className="text-xs mt-0.5">
                    No per-class tuition amounts are set for{" "}
                    <strong>{selectedTerm || "all terms"}</strong> ·{" "}
                    <strong>{selectedSession || "all sessions"}</strong>.
                  </div>
                </div>
                {onOpenTuitionSetup && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-amber-400 text-amber-900 hover:bg-amber-100 dark:text-amber-100 dark:hover:bg-amber-900/40"
                    onClick={onOpenTuitionSetup}
                    data-testid="button-setup-tuition"
                  >
                    Set up tuition
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 px-2 text-amber-900 hover:bg-amber-100 dark:text-amber-100 dark:hover:bg-amber-900/40"
                  onClick={() => setTuitionBannerDismissed(bannerKey)}
                  data-testid="button-dismiss-tuition-banner"
                  aria-label="Dismiss"
                >
                  ✕
                </Button>
              </div>
            );
          })()}
          {ledgerMeta.hasTuitionFeeType && ledgerMeta.hasGlobalTuition && !ledgerMeta.hasScopedTuition && !ledgerMeta.historical && selectedTerm && selectedSession && (
            <div className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground print:hidden" data-testid="text-tuition-using-global">
              Using <strong>global tuition defaults</strong> for{" "}
              <strong>{selectedTerm}</strong> · <strong>{selectedSession}</strong>{" "}
              (no term-specific override saved).
            </div>
          )}
          <div className="space-y-3 sm:hidden print:hidden" data-testid="mobile-ledger-cards">
            {filteredLedger.map(entry => <article key={entry.studentDbId} className="rounded-lg border p-3 space-y-3">
              <div className="font-semibold break-words">{formatStudentName(entry)}{entry.studentType === "new" && <Badge variant="secondary" className="ml-2">New</Badge>}</div>
              <p className="text-sm text-muted-foreground">{entry.className} · {entry.studentId}</p>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt>{confirmationFiltered ? "Confirmed in range" : "Paid"}</dt><dd className="font-semibold text-green-600 break-words">₦{(entry.totalPaid || 0).toLocaleString()}</dd></div>
                {!confirmationFiltered && <div><dt>Outstanding tuition</dt><dd className="font-semibold">{entry.tuitionKnown ? `₦${entry.balance.toLocaleString()}` : "Not verified"}</dd></div>}
              </dl>
              <p className="text-xs text-muted-foreground">Last confirmed: {formatRecordedAt(entry.lastConfirmedAt)}</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {!confirmationFiltered && <span className="text-sm">{getEntryStatus(entry)}</span>}
                <Button variant="outline" className="min-h-11" onClick={() => setSelectedStudent(entry)} aria-label={`Payment details for ${formatStudentName(entry)}`}>Details</Button>
              </div>
            </article>)}
            {userRole === "admin" && filteredLedger.length > 0 && <div className="rounded-lg bg-muted p-3 text-sm space-y-1">
              <p className="font-semibold">Totals for these students</p>
              <p>{confirmationFiltered ? "Confirmed in range" : "Paid"}: ₦{filteredLedger.reduce((sum, e) => sum + (e.totalPaid || 0), 0).toLocaleString()}</p>
              {!confirmationFiltered && <p>Outstanding tuition (verified charges): ₦{filteredLedger.reduce((sum, e) => sum + (e.tuitionKnown ? e.balance : 0), 0).toLocaleString()}</p>}
            </div>}
          </div>
          <div className="hidden sm:block print:block rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead className="w-[50px] text-center">#</TableHead>
                {isCol("name") && <TableHead>Student Name</TableHead>}
                {isCol("className") && <TableHead>Class</TableHead>}
                {isCol("studentId") && <TableHead>SOWA ID</TableHead>}
                {isCol("studentType") && <TableHead>Type</TableHead>}
                {isCol("parentWhatsapp") && <TableHead>Parent WhatsApp</TableHead>}
                {isCol("tuition") && <TableHead className="text-right">Tuition Fee (₦)</TableHead>}
                {isCol("discount") && <TableHead className="text-right">Discount (₦)</TableHead>}
                {isCol("paid") && <TableHead className="text-right">{confirmationFiltered ? "Confirmed in range (₦)" : "Total Paid (₦)"}</TableHead>}
                {isCol("misc") && <TableHead className="text-right">Other payments (₦)</TableHead>}
                {isCol("balance") && <TableHead className="text-right">Balance (₦)</TableHead>}
                {isCol("status") && <TableHead>Tuition status</TableHead>}
                {isCol("lastPayment") && <TableHead>Payment / Confirmation</TableHead>}
                <TableHead className="w-[50px] print:hidden"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredLedger.map((entry, idx) => {
                const tuition = entry.tuitionAssigned || 0;
                const paid = entry.totalPaid || 0;
                const misc = entry.nonTuitionPaid || 0;
                const balance = entry.balance || 0;
                const prevClass = idx > 0 ? filteredLedger[idx - 1].className : null;
                // When printing "All Classes", insert a class section header
                // before the first row of each class. Hidden on screen.
                const showClassHeader =
                  selectedClassId === "all" && entry.className && entry.className !== prevClass;
                return (
                <Fragment key={entry.studentDbId}>
                {showClassHeader && (
                  <TableRow className="hidden print:table-row" data-print-class-header>
                    <TableCell colSpan={20} className="font-bold bg-gray-200 text-black uppercase tracking-wide text-xs">
                      Class: {entry.className}
                    </TableCell>
                  </TableRow>
                )}
                <TableRow className={paid === 0 ? "text-muted-foreground" : ""}>
                  <TableCell className="text-center text-xs">{idx + 1}</TableCell>
                  {isCol("name") && (
                    <TableCell className="font-medium whitespace-normal break-words">
                      {formatStudentName(entry)}
                    </TableCell>
                  )}
                  {isCol("className") && <TableCell className="text-sm">{entry.className}</TableCell>}
                  {isCol("studentId") && <TableCell className="text-sm font-mono">{entry.studentId}</TableCell>}
                  {isCol("studentType") && (
                    <TableCell>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          (entry.studentType ?? "returning") === "new"
                            ? "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300"
                            : "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300"
                        }`}
                      >
                        {entry.studentType === "new" ? "New" : entry.studentType === "returning" ? "Returning" : "Not verified"}
                      </span>
                    </TableCell>
                  )}
                  {isCol("parentWhatsapp") && (
                    <TableCell className="text-sm font-mono">{entry.parentWhatsapp || "—"}</TableCell>
                  )}
                  {isCol("tuition") && (
                    <TableCell className="text-right font-semibold">
                      {entry.tuitionKnown ? `₦${tuition.toLocaleString()}` : "Not verified"}
                    </TableCell>
                  )}
                  {isCol("discount") && (
                    <TableCell className="text-right font-semibold text-emerald-600">
                      {entry.discountKnown ? `₦${(entry.discount || 0).toLocaleString()}` : "Not verified"}
                    </TableCell>
                  )}
                  {isCol("paid") && (
                    <TableCell className={`text-right font-semibold ${paid > 0 ? "text-green-600" : ""}`}>
                      {paid > 0 ? `₦${paid.toLocaleString()}` : "₦0"}
                    </TableCell>
                  )}
                  {isCol("misc") && (
                    <TableCell className="text-right font-semibold text-blue-600">
                      {tuition > 0 || paid > 0 ? `₦${misc.toLocaleString()}` : "—"}
                    </TableCell>
                  )}
                  {isCol("balance") && (
                    <TableCell className={`text-right font-semibold ${balance > 0 ? "text-red-500" : "text-green-600"}`}>
                      {entry.tuitionKnown ? `₦${balance.toLocaleString()}` : "Not verified"}
                    </TableCell>
                  )}
                  {isCol("status") && (
                    <TableCell className="text-sm">{getEntryStatus(entry)}</TableCell>
                  )}
                  {isCol("lastPayment") && (
                    <TableCell className="text-sm">{formatLedgerDate(entry.lastPaymentDate)}<div className="text-xs text-muted-foreground">Confirmed: {formatRecordedAt(entry.lastConfirmedAt)}</div></TableCell>
                  )}
                  <TableCell className="print:hidden">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0"
                      onClick={() => setSelectedStudent(entry)}
                      title="View payment details"
                      aria-label={`Payment details for ${formatStudentName(entry)}`}
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
                </Fragment>
                );
              })}
              {userRole === 'admin' && filteredLedger.length > 0 && (() => {
                const totals = filteredLedger.reduce(
                  (acc, e) => {
                    const tuition = e.tuitionAssigned || 0;
                    const paid = e.totalPaid || 0;
                    acc.tuition += tuition;
                    acc.discount += e.discount || 0;
                    acc.tuitionPaid += e.tuitionPaid || 0;
                    acc.paid += paid;
                    acc.misc += e.nonTuitionPaid || 0;
                    acc.balance += e.tuitionKnown ? e.balance : 0;
                    return acc;
                  },
                  { tuition: 0, discount: 0, tuitionPaid: 0, paid: 0, misc: 0, balance: 0 }
                );
                return (
                  <TableRow
                    className="bg-muted/80 font-bold border-t-2"
                    data-testid="row-ledger-grand-total"
                  >
                    <TableCell></TableCell>
                    {isCol("name") && <TableCell>Grand Total{filteredLedger.some(e => !e.tuitionKnown) && <span className="block text-xs font-normal">Tuition charges/balances: verified only</span>}</TableCell>}
                    {isCol("className") && <TableCell></TableCell>}
                    {isCol("studentId") && <TableCell></TableCell>}
                    {isCol("studentType") && <TableCell></TableCell>}
                    {isCol("parentWhatsapp") && <TableCell></TableCell>}
                    {isCol("tuition") && (
                      <TableCell className="text-right" data-testid="cell-grand-total-tuition">
                        <span className="text-green-700">₦{totals.tuitionPaid.toLocaleString()}</span>
                        <span className="text-muted-foreground font-normal"> / </span>
                        <span>₦{totals.tuition.toLocaleString()}</span>
                      </TableCell>
                    )}
                    {isCol("discount") && (
                      <TableCell className="text-right text-emerald-600">₦{totals.discount.toLocaleString()}</TableCell>
                    )}
                    {isCol("paid") && (
                      <TableCell className="text-right text-green-600">₦{totals.paid.toLocaleString()}</TableCell>
                    )}
                    {isCol("misc") && (
                      <TableCell className="text-right text-blue-600">₦{totals.misc.toLocaleString()}</TableCell>
                    )}
                    {isCol("balance") && (
                      <TableCell className={`text-right ${totals.balance > 0 ? "text-red-500" : "text-green-600"}`}>
                        ₦{totals.balance.toLocaleString()}
                      </TableCell>
                    )}
                    {isCol("status") && <TableCell></TableCell>}
                    {isCol("lastPayment") && <TableCell></TableCell>}
                    <TableCell className="print:hidden"></TableCell>
                  </TableRow>
                );
              })()}
            </TableBody>
          </Table>
          </div>
        </div>
      )}

      <Dialog open={!!selectedStudent} onOpenChange={(open) => { if (!open) setSelectedStudent(null); }}>
        <DialogContent className="finance-dialog max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {selectedStudent ? formatStudentName(selectedStudent) : ""} — Payment Details
            </DialogTitle>
          </DialogHeader>
          {selectedStudent && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-4 text-sm text-muted-foreground pb-2 border-b">
                <span>Class: <strong className="text-foreground">{selectedStudent.className}</strong></span>
                <span>SOWA ID: <strong className="text-foreground font-mono">{selectedStudent.studentId}</strong></span>
                <span>Term: <strong className="text-foreground">{selectedTerm || "All"}</strong></span>
                <span>Session: <strong className="text-foreground">{selectedSession || "All"}</strong></span>
              </div>
              {!selectedStudent.tuitionKnown && <p className="text-sm text-muted-foreground">Tuition charge and outstanding balance are not verified for this period.</p>}
              {!confirmationFiltered && <div className="space-y-1 text-sm text-muted-foreground">
                <p>Tuition source: {selectedStudent.tuitionSource}</p>
                {selectedStudent.tuitionReason && <p>{selectedStudent.tuitionReason}</p>}
                {selectedStudent.historicalDiscountNote && <p>{selectedStudent.historicalDiscountNote}</p>}
              </div>}
              {(() => {
                const totalPaid = selectedStudent.totalPaid || 0;
                if (confirmationFiltered) return <p className="text-sm font-semibold">Confirmed in selected range: ₦{totalPaid.toLocaleString()}</p>;
                const tuitionAssigned = selectedStudent.tuitionAssigned || 0;
                const tuitionPaid = selectedStudent.tuitionPaid || 0;
                const nonTuitionPaid = selectedStudent.nonTuitionPaid || 0;
                const tuitionOutstanding = Math.max(0, tuitionAssigned - tuitionPaid);
                if (!tuitionAssigned && totalPaid === 0) return null;
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pb-2 border-b" data-testid="fee-breakdown">
                    <div className="rounded-md border bg-muted/30 p-3">
                      <div className="text-xs text-muted-foreground">Tuition paid</div>
                      <div className="text-base font-semibold text-blue-700" data-testid="text-tuition-paid">
                        ₦{tuitionPaid.toLocaleString()}
                      </div>
                      {tuitionAssigned > 0 && (
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          of ₦{tuitionAssigned.toLocaleString()} assigned
                          {tuitionOutstanding > 0 && (
                            <span className="text-red-500"> · ₦{tuitionOutstanding.toLocaleString()} outstanding</span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="rounded-md border bg-muted/30 p-3">
                      <div className="text-xs text-muted-foreground">Non-tuition paid</div>
                      <div className="text-base font-semibold text-amber-700" data-testid="text-nontuition-paid">
                        ₦{nonTuitionPaid.toLocaleString()}
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        Other fees &amp; miscellaneous
                      </div>
                    </div>
                    <div className="rounded-md border bg-muted/30 p-3">
                      <div className="text-xs text-muted-foreground">Total paid</div>
                      <div className="text-base font-semibold text-green-700" data-testid="text-total-paid">
                        ₦{totalPaid.toLocaleString()}
                      </div>
                      {tuitionAssigned > 0 && totalPaid > 0 && (
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {Math.round((tuitionPaid / totalPaid) * 100)}% tuition · {Math.round((nonTuitionPaid / totalPaid) * 100)}% other
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
              {recordsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : studentRecords.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">
                  No confirmed payments recorded for this term/session.
                </p>
              ) : (
                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50">
                        <TableHead>Date</TableHead>
                        <TableHead className="text-right">Amount (₦)</TableHead>
                        <TableHead>Purpose</TableHead>
                        <TableHead>Method</TableHead>
                        <TableHead>Reference</TableHead>
                        <TableHead>Tuition status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {studentRecords.map((rec) => (
                        <TableRow key={rec.id}>
                          <TableCell className="text-sm">
                            {formatLedgerDate(rec.paymentDate)}
                            <div className="text-xs text-muted-foreground whitespace-nowrap">Recorded: {formatRecordedAt(rec.createdAt)}</div>
                            <div className="text-xs text-muted-foreground">Confirmed: {formatRecordedAt(rec.confirmedAt)}</div>
                          </TableCell>
                          <TableCell className="text-right font-semibold text-green-600">
                            <div className="flex items-center justify-end gap-1.5">
                              <span>₦{parseFloat(rec.amount).toLocaleString()}</span>
                              {rec.isSplit && (
                                <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 font-normal text-blue-700 border-blue-300 bg-blue-50">
                                  split
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">{rec.purpose || "—"}</TableCell>
                          <TableCell className="text-sm capitalize">{rec.paymentMethod || "—"}</TableCell>
                          <TableCell className="text-sm font-mono">{rec.reference || "—"}</TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-1">
                              {getStatusBadge(rec.status)}
                              {rec.possibleDuplicate && (
                                <>
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] bg-amber-50 text-amber-800 border-amber-400"
                                    title="Same student, same day, same amount as another non-reversed payment."
                                    data-testid={`badge-ledger-possible-duplicate-${rec.id}`}
                                  >
                                    ⚠ Possible duplicate
                                  </Badge>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="text-[10px] h-6 px-2 mt-1 self-start"
                                    title="Compare both entries side-by-side"
                                    onClick={() => setReviewPair({ kind: 'payment', id: rec.paymentRecordId ?? rec.id })}
                                    data-testid={`button-ledger-review-duplicate-${rec.id}`}
                                  >
                                    Review
                                  </Button>
                                </>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <DuplicateReviewSheet
        kind={reviewPair?.kind ?? 'payment'}
        id={reviewPair?.id ?? null}
        open={!!reviewPair}
        onOpenChange={(o) => { if (!o) setReviewPair(null); }}
      />
    </div>
  );
}
