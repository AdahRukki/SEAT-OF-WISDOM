export function getBehavioralInterpretationText(rating: {
  attendancePunctuality?: number | null;
  neatnessOrganization?: number | null;
  respectPoliteness?: number | null;
  participationTeamwork?: number | null;
  responsibility?: number | null;
} | null | undefined): string {
  const vals = [
    rating?.attendancePunctuality ?? 3,
    rating?.neatnessOrganization ?? 3,
    rating?.respectPoliteness ?? 3,
    rating?.participationTeamwork ?? 3,
    rating?.responsibility ?? 3,
  ].filter((v): v is number => v != null && v >= 1 && v <= 5);
  if (vals.length === 0) return '';
  const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
  if (avg >= 4.5) return 'Excellent Behavior';
  if (avg >= 3.5) return 'Very Good Behavior';
  if (avg >= 2.5) return 'Good Behavior';
  if (avg >= 1.5) return 'Fair Behavior - Needs Improvement';
  return 'Poor Behavior - Urgent Attention Required';
}

