export const SCORE_FIELDS = ['firstCA', 'secondCA', 'exam'] as const;
export type ScoreField = typeof SCORE_FIELDS[number];
export type ScoreValues = Partial<Record<ScoreField, number | null>> & { confirmedZeroMask?: number | null };
const bits: Record<ScoreField, number> = { firstCA: 1, secondCA: 2, exam: 4 };

export function isRecordedScore(row: ScoreValues | undefined, field: ScoreField): boolean {
  const value = row?.[field];
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 &&
    value <= (field === 'exam' ? 60 : 20) &&
    (value > 0 || ((row?.confirmedZeroMask ?? 0) & bits[field]) !== 0);
}

export function recordedScoreText(row: ScoreValues | undefined, field: ScoreField): string {
  return isRecordedScore(row, field) ? String(row![field]) : '';
}

export function mergeConfirmedZeroMask(previous: ScoreValues | undefined, incoming: ScoreValues, explicit: boolean): number {
  let mask = previous?.confirmedZeroMask ?? 0;
  for (const field of SCORE_FIELDS) {
    const value = incoming[field];
    if (value == null) continue;
    if (value === 0 && (explicit || (previous?.[field] === 0 && (mask & bits[field])))) mask |= bits[field];
    else mask &= ~bits[field];
  }
  return mask;
}

export function completionPercent(saved: number, expected: number): number {
  return expected <= 0 ? 0 : saved >= expected ? 100 : Math.min(99, Math.round(saved / expected * 100));
}
