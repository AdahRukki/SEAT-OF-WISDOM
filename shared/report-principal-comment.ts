export type PrincipalCommentBand = { band: string; minimum: number; comments: string[] };
export const EARLY_YEARS_PRINCIPAL_COMMENTS: PrincipalCommentBand[] = [
  { band: "Excellent", minimum: 0, comments: ["Excellent progress. Keep it up.", "Outstanding development. Well done.", "Wonderful progress this term.", "Excellent growth and participation.", "A remarkable term of learning."] },
  { band: "Very Good", minimum: 0, comments: ["Very impressive development.", "Very good progress this term.", "Pleasing growth and confidence.", "Very good development. Keep it up.", "A very productive term."] },
  { band: "Good", minimum: 0, comments: ["Good progress. Keep improving.", "Good development this term.", "Encouraging progress. Well done.", "Good growth and participation.", "Making good progress in learning."] },
  { band: "Fair", minimum: 0, comments: ["Steady progress, but more practice is needed.", "Gradual progress. Continue practising.", "Progress is evident. More encouragement will help.", "Developing steadily with guidance.", "More practice will build confidence."] },
  { band: "Needs Support", minimum: 0, comments: ["More guidance and encouragement are needed.", "Further support will help build confidence.", "Regular guided practice is recommended.", "Needs patient encouragement and support.", "Continue supporting learning at a comfortable pace."] },
];
export const SHORT_PRINCIPAL_COMMENTS: Record<"primary" | "secondary", PrincipalCommentBand[]> = {
  primary: [
    {band:"Outstanding",minimum:90,comments:["Outstanding performance. Keep it up.","Exceptional result. Well done.","Outstanding achievement. Maintain this standard.","An impressive result. Keep striving for excellence.","Excellent work and achievement. Congratulations."]},
    {band:"Excellent",minimum:80,comments:["Excellent result. Maintain this standard.","Excellent performance. Keep it up.","An impressive academic result.","Excellent achievement. Well done.","A commendable result. Continue working hard."]},
    {band:"Very Good",minimum:70,comments:["Very good performance. Aim higher.","Very good result. Keep improving.","A pleasing result. Keep working hard.","Very good achievement. Strive for excellence.","Very good progress. Maintain your effort."]},
    {band:"Good",minimum:60,comments:["Good result. Keep working hard.","Good performance. Aim higher.","A good effort. Keep improving.","Good progress. More effort will help.","Good achievement. Stay focused."]},
    {band:"Satisfactory",minimum:50,comments:["Satisfactory performance. More effort is needed.","A satisfactory result. Aim higher next term.","Fair progress. Keep practising.","Satisfactory work. Greater consistency is needed.","More effort will lead to better results."]},
    {band:"Fair",minimum:40,comments:["Fair performance. Work harder next term.","More practice is needed for better results.","Greater effort is required next term.","A fair result. Stay focused and improve.","Regular study will help improve performance."]},
    {band:"Needs Support",minimum:0,comments:["Significant improvement is needed.","More guidance and consistent practice are needed.","Greater effort and support are required.","Work steadily towards better results.","Regular practice and close guidance are recommended."]},
  ],
  secondary: [
    {band:"Outstanding",minimum:90,comments:["Outstanding academic performance. Well done.","Exceptional academic achievement. Keep it up.","An outstanding result. Maintain this standard.","Remarkable performance. Continue striving for excellence.","Excellent achievement. Congratulations."]},
    {band:"Excellent",minimum:80,comments:["Excellent performance. Maintain this standard.","Excellent result. Keep up the good work.","A commendable academic achievement.","Excellent work. Remain focused.","An impressive result. Maintain your commitment."]},
    {band:"Very Good",minimum:70,comments:["Very good result. Strive for excellence.","Very good performance. Aim higher.","A pleasing academic result. Keep improving.","Very good achievement. Stay consistent.","Very good progress. Maintain your effort."]},
    {band:"Good",minimum:60,comments:["Good performance. Greater effort will yield better results.","Good result. Aim higher next term.","A good effort. Strengthen your study habits.","Good progress. Work towards excellence.","Good performance. Stay focused on improvement."]},
    {band:"Satisfactory",minimum:50,comments:["Satisfactory result. More dedication is required.","Satisfactory performance. Study more consistently.","A satisfactory result. Greater effort is needed.","More focused revision will improve results.","Keep working towards stronger academic results."]},
    {band:"Fair",minimum:40,comments:["Below expectations. More serious study is needed.","A fair result. Greater commitment is required.","Improve your study habits next term.","More consistent revision is needed.","Greater effort is essential for better results."]},
    {band:"Needs Support",minimum:0,comments:["Poor performance. Urgent improvement is required.","Significant academic improvement is needed.","A structured study plan and support are required.","More dedication and guidance are needed.","Prioritise weak subjects and seek assistance."]},
  ],
};
// The five existing early-years comment groups are mapped to recorded averages.
export function earlyYearsPrincipalBand(average: number): PrincipalCommentBand | undefined {
  if (!Number.isFinite(average) || average < 0 || average > 100) return undefined;
  const thresholds = [80, 70, 60, 40, 0];
  const index = thresholds.findIndex(minimum => average >= minimum);
  return EARLY_YEARS_PRINCIPAL_COMMENTS[index];
}
export function principalBand(average: number, section: "primary" | "secondary" = "secondary"): PrincipalCommentBand | undefined {
  if (!Number.isFinite(average) || average < 0 || average > 100) return undefined;
  return SHORT_PRINCIPAL_COMMENTS[section].find(band => average >= band.minimum);
}
export function principalVariation(key: string, count: number): number {
  if (count <= 1 || !key) return 0;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return (hash >>> 0) % count;
}
export function getPrincipalComment(avg: number): string {
  return principalBand(avg)?.comments[0] || "";
}
