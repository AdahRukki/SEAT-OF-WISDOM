import { apiRequest } from "./queryClient";
import type { LedgerResponse } from "@/components/payment-ledger";
import { summarizeTuition, summarizeTuitionByClass } from '@shared/tuition-summary';

export function normalizeLedgerResponse(response: unknown): LedgerResponse {
  const value = response as Partial<LedgerResponse> | null;
  const entries = Array.isArray(response) ? response : value?.entries;
  if (!Array.isArray(entries)) throw new Error('The payment ledger returned an incompatible response. Please retry.');
  const calculated = summarizeTuition(entries);
  return {
    entries,
    summary: { ...calculated, ...value?.summary,
      typeBreakdown: { ...calculated.typeBreakdown, ...value?.summary?.typeBreakdown },
    },
    classBreakdown: value?.classBreakdown ?? summarizeTuitionByClass(entries),
    meta: value?.meta ?? {hasTuitionFeeType:false,hasGlobalTuition:false,hasScopedTuition:false},
  };
}

// A single cache entry supplies school-wide cards and the unfiltered ledger.
export function ledgerQueryOptions(schoolId?: string, term?: string, session?: string,
  confirmedFrom = "", confirmedTo = "", firstPaymentOnly = false, enabled = true) {
  const params = new URLSearchParams();
  if (schoolId) params.set("schoolId", schoolId);
  if (term) params.set("term", term);
  if (session) params.set("session", session);
  if (confirmedFrom) params.set("confirmedFrom", confirmedFrom);
  if (confirmedTo) params.set("confirmedTo", confirmedTo);
  if (firstPaymentOnly) params.set("firstPaymentOnly", "true");
  return {
    queryKey: ["/api/payments/ledger", schoolId, term, session, confirmedFrom, confirmedTo, firstPaymentOnly],
    queryFn: async (): Promise<LedgerResponse> => normalizeLedgerResponse(await apiRequest(`/api/payments/ledger?${params}`)),
    enabled: enabled && !!schoolId && !!term && !!session,
    staleTime: 0,
    refetchOnWindowFocus: true,
  };
}
