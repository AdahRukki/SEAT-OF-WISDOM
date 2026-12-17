export { getBehavioralInterpretationText } from "@shared/report-behavior";
import { normalizeReportRating } from "@shared/report-behavior";
export { getPrincipalComment } from "@shared/report-principal-comment";
import { calculateGrade, getRatingText } from "@shared/schema";
import { reportTemplateId, type ReportTemplateId } from "@shared/report-templates";
import { REPORT_MARGIN_MM, REPORT_WIDTH_PX } from "@shared/report-paper";
export type { ReportTemplateId } from "@shared/report-templates";
export const DEFAULT_REPORT_LOGO = "/academy-logo.png";
import { DEFAULT_REPORT_CONTACT, type ReportContact } from "@shared/report-contact";

function reportContactHtml(contact: ReportContact = DEFAULT_REPORT_CONTACT): string {
  const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] || char));
  const phones = [contact.phone1, contact.phone2].filter(Boolean).join(", ");
  return '<div class="report-contact-block">' +
    [contact.address, phones, contact.website, contact.email].filter(Boolean).map(value => '<div class="report-contact">' + escape(value) + '</div>').join("") +
    '</div>';
}

// Shared legend matches the existing rating labels, including historical rating 1.
function behavioralRatingKeyHtml(): string {
  return '<div class="behavior-rating-key"><strong>BEHAVIOURAL RATING KEY</strong><div class="behavior-key-values">' +
    [5, 4, 3, 2, 1].map(value => '<span><b>' + value + '</b> – ' + getRatingText(value) + '</span>').join("") +
    '</div></div>';
}

export function hasStudentDetail(value: string | null | undefined): boolean {
  const text = String(value ?? "").trim();
  return !!text && !/^(?:n\/?a|none|null|undefined|unknown|not (?:available|specified|set|recorded)|[-—–]+)$/i.test(text);
}

export function hasStudentAge(value: string | null | undefined): boolean {
  if (!hasStudentDetail(value)) return false;
  return /^\d+(?:\.\d+)?(?:\s*(?:yrs?\.?|years?(?: old)?))?$/i.test(String(value).trim());
}

// Only raster image data URLs are accepted; other URLs must be HTTP(S).
function safeReportImageUrl(value: string | null | undefined): string {
  if (!value) return "";
  if (/^data:image\/(?:png|jpeg|webp|gif|bmp);base64,[A-Za-z0-9+/=]+$/i.test(value)) return value;
  try {
    const origin = typeof window === "undefined" ? "https://seatofwisdomacademy.com" : window.location.origin;
    const url = new URL(value, origin);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch { return ""; }
}


export interface ReportSubjectRow {
  name: string;
  firstCA: number;
  secondCA: number;
  exam: number;
  total: number;
  grade: string;
  remark: string;
  classAverage?: number | null;
  position?: number | null;
}

export interface ReportCardParams {
  templateId?: ReportTemplateId;
  studentName: string;
  studentId: string;
  className: string;
  gender: string;
  ageDisplay: string;
  term: string;
  session: string;
  nextTermDate?: string | null;
  logoUrl?: string | null;
  schoolAddress?: string | null;
  reportContact?: ReportContact;
  studentPhotoUrl?: string | null;
  classPosition?: number | null;
  classSize?: number | null;
  subjects: ReportSubjectRow[];
  attendanceDays?: { total: number; present: number } | null;
  behavioralRating?: {
    attendancePunctuality?: number | null;
    neatnessOrganization?: number | null;
    respectPoliteness?: number | null;
    participationTeamwork?: number | null;
    responsibility?: number | null;
  } | null;
  principalComment: string;
  teacherComment?: string | null;
  behavioralInterpretation?: string | null;
  promotionText?: string | null;
  principalSignatureUrl?: string | null;
}

export function positionSuffix(pos: number | null | undefined): string {
  if (!pos) return '—';
  if (pos % 100 >= 11 && pos % 100 <= 13) return pos + 'th';
  switch (pos % 10) {
    case 1: return pos + 'st';
    case 2: return pos + 'nd';
    case 3: return pos + 'rd';
    default: return pos + 'th';
  }
}



export function generateReportCardHtml(params: ReportCardParams, template: ReportTemplateId = 'blaq'): string {
  // Display subject names in uppercase in every preview and PDF without mutating stored names.
  params = { ...params, subjects: params.subjects.map(subject => ({ ...subject, name: String(subject.name ?? "").toUpperCase() })) };
  const selected = reportTemplateId(params.templateId, template);
  const html = selected === "bloom" || selected === "crest" ? generateMonoReport(params, selected)
    : selected === "classic" ? generateClassicReport(params) : generateBlaqReport(params);
  return html.replace("</style>", "</style><style>" + REPORT_PRINT_CSS + "</style>");
}

function generateClassicReport(params: ReportCardParams): string {
  const {
    studentName, studentId, className, gender, ageDisplay,
    term, session, nextTermDate, logoUrl,
    subjects, attendanceDays, behavioralRating,
    principalComment, teacherComment, behavioralInterpretation, promotionText,
    principalSignatureUrl,
  } = params;

  // Approved comments are rendered as text; never let markup inside a
  // saved comment become executable HTML in a print/report window.
  const safeComment = (value: string | null | undefined) =>
    String(value || "").replace(/[&<>"']/g, ch => (
      { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" } as Record<string,string>
    )[ch]);
  const totalMarks = subjects.reduce((s, sub) => s + sub.total, 0);
  const averagePercentage = subjects.length ? (totalMarks / (subjects.length * 100)) * 100 : 0;
  const hasClassStats = subjects.some(s => s.classAverage != null || s.position != null);

  // Report HTML is written into a fresh window/print context where relative
  // URLs may not resolve — always use absolute URLs for images.
  const absUrl = (u: string | null | undefined) => safeComment(safeReportImageUrl(u));

  const nextTermDisplay = nextTermDate
    ? new Date(nextTermDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    : 'TBA';

  const classStatsHeaders = hasClassStats ? `
    <th style="background:linear-gradient(to right,#1e3a8a,#1d4ed8,#1e3a8a);color:white;padding:8px 6px;text-align:center;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;border:1px solid #1e3a8a;">Class<br><span style="font-size:7px;font-weight:400;opacity:0.85">Avg</span></th>
    <th style="background:linear-gradient(to right,#1e3a8a,#1d4ed8,#1e3a8a);color:white;padding:8px 6px;text-align:center;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;border:1px solid #1e3a8a;">Subj.<br><span style="font-size:7px;font-weight:400;opacity:0.85">Pos.</span></th>
  ` : '';

  const subjectRows = subjects.map((sub, i) => {
    const bg = i % 2 === 0 ? '#ffffff' : '#f0f4ff';
    const classAvgCell = hasClassStats
      ? `<td style="text-align:center;border:1px solid #1e3a8a;font-size:9px;padding:7px 6px;background:${bg};">${sub.classAverage != null ? sub.classAverage : '—'}</td>`
      : '';
    const posCell = hasClassStats
      ? `<td style="text-align:center;border:1px solid #1e3a8a;font-size:9px;padding:7px 6px;background:${bg};">${positionSuffix(sub.position)}</td>`
      : '';
    return `<tr>
      <td style="text-align:left;font-weight:600;color:#0f172a;border:1px solid #1e3a8a;font-size:9px;padding:7px 6px;background:${bg};">${safeComment(String(sub.name || '').toUpperCase())}</td>
      <td style="text-align:center;border:1px solid #1e3a8a;font-size:9px;padding:7px 6px;background:${bg};">${sub.firstCA}</td>
      <td style="text-align:center;border:1px solid #1e3a8a;font-size:9px;padding:7px 6px;background:${bg};">${sub.secondCA}</td>
      <td style="text-align:center;border:1px solid #1e3a8a;font-size:9px;padding:7px 6px;background:${bg};">${sub.exam}</td>
      <td style="text-align:center;font-weight:700;background:#e8eeff;border:1px solid #1e3a8a;font-size:9px;padding:7px 6px;">${sub.total}</td>
      ${classAvgCell}
      ${posCell}
      <td style="text-align:center;font-weight:700;color:#1e3a8a;border:1px solid #1e3a8a;font-size:9px;padding:7px 6px;background:${bg};">${safeComment(sub.grade)}</td>
      <td style="text-align:center;font-style:italic;border:1px solid #1e3a8a;font-size:9px;padding:7px 6px;background:${bg};">${safeComment(sub.remark)}</td>
    </tr>`;
  }).join('');

  const attendanceSection = (attendanceDays && attendanceDays.total > 0) ? `
    <div style="font-family:'Playfair Display',serif;font-size:13px;font-weight:700;color:#1e3a8a;text-transform:uppercase;letter-spacing:2px;border-bottom:2px solid #1e3a8a;padding-bottom:5px;margin:14px 0 12px;">Attendance</div>
    <table style="width:100%;border-collapse:collapse;font-size:9px;">
      <tr>
        <td style="padding:6px 8px;border:1px solid #1e3a8a;background:#f0f4ff;font-weight:600;">Days School Opened</td>
        <td style="padding:6px 8px;border:1px solid #1e3a8a;background:#ffffff;text-align:center;font-weight:700;font-variant-numeric:tabular-nums;">${attendanceDays.total}</td>
      </tr>
      <tr>
        <td style="padding:6px 8px;border:1px solid #1e3a8a;background:#f0f4ff;font-weight:600;">Days Present</td>
        <td style="padding:6px 8px;border:1px solid #1e3a8a;background:#e8eeff;text-align:center;font-weight:700;color:#1e3a8a;font-variant-numeric:tabular-nums;">${attendanceDays.present}</td>
      </tr>
    </table>
  ` : '';

  const behavioralContent = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
      <div style="display:flex;justify-content:space-between;font-size:9px;padding:4px 0;border-bottom:1px solid rgba(212,175,55,0.15);"><span>Attendance/Punctuality</span><span style="font-weight:700;">${getRatingText(normalizeReportRating(behavioralRating?.attendancePunctuality))}</span></div>
      <div style="display:flex;justify-content:space-between;font-size:9px;padding:4px 0;border-bottom:1px solid rgba(212,175,55,0.15);"><span>Neatness/Organization</span><span style="font-weight:700;">${getRatingText(normalizeReportRating(behavioralRating?.neatnessOrganization))}</span></div>
      <div style="display:flex;justify-content:space-between;font-size:9px;padding:4px 0;border-bottom:1px solid rgba(212,175,55,0.15);"><span>Respect/Politeness</span><span style="font-weight:700;">${getRatingText(normalizeReportRating(behavioralRating?.respectPoliteness))}</span></div>
      <div style="display:flex;justify-content:space-between;font-size:9px;padding:4px 0;border-bottom:1px solid rgba(212,175,55,0.15);"><span>Participation/Teamwork</span><span style="font-weight:700;">${getRatingText(normalizeReportRating(behavioralRating?.participationTeamwork))}</span></div>
      <div style="display:flex;justify-content:space-between;font-size:9px;padding:4px 0;"><span>Responsibility</span><span style="font-weight:700;">${getRatingText(normalizeReportRating(behavioralRating?.responsibility))}</span></div>
    </div>
    ${behavioralInterpretation ? `<div style="text-align:center;margin-top:6px;font-size:9px;font-weight:700;color:#1e3a8a;">${safeComment(behavioralInterpretation)}</div>` : ''}
  `;

  const signatureHtml = `<div class="report-stamp-slot"><img class="report-stamp" src="${absUrl(principalSignatureUrl || '/principal-stamp.png')}" alt="Principal Signature" /></div>`;

  return `<!DOCTYPE html>
<html>
  <head>
    <title>Report Card - ${safeComment(studentName)}</title>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      @page { size: A4 portrait; margin: 12mm; }
      body { font-family: 'Inter', 'Segoe UI', sans-serif; background: #e8eeff; color: #1e3a8a; line-height: 1.4; }
      .report-card { width: 100%; max-width: 760px; margin: 20px auto; background: #fdfbf7; box-shadow: 0 4px 20px rgba(30,58,138,0.15); border: 1px solid #c7d2fe; }
      .print-button { display: block; width: 220px; margin: 16px auto 8px; padding: 11px 24px; background: #1e3a8a; color: white; border: none; border-radius: 20px; font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: 1px; cursor: pointer; }
      @media print {
        * { print-color-adjust: exact !important; -webkit-print-color-adjust: exact !important; }
        body { background: white !important; margin: 0 !important; }
        .report-card { margin: 0 !important; box-shadow: none !important; border: none !important; max-width: 100% !important; }
        .print-button { display: none !important; }
      }
    </style>
  </head>
  <body>
    <div class="report-card" data-template="classic">

      <div style="background:linear-gradient(to right,#1e3a8a,#1d4ed8,#1e3a8a);padding:28px 28px 22px 28px;display:flex;align-items:center;gap:20px;border-bottom:4px solid #d4af37;color:white;">
        <img src="${absUrl(logoUrl) || absUrl(DEFAULT_REPORT_LOGO)}" alt="School Logo" style="width:80px;height:80px;border-radius:50%;border:3px solid #d4af37;background:white;object-fit:cover;flex-shrink:0;" />
        <div style="flex:1;text-align:center;">
          <div style="font-family:'Playfair Display',serif;font-size:22px;font-weight:700;letter-spacing:1px;margin-bottom:3px;">SEAT OF WISDOM ACADEMY</div>
          <div style="font-size:9px;font-weight:600;letter-spacing:2px;text-transform:uppercase;color:#d4af37;margin-bottom:3px;">Pre-Nursery, Nursery, Primary &amp; Secondary</div>
          ${reportContactHtml(params.reportContact)}
          <div style="font-family:'Playfair Display',serif;font-style:italic;color:#d4af37;font-size:11px;margin-bottom:10px;">&ldquo;The Fear of the Lord is the Beginning of Wisdom&rdquo;</div>
          <div style="display:inline-block;border-top:1px solid #d4af37;border-bottom:1px solid #d4af37;padding:5px 24px;">
            <div style="font-family:'Playfair Display',serif;font-size:13px;letter-spacing:2px;text-transform:uppercase;">${safeComment(term.toUpperCase())} Assessment Report &mdash; ${safeComment(session)} Session</div>
          </div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;padding:16px 24px;background:#f0f4ff;border-bottom:2px solid #d4af37;">
        <div><span style="font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#1e3a8a;display:block;margin-bottom:2px;">Student Name</span><span style="font-family:'Playfair Display',serif;font-size:12px;font-weight:600;color:#0f172a;">${safeComment(studentName)}</span></div>
        <div><span style="font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#1e3a8a;display:block;margin-bottom:2px;">Student ID</span><span style="font-size:12px;font-weight:600;color:#0f172a;font-variant-numeric:tabular-nums;">${safeComment(studentId)}</span></div>
        <div><span style="font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#1e3a8a;display:block;margin-bottom:2px;">Class</span><span style="font-size:12px;font-weight:600;color:#0f172a;">${safeComment(className)}</span></div>
        ${hasStudentDetail(gender) ? `<div><span style="font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#1e3a8a;display:block;margin-bottom:2px;">Gender</span><span style="font-size:12px;font-weight:600;color:#0f172a;">${safeComment(gender)}</span></div>` : ''}
        ${hasStudentAge(ageDisplay) ? `<div><span style="font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#1e3a8a;display:block;margin-bottom:2px;">Age</span><span style="font-size:12px;font-weight:600;color:#0f172a;">${safeComment(ageDisplay)}</span></div>` : ''}
        <div><span class="next-term-label" style="text-transform:uppercase;letter-spacing:1px;display:block;margin-bottom:2px;">Next Term Begins</span><strong class="next-term-date">${nextTermDisplay}</strong></div>
      </div>

      <div style="padding:20px 24px;">

        <div style="font-family:'Playfair Display',serif;font-size:13px;font-weight:700;color:#1e3a8a;text-transform:uppercase;letter-spacing:2px;border-bottom:2px solid #1e3a8a;padding-bottom:5px;margin-bottom:12px;">Academic Performance</div>
        <table style="width:100%;border-collapse:collapse;margin-bottom:20px;font-size:10px;">
          <thead>
            <tr>
              <th style="background:linear-gradient(to right,#1e3a8a,#1d4ed8,#1e3a8a);color:white;padding:8px 6px;text-align:left;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;border:1px solid #1e3a8a;">Subject</th>
              <th style="background:linear-gradient(to right,#1e3a8a,#1d4ed8,#1e3a8a);color:white;padding:8px 6px;text-align:center;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;border:1px solid #1e3a8a;">1st CA<br><span style="font-size:7px;font-weight:400;opacity:0.85">(20)</span></th>
              <th style="background:linear-gradient(to right,#1e3a8a,#1d4ed8,#1e3a8a);color:white;padding:8px 6px;text-align:center;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;border:1px solid #1e3a8a;">2nd CA<br><span style="font-size:7px;font-weight:400;opacity:0.85">(20)</span></th>
              <th style="background:linear-gradient(to right,#1e3a8a,#1d4ed8,#1e3a8a);color:white;padding:8px 6px;text-align:center;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;border:1px solid #1e3a8a;">Exam<br><span style="font-size:7px;font-weight:400;opacity:0.85">(60)</span></th>
              <th style="background:#1d4ed8;color:white;padding:8px 6px;text-align:center;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;border:1px solid #1e3a8a;">Total<br><span style="font-size:7px;font-weight:400;opacity:0.85">(100)</span></th>
              ${classStatsHeaders}
              <th style="background:linear-gradient(to right,#1e3a8a,#1d4ed8,#1e3a8a);color:white;padding:8px 6px;text-align:center;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;border:1px solid #1e3a8a;">Grade</th>
              <th style="background:linear-gradient(to right,#1e3a8a,#1d4ed8,#1e3a8a);color:white;padding:8px 6px;text-align:center;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;border:1px solid #1e3a8a;">Remark</th>
            </tr>
          </thead>
          <tbody>
            ${subjectRows}
          </tbody>
        </table>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:20px;">
          <div>
            <div style="font-family:'Playfair Display',serif;font-size:13px;font-weight:700;color:#1e3a8a;text-transform:uppercase;letter-spacing:2px;border-bottom:2px solid #1e3a8a;padding-bottom:5px;margin-bottom:12px;">Summary</div>
            <div style="background:#f0f4ff;border:1px solid #c7d2fe;padding:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid rgba(212,175,55,0.2);font-size:10px;"><span>Total Score</span><span style="font-weight:700;color:#1e3a8a;font-variant-numeric:tabular-nums;">${totalMarks} / ${subjects.length * 100}</span></div>
              <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;font-size:10px;"><span>Average</span><span style="font-weight:700;color:#1e3a8a;">${averagePercentage.toFixed(1)}%</span></div>
            </div>
            ${attendanceSection}
          </div>
          <div>
            <div style="font-family:'Playfair Display',serif;font-size:13px;font-weight:700;color:#1e3a8a;text-transform:uppercase;letter-spacing:2px;border-bottom:2px solid #1e3a8a;padding-bottom:5px;margin-bottom:12px;">Behavioral Assessment</div>
            <div style="background:#f0f4ff;border:1px solid #c7d2fe;padding:12px;">
              ${behavioralContent}
              ${behavioralRatingKeyHtml()}
            </div>
          </div>
        </div>

        ${teacherComment ? `<div style="border-left:4px solid #64748b;padding:10px 14px;margin-bottom:12px;background:#f8faff;">
          <div style="font-family:'Playfair Display',serif;font-weight:700;font-size:11px;color:#1e3a8a;margin-bottom:5px;">Class Teacher's Comment</div>
          <p style="font-size:9px;font-style:italic;line-height:1.6;color:#1e3a8a;">${safeComment(teacherComment)}</p>
        </div>` : ""}

        <div style="border-left:4px solid #1e3a8a;padding:10px 14px;margin-bottom:16px;background:#f8faff;">
          <div style="font-family:'Playfair Display',serif;font-weight:700;font-size:11px;color:#1e3a8a;margin-bottom:5px;">Principal's Comment</div>
          <p style="font-size:9px;font-style:italic;line-height:1.6;color:#1e3a8a;">${safeComment(principalComment)}</p>
        </div>

        ${term === "Third Term" && promotionText ? `
        <div style="background:linear-gradient(to right,#1e3a8a,#1d4ed8,#1e3a8a);color:white;text-align:center;padding:12px;border:2px solid #d4af37;margin-bottom:20px;">
          <div style="font-family:'Inter',sans-serif;font-size:8px;text-transform:uppercase;letter-spacing:2px;opacity:0.8;margin-bottom:4px;">Final Decision</div>
          <div style="font-family:'Inter',sans-serif;font-size:16px;font-weight:700;letter-spacing:1px;">${safeComment(promotionText)}</div>
        </div>
        ` : ''}

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;align-items:end;margin-bottom:20px;">
          <div style="background:#f0f4ff;border:1px solid #c7d2fe;padding:10px 12px;">
            <div style="font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#1e3a8a;border-bottom:1px solid rgba(212,175,55,0.4);padding-bottom:4px;margin-bottom:6px;">Grading Key (WAEC Standard)</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:2px;font-size:8px;font-weight:600;color:#1e3a8a;">
              <div><strong>A1</strong>: 75-100 Excellent</div><div><strong>C6</strong>: 50-54 Credit</div>
              <div><strong>B2</strong>: 70-74 Very Good</div><div><strong>D7</strong>: 45-49 Pass</div>
              <div><strong>B3</strong>: 65-69 Good</div><div><strong>E8</strong>: 40-44 Pass</div>
              <div><strong>C4</strong>: 60-64 Credit</div><div><strong>F9</strong>: 0-39 Fail</div>
              <div><strong>C5</strong>: 55-59 Credit</div>
            </div>
          </div>
          <div style="text-align:center;">
            ${signatureHtml}
            <div style="font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#1e3a8a;">Principal</div>
          </div>
        </div>

      </div>
    </div>
    <button class="print-button" onclick="window.print()">Print Report Card</button>
  </body>
</html>`;
}

function generateBlaqReport(p: ReportCardParams): string {
  const escape = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'} as Record<string,string>)[c]);
  const img = (v?: string | null) => escape(safeReportImageUrl(v));
  const total = p.subjects.reduce((s, r) => s + r.total, 0);
  const avg = p.subjects.length ? total / p.subjects.length : 0;
  const grade = calculateGrade(avg), a = p.attendanceDays;
  const date = p.nextTermDate && !isNaN(Date.parse(p.nextTermDate)) ? new Date(p.nextTermDate).toLocaleDateString('en-GB', {day:'numeric',month:'long',year:'numeric'}) : 'TBA';
  const head = (name: string) => '<h2>'+escape(name)+'</h2>';
  const pair = (name: string, value: unknown) => '<tr><th>'+escape(name)+'</th><td>'+escape(value)+'</td></tr>';
  const ratings: [string, number | null | undefined][] = [['Punctuality',p.behavioralRating?.attendancePunctuality],['Neatness / Organisation',p.behavioralRating?.neatnessOrganization],['Respect / Politeness',p.behavioralRating?.respectPoliteness],['Participation / Teamwork',p.behavioralRating?.participationTeamwork],['Responsibility',p.behavioralRating?.responsibility]];
  const bands = [[75,100],[70,74],[65,69],[60,64],[55,59],[50,54],[45,49],[40,44],[0,39]];
  const rows = p.subjects.map((r,i) => '<tr>'+[i+1,r.name,r.firstCA,r.secondCA,r.exam,r.total,r.grade,r.remark,r.classAverage??'—',positionSuffix(r.position)].map((v,j)=>'<td'+(j===1?' class="subject"':'')+'>'+escape(v)+'</td>').join('')+'</tr>').join('');
  const logo=img(p.logoUrl)||img(DEFAULT_REPORT_LOGO), photo=img(p.studentPhotoUrl), sig=img(p.principalSignatureUrl||"/principal-stamp.png");
  const rate=a&&a.total>0 ? (100*a.present/a.total).toFixed(1)+'%' : '—';
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escape(p.studentName)+' — Report Card</title><style>'+
  '@page{size:A4;margin:7mm}*{box-sizing:border-box}body{margin:0;background:#f1f2f4;color:#111b2a;font:12px Arial,sans-serif}.report-card{width:760px;max-width:100%;margin:10px auto;background:white;border:2px solid #101f35;padding:13px;box-shadow:0 2px 12px #0002}.blaq-header{display:flex;gap:12px;align-items:center;text-align:center;border-bottom:3px solid #cba442;padding-bottom:8px}.blaq-header img{width:83px;height:83px;object-fit:contain}.blaq-header div{flex:1}.blaq-header h1{font:bold 27px Georgia,serif;margin:0 0 4px;color:#101f35}.blaq-header p{margin:4px 0}.gold{background:#e7c46c;padding:4px;font-weight:bold}.banner{text-align:center;background:#101f35;color:#fff;border:2px solid #cba442;margin:8px 0;font:bold 22px Georgia,serif;padding:6px}.period{display:flex;justify-content:space-between;background:#e7e9ec;font-weight:bold;padding:6px;gap:8px}.split{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.identity{display:flex;gap:8px;align-items:center}.identity img{width:80px;height:96px;object-fit:cover;border:1px solid #101f35}.identity>div{flex:1;min-width:0}section{min-width:0;border:1px solid #101f35;border-radius:5px;overflow:hidden;margin:0}h2{font:bold 13px Georgia,serif;text-transform:uppercase;margin:0;padding:5px 7px;background:#101f35;color:#fff}table{border-collapse:collapse;width:100%;table-layout:auto;font-size:10px}td,th{border:1px solid #a2a8af;padding:4px 5px;vertical-align:middle}th{text-align:left;background:#eef0f2}.academic{margin-top:8px}.academic table{text-align:center;font-size:10px}.academic th{text-align:center}.academic .subject{text-align:left;min-width:100px}.academic tr:nth-child(even) td{background:#f4f5f6}.comments{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:8px}.comments p{margin:7px;line-height:1.35;overflow-wrap:anywhere}.decision{background:#fff3ce;font-weight:bold;text-align:center}.key{margin-top:8px}.key table{text-align:center;font-size:8px}.signatures{display:flex;justify-content:flex-end;text-align:center;margin-top:12px;font-size:10px}.signatures>div{width:180px;max-width:45%}.sig{height:35px;display:flex;align-items:flex-end;justify-content:center}.sig img{max-height:35px;max-width:110px}.siglabel{border-top:1px solid #101f35;padding-top:4px}.print-button{display:block;margin:10px auto;padding:10px 20px;background:#101f35;color:white;border:0;border-radius:4px}.compact td,.compact th{padding:2px 4px;font-size:9px}@media print{*{print-color-adjust:exact;-webkit-print-color-adjust:exact}body{background:white}.report-card{margin:0;max-width:100%;width:100%;box-shadow:none}.print-button{display:none}section{break-inside:avoid}}'+
  '</style></head><body><div class="report-card'+(p.subjects.length>12?' compact':'')+'" data-template="blaq"><header class="blaq-header">'+(logo?'<img src="'+logo+'" alt="School logo">':'')+'<div><h1>SEAT OF WISDOM ACADEMY</h1>'+reportContactHtml(p.reportContact)+'<p class="gold">NURSERY &nbsp; | &nbsp; PRIMARY &nbsp; | &nbsp; SECONDARY</p><p><i>The Fear of the Lord is the Beginning of Wisdom</i></p></div></header><div class="banner">STUDENT REPORT CARD</div><div class="period"><span>ACADEMIC SESSION: '+escape(p.session)+'</span><span>TERM: '+escape(p.term.toUpperCase())+'</span></div>'+
  '<div class="split"><section>'+head('Student information')+'<div class="identity">'+(photo?'<img src="'+photo+'" alt="Student photograph">':'')+'<div><table>'+pair('Name',p.studentName)+pair('Student ID',p.studentId)+pair('Class',p.className)+(hasStudentDetail(p.gender)?pair('Gender',p.gender):'')+(hasStudentAge(p.ageDisplay)?pair('Age',p.ageDisplay):'')+'</table></div></div></section><section>'+head('Attendance')+'<table>'+pair('Days in term',a?.total??'—')+pair('Days present',a?.present??'—')+pair('Days absent',a?Math.max(0,a.total-a.present):'—')+pair('Attendance rate',rate)+'</table></section></div>'+
  '<section class="academic">'+head('Academic performance')+'<table><thead><tr><th>S/N</th><th>Subject</th><th>CA 1<br>(20)</th><th>CA 2<br>(20)</th><th>Exam<br>(60)</th><th>Total<br>(100)</th><th>Grade</th><th>Remark</th><th>Subject avg.</th><th>Position</th></tr></thead><tbody>'+rows+'</tbody></table></section>'+
  '<div class="split"><section>'+head('Performance summary')+'<table>'+pair('Total score',total+' / '+p.subjects.length*100)+pair('Average score',avg.toFixed(1)+'%')+pair('Overall grade',grade.grade)+pair('Overall remark',grade.remark) +'</table></section><section>'+head('Behavioural assessment')+'<table>'+ratings.map(([n,v])=>pair(n,getRatingText(normalizeReportRating(v)))).join('')+'</table>'+behavioralRatingKeyHtml()+'</section></div>'+
  '<div class="comments"><section>'+head("Teacher’s comment")+'<p>'+escape(p.teacherComment||'—')+'</p></section><section>'+head("Principal’s comment")+'<p>'+escape(p.principalComment||'—')+'</p></section><section>'+(p.term==='Third Term' ? head('Promotion decision')+'<p class="decision">'+escape(p.promotionText||'Pending')+'</p>'+(date!=='TBA'?'<p><strong class="next-term-label">Next term begins: </strong><strong class="next-term-date">'+escape(date)+'</strong></p>':'') : '<h2 class="next-term-label">Next term begins</h2><p class="decision next-term-date">'+escape(date)+'</p>')+'</section></div>'+
  '<section class="key">'+head('Grading key')+'<table><tr>'+bands.map(([lo,hi])=>'<th>'+lo+'–'+hi+'</th>').join('')+'</tr><tr>'+bands.map(([lo])=>'<td>'+escape(calculateGrade(lo).grade)+'</td>').join('')+'</tr><tr>'+bands.map(([lo])=>'<td>'+escape(calculateGrade(lo).remark)+'</td>').join('')+'</tr></table></section><div class="signatures"><div><div class="sig report-stamp-slot">'+(sig?'<img class="report-stamp" src="'+sig+'" alt="Principal signature">':'')+'</div><div class="siglabel">Principal</div></div></div></div><button class="print-button" onclick="window.print()">Print Report Card</button></body></html>';
}

/** Both monochrome designs use identical archived academic data. */
function generateMonoReport(p: ReportCardParams, template: "bloom" | "crest"): string {
  const e = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[ch]);
  const image = (v?: string | null) => e(safeReportImageUrl(v));
  const logo = image(p.logoUrl) || image(DEFAULT_REPORT_LOGO);
  const photo = image(p.studentPhotoUrl);
  const signature = image(p.principalSignatureUrl || "/principal-stamp.png");
  const total = p.subjects.reduce((sum, subject) => sum + subject.total, 0);
  const average = p.subjects.length ? total / p.subjects.length : 0;
  const grade = calculateGrade(average);
  const attendance = p.attendanceDays;
  const nextDate = p.nextTermDate && !isNaN(Date.parse(p.nextTermDate)) ? new Date(p.nextTermDate).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "TBA";
  const ratings: [string, number | null | undefined][] = [
    ["Punctuality", p.behavioralRating?.attendancePunctuality],
    ["Neatness / Organisation", p.behavioralRating?.neatnessOrganization],
    ["Respect / Politeness", p.behavioralRating?.respectPoliteness],
    ["Participation / Teamwork", p.behavioralRating?.participationTeamwork],
    ["Responsibility", p.behavioralRating?.responsibility],
  ];
  const stats = p.subjects.some(s => s.classAverage != null || s.position != null);
  const rows = p.subjects.map((s, i) => "<tr>" + [i + 1, s.name, s.firstCA, s.secondCA, s.exam, s.total, s.grade, s.remark, ...(stats ? [s.classAverage ?? "—", positionSuffix(s.position)] : [])].map((v,j) => '<td class="' + (j === 1 ? "mono-subject" : j === 5 ? "mono-score" : "") + '">' + e(v) + "</td>").join("") + "</tr>").join("");
  const detail = (label: string, value: unknown) => '<div class="mono-detail"><span>' + e(label) + '</span><strong>' + e(value) + '</strong></div>';
  const heading = (label: string) => '<h2>' + e(label) + '</h2>';
  const sectionTitle = /(?:primary|basic|pri\b)/i.test(p.className) ? "PRIMARY SCHOOL REPORT CARD" : /(?:nursery|kindergarten|\bkg\b|play)/i.test(p.className) ? "EARLY YEARS REPORT CARD" : "STUDENT REPORT CARD";
  const bands = [[75,100],[70,74],[65,69],[60,64],[55,59],[50,54],[45,49],[40,44],[0,39]];
  const css = `
    @page{size:A4;margin:8mm}
    .mono-report,.mono-report *{box-sizing:border-box}
    .mono-report{width:760px;max-width:100%;margin:10px auto;padding:15px;background:#fff;color:#111;border:1px solid #333;font:11px/1.3 Arial,sans-serif}
    .mono-report img{filter:grayscale(1)}
    .mono-report .mono-header{display:flex;align-items:center;gap:12px;text-align:center;padding:2px 0 7px;border-bottom:1.5px solid #222}
    .mono-report .mono-header img{width:62px;height:62px;object-fit:contain;flex:none}
    .mono-report .mono-school{flex:1;min-width:0}
    .mono-report h1{font-size:25px;letter-spacing:.2px;line-height:1.1;margin:0 0 3px;font-weight:800}
    .mono-report p{margin:3px 0;overflow-wrap:anywhere}
    .mono-report .mono-title{text-align:center;margin:7px 0;padding:5px 8px}
    .mono-report .mono-title strong{font-size:19px;display:block;letter-spacing:.4px}
    .mono-report .mono-title span{display:block;font-size:11px;font-weight:600}
    .mono-report .mono-identity{display:flex;border:1px solid #555;border-radius:6px;padding:7px;gap:9px}
    .mono-report .mono-photo{width:56px;height:66px;object-fit:cover;border:1px solid #777;flex:none}
    .mono-report .mono-details{display:grid;grid-template-columns:2fr 1fr 1fr;gap:5px 10px;flex:1;min-width:0;align-content:center}
    .mono-report .mono-detail{min-width:0;overflow-wrap:anywhere}
    .mono-report .mono-detail span{display:block;text-transform:uppercase;font-size:9px;letter-spacing:.3px;color:#333}
    .mono-report .mono-detail strong{font-size:12px}
    .mono-report .mono-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:7px 0 9px}
    .mono-report .mono-metric{border:1px solid #555;border-radius:6px;text-align:center;padding:5px 3px}
    .mono-report .mono-metric span{display:block;font-size:10px;text-transform:uppercase;letter-spacing:.2px}
    .mono-report .mono-metric strong{display:block;font-size:21px;line-height:1.15}
    .mono-report .mono-metric small{display:block;font-size:10px;line-height:1.25}
    .mono-report h2{font-size:12px;letter-spacing:.3px;margin:0 0 4px;text-transform:uppercase;font-weight:700}
    .mono-report table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:11px}
    .mono-report th,.mono-report td{border:1px solid #888;padding:3px 3px;text-align:center;overflow-wrap:anywhere;line-height:1.2}
    .mono-report th{background:#e8e8e8;color:#111;font-weight:700}
    .mono-report .mono-subject{text-align:left}
    .mono-report .mono-score{font-weight:bold}
    .mono-report .mono-panels{display:grid;grid-template-columns:1fr 1.4fr;gap:7px;margin-top:8px}
    .mono-report .mono-panel{border:1px solid #555;border-radius:6px;padding:6px;min-width:0}
    .mono-report .mono-panel h2{border-bottom:1px solid #555;padding-bottom:3px}
    .mono-report .mono-rating{display:flex;justify-content:space-between;gap:6px;padding:2px 0;border-bottom:1px solid #ddd}
    .mono-report .mono-rating:last-child{border:0}
    .mono-report .mono-behaviour-summary{font-weight:700;border-top:1px solid #555;padding-top:4px;margin-top:4px}
    .mono-report .mono-comments p{margin:2px 0 5px;line-height:1.3}
    .mono-report .mono-decision{margin-top:7px;border:1px solid #555;padding:5px 8px;text-align:center}
    .mono-report .mono-footer{display:grid;grid-template-columns:1fr 125px;gap:12px;align-items:end;margin-top:8px}
    .mono-report .mono-key{font-size:10px;line-height:1.25}
    .mono-report .mono-key-items{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px 6px;margin-top:3px}
    .mono-report .mono-key-items span{white-space:normal}
    .mono-report .mono-sign{text-align:center}
    .mono-report .mono-sign img{display:block;max-width:115px;max-height:34px;margin:auto;object-fit:contain}
    .mono-report .mono-sign strong{display:block;border-top:1px solid #555;padding-top:3px;font-size:10px}
    .mono-report.mono-compact{padding:11px}
    .mono-report.mono-compact td,.mono-report.mono-compact th{padding:2px 3px;font-size:10px;line-height:1.15}
    .mono-report.mono-dense .mono-header img{width:52px;height:52px}
    .mono-report.mono-dense .mono-title{margin:4px 0;padding:3px 7px}
    .mono-report.mono-dense .mono-metrics{margin:5px 0}
    .mono-report.mono-dense .mono-metric{padding:3px}
    .mono-report.mono-dense .mono-panel{padding:5px}
    .mono-report.mono-crest{position:relative;border:1px solid #333;border-radius:14px 2px 14px 2px;padding:13px}
    .mono-report.mono-crest .mono-header{text-align:left;border-bottom:0;padding-bottom:2px;gap:10px}
    .mono-report.mono-crest .mono-school{border-left:2px solid #333;padding-left:11px}
    .mono-report.mono-crest h1{font-size:24px;letter-spacing:.4px}
    .mono-report.mono-crest .mono-title{display:flex;justify-content:space-between;align-items:center;gap:8px;text-align:left;border:1px solid #333;border-left:5px solid #222;border-radius:0 12px 0 12px;padding:6px 9px;margin:7px 0}
    .mono-report.mono-crest .mono-title strong{font-size:17px}
    .mono-report.mono-crest .mono-title span{text-align:right;font-size:10px}
    .mono-report.mono-crest .mono-identity{border:0;border-bottom:1px solid #555;border-radius:0;padding:4px 3px 7px}
    .mono-report.mono-crest .mono-metrics{gap:8px}
    .mono-report.mono-crest .mono-metric{border-radius:12px 2px 12px 2px;border-top:3px solid #333;text-align:left;padding:5px 8px}
    .mono-report.mono-crest .mono-metric strong{font-size:22px;font-weight:800;font-variant-numeric:tabular-nums}
    .mono-report.mono-crest .mono-panel{border-radius:10px 2px 10px 2px}
    .mono-report.mono-crest h2{display:flex;align-items:center;gap:6px}
    .mono-report.mono-crest h2::before{content:"";width:10px;height:10px;flex:none;background:#333;border-radius:0 5px 0 5px}
    .mono-report.mono-crest h2::after{content:"";height:1px;background:#777;flex:1}
    .mono-report.mono-crest .mono-panel h2{border:0}
    .mono-report.mono-crest .mono-decision{border-radius:0 10px 0 10px;border-left:4px solid #333;text-align:left}
    @media screen and (max-width:530px){.mono-report{padding:6px}.mono-report h1,.mono-report.mono-crest h1{font-size:17px}.mono-report .mono-header img{width:45px;height:45px}.mono-report .mono-title strong,.mono-report.mono-crest .mono-title strong{font-size:14px}.mono-report .mono-title span{font-size:9px}.mono-report .mono-details{grid-template-columns:1fr 1fr}.mono-report .mono-details .mono-detail:first-child{grid-column:1/-1}.mono-report .mono-metric strong,.mono-report.mono-crest .mono-metric strong{font-size:16px}.mono-report table,.mono-report.mono-compact table{font-size:9px}.mono-report th,.mono-report td,.mono-report.mono-compact th,.mono-report.mono-compact td{font-size:9px;padding:2px 1px}.mono-report .mono-panels{grid-template-columns:1fr}.mono-report .mono-footer{grid-template-columns:1fr 90px}.mono-report .mono-key-items{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media print{.mono-report{margin:0;box-shadow:none;max-width:100%;print-color-adjust:exact;-webkit-print-color-adjust:exact}.mono-report section,.mono-report .mono-panels{break-inside:avoid}.print-button{display:none}}
  `;
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + e(p.studentName) + ' — Report card</title><style>' + css + '</style></head><body style="margin:0;background:#eee"><div class="report-card mono-report mono-' + template + (p.subjects.length > 12 ? " mono-compact" : "") + (p.subjects.length > 18 ? " mono-dense" : "") + '" data-template="' + template + '">'
    + '<header class="mono-header"><img src="' + logo + '" alt="School logo"><div class="mono-school"><h1>SEAT OF WISDOM ACADEMY</h1>' + reportContactHtml(p.reportContact) + '<p><i>The Fear of the Lord is the Beginning of Wisdom</i></p></div></header>'
    + '<div class="mono-title"><strong>' + sectionTitle + '</strong><span>' + e(p.term.toUpperCase()) + ' · ' + e(p.session) + ' SESSION</span></div>'
    + '<div class="mono-identity">' + (photo ? '<img class="mono-photo" src="' + photo + '" alt="Student photograph">' : '') + '<div class="mono-details">' + detail("Student name", p.studentName) + detail("Student ID", p.studentId) + detail("Class", p.className) + (hasStudentDetail(p.gender) ? detail("Gender", p.gender) : '') + (hasStudentAge(p.ageDisplay) ? detail("Age", p.ageDisplay) : '') + '</div></div>'
    + '<div class="mono-metrics"><div class="mono-metric"><span>Average score</span><strong>' + average.toFixed(1) + '%</strong><small>Total: ' + total + ' / ' + p.subjects.length * 100 + '</small></div><div class="mono-metric"><span>Overall grade</span><strong>' + e(grade.grade) + '</strong><small>' + e(grade.remark) + '</small></div><div class="mono-metric"><span>Attendance</span><strong>' + (attendance ? attendance.present + ' / ' + attendance.total : '—') + '</strong><small>' + (attendance ? 'Absent: ' + Math.max(0, attendance.total - attendance.present) + (attendance.total > 0 ? ' · ' + (100 * attendance.present / attendance.total).toFixed(1) + '% present' : '') : 'Not recorded') + '</small></div></div>'
    + '<section>' + heading("Academic performance") + '<table><colgroup>' + (stats ? [4,25,7,7,7,8,7,15,10,10] : [5,32,8,8,9,10,8,20]).map(width => '<col style="width:' + width + '%">').join("") + '</colgroup><thead><tr><th>S/N</th><th>Subject</th><th>CA 1<br>(20)</th><th>CA 2<br>(20)</th><th>Exam<br>(60)</th><th>Total<br>(100)</th><th>Grade</th><th>Remark</th>' + (stats ? '<th>Subject avg.</th><th>Position</th>' : '') + '</tr></thead><tbody>' + rows + '</tbody></table></section>'
    + '<div class="mono-panels"><section class="mono-panel">' + heading("Behavioural assessment") + ratings.map(([n,v]) => '<div class="mono-rating"><span>' + e(n) + '</span><strong>' + e(getRatingText(normalizeReportRating(v))) + '</strong></div>').join("") + (p.behavioralInterpretation ? '<div class="mono-behaviour-summary">' + e(p.behavioralInterpretation) + '</div>' : '') + behavioralRatingKeyHtml() + '</section><section class="mono-panel mono-comments">' + heading("Comments") + '<strong>Class teacher</strong><p>' + e(p.teacherComment || '—') + '</p><strong>Principal</strong><p>' + e(p.principalComment || '—') + '</p></section></div>'
    + '<div class="mono-decision">' + (p.term === "Third Term" ? '<strong>Promotion decision: </strong>' + e(p.promotionText || "Pending") + (p.nextTermDate && nextDate !== "TBA" ? ' · ' : '') : '') + (p.term !== "Third Term" || (p.nextTermDate && nextDate !== "TBA") ? '<strong class="next-term-label">Next term begins: </strong><strong class="next-term-date">' + e(nextDate) + '</strong>' : '') + '</div>'
    + '<div class="mono-footer"><div class="mono-key"><strong>GRADING KEY</strong><div class="mono-key-items">' + bands.map(([lo,hi]) => '<span><strong>' + e(calculateGrade(lo).grade) + '</strong> ' + lo + "–" + hi + " · " + e(calculateGrade(lo).remark) + '</span>').join("") + '</div></div><div class="mono-sign">' + (signature ? '<div class="report-stamp-slot"><img class="report-stamp" src="' + signature + '" alt="Principal signature"></div>' : '') + '<strong>Principal</strong></div></div></div><button class="print-button" onclick="window.print()">Print Report Card</button></body></html>';
}

/** Neutral print palette and a single physical content width, shared by every design. */
export const REPORT_PRINT_CSS = `
  @page { size: A4 portrait; margin: ${REPORT_MARGIN_MM}mm; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  body > .report-card {
    width: ${REPORT_WIDTH_PX}px !important; max-width: none !important;
    margin: 0 auto !important; box-shadow: none !important;
    box-sizing: border-box !important; background: #fff !important; color: #111 !important;
    border-color: #444 !important; font-family: "Times New Roman", "Liberation Serif", Times, serif !important;
    overflow: visible !important; overflow-wrap: anywhere;
  }
  .report-card *, .report-card *::before, .report-card *::after { box-sizing: border-box; }
  .report-card * { color: #111 !important; border-color: #777 !important; min-width: 0; font-family: "Times New Roman", "Liberation Serif", Times, serif !important; }
  /* Emphasize the resumption date consistently across every template. */
  .report-card .next-term-label { font-weight: 700 !important; font-size: 13px !important; line-height: 1.3 !important; }
  .report-card .next-term-date { font-weight: 700 !important; font-size: 14px !important; line-height: 1.3 !important; }
  /* Give the existing stamp/signature artwork a much larger dedicated box.
     Preserve its aspect ratio and the shared single-page A4 fit. */
  .report-card .report-stamp-slot { display: flex; align-items: center; justify-content: center; width: 100%; height: 90px !important; margin: 0 auto 4px; }
  .report-card .report-stamp-slot img.report-stamp { display: block; width: 100% !important; height: 90px !important; max-width: 180px !important; max-height: 90px !important; object-fit: contain; margin: 0 auto !important; }
  .report-card .mono-footer { grid-template-columns: minmax(0,1fr) 180px; gap: 10px; }
  .report-card .signatures > div { width: 190px; }
  .report-card.report-fit-compact .report-stamp-slot { height: 78px !important; }
  .report-card.report-fit-compact .report-stamp-slot img.report-stamp { height: 78px !important; max-height: 78px !important; }
  .report-card img { filter: grayscale(1); }
  .report-card .report-contact-block { margin: 3px 0 4px; min-width: 0; text-align: inherit; }
  .report-card .report-contact { font-size: 11px !important; font-weight: 600; line-height: 1.4 !important; margin: 0 !important; letter-spacing: .15px; overflow-wrap: anywhere; }
  .report-card .behavior-rating-key { border-top: 1px solid #888; padding: 5px 5px 4px; margin-top: 4px; font-size: 10.67px; line-height: 1.4 !important; }
  .report-card .behavior-rating-key > strong { display: block; font-size: 10.67px; margin-bottom: 2px; }
  .report-card .behavior-key-values { display: flex; flex-wrap: wrap; column-gap: 8px; row-gap: 2px; }
  .report-card .behavior-key-values span { white-space: nowrap; line-height: 1.4 !important; }
  .report-card[data-template="classic"] > div:first-child div[style*="text-transform:uppercase"][style*="letter-spacing:2px"][style*="color:#bfdbfe"] { text-transform: none !important; letter-spacing: .15px !important; }
  .report-card table { width: 100%; table-layout: fixed; }
  /* Preserve vertical space for descenders and wrapped subject names in the
     canvas renderer. Dense mode must never squeeze table cell text. */
  .report-card td, .report-card th {
    overflow-wrap: anywhere; white-space: normal;
    font-size: 11px !important; line-height: 1.4 !important;
    vertical-align: middle !important;
    padding: 4px 4px !important; height: auto !important;
  }
  .report-card .report-cell-content {
    display: block; min-width: 0; overflow-wrap: anywhere;
    white-space: normal; line-height: 1.4 !important;
    padding: 1px 0 3px !important;
  }
  .report-card .report-cell-content * { line-height: 1.4 !important; }
  .report-card[data-template="blaq"] h2 { line-height: 1.4 !important; padding: 6px 7px !important; }
  .report-card[data-template="blaq"] section { overflow: visible !important; }
  .report-card .mono-rating { line-height: 1.4 !important; padding: 3px 0 5px !important; align-items: center; }
  .report-card .mono-panel p, .report-card .comments p { line-height: 1.4 !important; }
  .report-card th { background: #e9e9e9 !important; color: #111 !important; }
  .report-card [style*="background:"] { background: #fff !important; }
  .report-card [style*="background:"][style*="border"] { background: #f4f4f4 !important; }
  .report-card th[style] { background: #e9e9e9 !important; }
  .report-card[data-template="blaq"] h2, .report-card .banner, .report-card .gold,
  .report-card .period, .report-card .decision { background: #ededed !important; color: #111 !important; }
  .report-card[data-template="blaq"] .academic td:nth-child(2),
  .report-card[data-template="blaq"] .academic th:nth-child(2) { width: 27%; }
  .report-card[data-template="classic"] > div:first-child { background: #fff !important; padding: 12px 16px !important; }
  .report-card[data-template="classic"] > div:nth-child(2) { padding: 8px 12px !important; gap: 6px !important; }
  .report-card[data-template="classic"] > div:nth-child(3) { padding: 10px 12px !important; }
  .report-card[data-template="classic"] table:first-of-type th:first-child { width: 30%; }
  .report-card[data-template="classic"] td, .report-card[data-template="classic"] th { padding: 4px 4px !important; }
  .report-card.report-fit-compact { padding: 8px !important; }
  .report-card.report-fit-compact td, .report-card.report-fit-compact th {
    padding: 3px 4px !important; line-height: 1.4 !important;
    vertical-align: middle !important;
  }
  .report-card.report-fit-compact .report-cell-content { padding: 1px 0 3px !important; }
  .report-card.report-fit-compact .mono-header img, .report-card.report-fit-compact .blaq-header img { width: 48px !important; height: 48px !important; }
  .report-card.report-fit-compact .mono-title, .report-card.report-fit-compact .mono-metrics,
  .report-card.report-fit-compact .mono-panels, .report-card.report-fit-compact .split,
  .report-card.report-fit-compact .academic, .report-card.report-fit-compact .comments,
  .report-card.report-fit-compact .key, .report-card.report-fit-compact .mono-footer,
  .report-card.report-fit-compact .signatures { margin-top: 4px !important; margin-bottom: 4px !important; }
  .report-card.report-fit-compact .mono-panel, .report-card.report-fit-compact .mono-metric { padding: 4px !important; }
  .report-card.report-fit-compact[data-template="classic"] [style*="margin-bottom:20px"] { margin-bottom: 6px !important; }
  .report-card.report-fit-compact[data-template="classic"] [style*="margin-bottom:12px"],
  .report-card.report-fit-compact[data-template="classic"] [style*="margin-bottom:16px"] { margin-bottom: 5px !important; }
  .report-card.report-fit-compact[data-template="classic"] [style*="padding:12px"],
  .report-card.report-fit-compact[data-template="classic"] [style*="padding:10px"] { padding: 5px !important; }
  .print-button { display: none !important; }
  @media print { html, body { background: #fff !important; } .report-card { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
`;
