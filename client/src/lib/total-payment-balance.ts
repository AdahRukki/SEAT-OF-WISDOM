// This is a collection-report measure, not a change to ledger accounting.
type PaymentFacts = { tuitionKnown: boolean; tuitionAssigned: number; totalPaid: number };

export function totalPaymentBalance(entry: PaymentFacts): number | null {
  if (!entry.tuitionKnown || !Number.isFinite(entry.tuitionAssigned) || !Number.isFinite(entry.totalPaid)
      || entry.tuitionAssigned < 0 || entry.totalPaid < 0) return null;
  return Math.max(0, Math.round(entry.tuitionAssigned * 100) - Math.round(entry.totalPaid * 100)) / 100;
}

export function matchesTotalPaymentStatus(entry: PaymentFacts, status: string): boolean {
  const balance = totalPaymentBalance(entry);
  if (status === "no-payment") return entry.totalPaid === 0;
  if (status === "partial") return balance !== null && balance > 0 && entry.totalPaid > 0;
  if (status === "fully-paid") return balance === 0 && entry.tuitionAssigned > 0;
  return true;
}
