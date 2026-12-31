'use client';

/**
 * Centralized Styled Excel (.xlsx) Export Service
 *
 * Uses ExcelJS to produce clean, color-coded, pivot-style workbooks with:
 * - Executive title banners & WIB timestamps
 * - Color-coded KPI summary strips
 * - Auto-filters, freeze panes, zebra striping, borders, and auto-sized columns
 * - Dynamic Excel formulas (=AVERAGE, =MAX, =MIN, =SUM)
 * - Conditional-style score/rank/risk color formatting
 */

import type ExcelJS from 'exceljs';

const COLORS = {
  navy: 'FF1E3A8A',
  indigo: 'FF312E81',
  slateHeader: 'FF334155',
  subHeader: 'FFE0E7FF',
  zebra: 'FFF8FAFC',
  white: 'FFFFFFFF',
  border: 'FFCBD5E1',
  textDark: 'FF0F172A',
  textMuted: 'FF475569',
  // Semantic score & status colors
  greenBg: 'FFD1FAE5',
  greenText: 'FF065F46',
  blueBg: 'FFDBEAFE',
  blueText: 'FF1E40AF',
  amberBg: 'FFFEF3C7',
  amberText: 'FF92400E',
  redBg: 'FFFEE2E2',
  redText: 'FF991B1B',
  goldBg: 'FFFEF08A',
  silverBg: 'FFE2E8F0',
  bronzeBg: 'FFFED7AA',
  purpleBg: 'FFEDE9FE',
  purpleText: 'FF5B21B6',
  totalBg: 'FFE2E8F0'
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: COLORS.border } },
  left: { style: 'thin', color: { argb: COLORS.border } },
  bottom: { style: 'thin', color: { argb: COLORS.border } },
  right: { style: 'thin', color: { argb: COLORS.border } }
};

function getWIBTimestamp(): string {
  try {
    return `${new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date())} WIB`;
  } catch {
    return new Date().toLocaleString('id-ID');
  }
}

function getScoreStyle(score: number): { bg: string; text: string } {
  if (score >= 85) return { bg: COLORS.greenBg, text: COLORS.greenText };
  if (score >= 70) return { bg: COLORS.blueBg, text: COLORS.blueText };
  if (score >= 50) return { bg: COLORS.amberBg, text: COLORS.amberText };
  return { bg: COLORS.redBg, text: COLORS.redText };
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-z0-9-_]+/gi, '_').replace(/^_+|_+$/g, '') || 'Report';
}

function colLetter(index1Based: number): string {
  let num = index1Based;
  let letter = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    num = Math.floor((num - 1) / 26);
  }
  return letter;
}

function autoFitColumns(sheet: ExcelJS.Worksheet, minWidth = 10, maxWidth = 42) {
  sheet.columns.forEach((col) => {
    let maxLen = minWidth;
    if (col.eachCell) {
      col.eachCell({ includeEmpty: false }, (cell) => {
        const raw = cell.value;
        let text = '';
        if (raw && typeof raw === 'object' && 'result' in raw) {
          text = String((raw as { result?: unknown }).result ?? '');
        } else if (raw !== null && raw !== undefined) {
          text = String(raw);
        }
        const firstLine = text.split('\n')[0] || '';
        maxLen = Math.max(maxLen, Math.min(maxWidth, firstLine.length + 3));
      });
    }
    col.width = maxLen;
  });
}

function addBanner(
  sheet: ExcelJS.Worksheet,
  title: string,
  subtitle: string,
  totalColumns: number
) {
  const lastCol = colLetter(Math.max(1, totalColumns));
  sheet.mergeCells(`A1:${lastCol}1`);
  const titleCell = sheet.getCell('A1');
  titleCell.value = title;
  titleCell.font = { size: 15, bold: true, color: { argb: COLORS.white }, name: 'Calibri' };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navy } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(1).height = 30;

  sheet.mergeCells(`A2:${lastCol}2`);
  const subCell = sheet.getCell('A2');
  subCell.value = `${subtitle}  •  Diekspor: ${getWIBTimestamp()}`;
  subCell.font = { size: 10, italic: true, color: { argb: COLORS.textDark }, name: 'Calibri' };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.subHeader } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(2).height = 20;
}

function styleHeaderRow(row: ExcelJS.Row, fillArgb = COLORS.slateHeader) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: COLORS.white }, size: 10, name: 'Calibri' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
  });
}

async function downloadWorkbook(workbook: ExcelJS.Workbook, fileName: string) {
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

async function createWorkbook(title: string): Promise<ExcelJS.Workbook> {
  const ExcelJSModule = (await import('exceljs')).default;
  const workbook = new ExcelJSModule.Workbook();
  workbook.creator = 'LMS Analytics System';
  workbook.created = new Date();
  workbook.title = title;
  return workbook;
}

/* ============================================================================
 * 1. GRADES & ANALYTICS WORKBOOK (PIVOT-STYLE MULTI-SHEET)
 * ============================================================================ */

export interface GradesExportStudent {
  rank: number;
  name: string;
  email: string;
  averageScore: number;
  gradeLetter: string;
  totalQuizzes: number;
  quizAvg: number;
  totalAssignments: number;
  assignmentAvg: number;
  aiStatus: 'done' | 'pending' | 'perfect' | 'none';
  aiChatCount: number;
  incorrectCount: number;
  avgDurationMinutes: number | null;
  riskLevel: 'high' | 'medium' | 'normal';
  riskReasons: string[];
  quizSubmissions: Array<{
    quiz_id?: string;
    quizzes?: { id?: string; title?: string };
    score: number;
    total_points: number;
  }>;
}

export interface GradesExportQuizMeta {
  quizId: string;
  title: string;
  className: string;
  submissionCount: number;
  questionCount: number;
  medianDuration: number | null;
  fairFastThreshold: number;
  avgScore: number;
  flaggedCount: number;
}

export interface GradesExportMetrics {
  totalStudents: number;
  avgClassScore: number;
  passRate: number;
  aiDiscussedCount: number;
  flaggedCount: number;
}

export async function exportGradesWorkbook(params: {
  scopeLabel: string;
  students: GradesExportStudent[];
  quizzes: GradesExportQuizMeta[];
  metrics: GradesExportMetrics;
}) {
  const { scopeLabel, students, quizzes, metrics } = params;
  const workbook = await createWorkbook(`Laporan Grades & Analytics - ${scopeLabel}`);

  // --- SHEET 1: Pivot Ringkasan (Student × Quiz Matrix) ---
  const sheet = workbook.addWorksheet('Pivot Ringkasan', {
    views: [{ state: 'frozen', ySplit: 6, xSplit: 2 }]
  });

  const baseHeaders = ['Peringkat', 'Nama Mahasiswa', 'Email'];
  const quizHeaders = quizzes.map((q) => q.title);
  const tailHeaders = [
    'Avg Quiz (%)',
    'Avg Tugas (%)',
    'Nilai Akhir (%)',
    'Grade',
    'Diskusi AI',
    'Durasi Avg (mnt)',
    'Status Risiko'
  ];
  const headers = [...baseHeaders, ...quizHeaders, ...tailHeaders];
  const totalCols = headers.length;

  addBanner(
    sheet,
    `LAPORAN GRADES & ANALYTICS (PIVOT SUMMARY) — ${scopeLabel.toUpperCase()}`,
    `Standar Evaluasi: Adil Per Quiz & Berbasis Median Durasi Kelas`,
    totalCols
  );

  // KPI strip on row 4
  sheet.getRow(3).height = 8;
  const kpiItems = [
    { label: 'Total Mahasiswa', value: metrics.totalStudents, bg: COLORS.blueBg, text: COLORS.blueText },
    { label: 'Rata-rata Kelas', value: `${metrics.avgClassScore}%`, bg: COLORS.greenBg, text: COLORS.greenText },
    { label: 'Kelulusan (≥70%)', value: `${metrics.passRate}%`, bg: COLORS.purpleBg, text: COLORS.purpleText },
    { label: 'Sudah Diskusi AI', value: metrics.aiDiscussedCount, bg: COLORS.blueBg, text: COLORS.indigo },
    { label: 'Peringatan Risiko', value: metrics.flaggedCount, bg: COLORS.redBg, text: COLORS.redText }
  ];
  kpiItems.forEach((kpi, idx) => {
    const startCol = idx * 2 + 1;
    if (startCol <= totalCols) {
      const cellLabel = sheet.getCell(4, startCol);
      cellLabel.value = `${kpi.label}: ${kpi.value}`;
      cellLabel.font = { bold: true, size: 10, color: { argb: kpi.text } };
      cellLabel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kpi.bg } };
      cellLabel.alignment = { vertical: 'middle', horizontal: 'center' };
      cellLabel.border = THIN_BORDER;
      if (startCol + 1 <= totalCols) {
        sheet.mergeCells(4, startCol, 4, startCol + 1);
      }
    }
  });
  sheet.getRow(4).height = 24;
  sheet.getRow(5).height = 8;

  // Table header on row 6
  const headerRowIdx = 6;
  const headerRow = sheet.getRow(headerRowIdx);
  headerRow.values = headers;
  styleHeaderRow(headerRow, COLORS.navy);

  // Data rows
  const firstDataRow = headerRowIdx + 1;
  students.forEach((s, idx) => {
    const rowIdx = firstDataRow + idx;
    const row = sheet.getRow(rowIdx);
    const quizScoreById = new Map<string, number>();
    (s.quizSubmissions || []).forEach((sub) => {
      const qId = sub.quiz_id || sub.quizzes?.id;
      if (qId && sub.total_points > 0) {
        quizScoreById.set(qId, Math.round((sub.score / sub.total_points) * 100));
      }
    });

    const aiLabel =
      s.aiStatus === 'done'
        ? `Sudah (${s.aiChatCount})`
        : s.aiStatus === 'pending'
          ? `Belum (${s.incorrectCount})`
          : s.aiStatus === 'perfect'
            ? 'Sempurna'
            : '-';

    const riskLabel =
      s.riskLevel === 'high' ? 'Tinggi' : s.riskLevel === 'medium' ? 'Perhatian' : 'Normal';

    const rowValues: Array<string | number | null> = [
      s.rank,
      s.name,
      s.email,
      ...quizzes.map((q) => (quizScoreById.has(q.quizId) ? quizScoreById.get(q.quizId)! : null)),
      s.quizAvg,
      s.assignmentAvg,
      s.averageScore,
      s.gradeLetter,
      aiLabel,
      s.avgDurationMinutes,
      riskLabel
    ];
    row.values = rowValues;
    row.height = 20;

    const baseBg = idx % 2 === 1 ? COLORS.zebra : COLORS.white;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (colNumber > totalCols) return;
      cell.border = THIN_BORDER;
      cell.font = { size: 10, color: { argb: COLORS.textDark }, name: 'Calibri' };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseBg } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 2 || colNumber === 3 ? 'left' : 'center'
      };
    });

    // Rank medal highlight
    const rankCell = row.getCell(1);
    rankCell.font = { bold: true, size: 10, color: { argb: COLORS.textDark } };
    if (s.rank === 1) rankCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.goldBg } };
    else if (s.rank === 2) rankCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.silverBg } };
    else if (s.rank === 3) rankCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.bronzeBg } };

    // Color-code dynamic quiz score columns
    quizzes.forEach((_, qIdx) => {
      const cell = row.getCell(4 + qIdx);
      if (typeof cell.value === 'number') {
        const st = getScoreStyle(cell.value);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
        cell.font = { bold: true, size: 10, color: { argb: st.text } };
        cell.numFmt = '0"%"';
      } else {
        cell.value = '-';
        cell.font = { size: 9, color: { argb: COLORS.textMuted } };
      }
    });

    // Average score column styling
    const finalColIdx = 4 + quizzes.length + 2;
    const finalCell = row.getCell(finalColIdx);
    const finalStyle = getScoreStyle(s.averageScore);
    finalCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: finalStyle.bg } };
    finalCell.font = { bold: true, size: 10, color: { argb: finalStyle.text } };
    finalCell.numFmt = '0"%"';

    row.getCell(4 + quizzes.length).numFmt = '0"%"';
    row.getCell(4 + quizzes.length + 1).numFmt = '0"%"';

    // AI status styling
    const aiCell = row.getCell(4 + quizzes.length + 4);
    if (s.aiStatus === 'done') {
      aiCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.purpleBg } };
      aiCell.font = { bold: true, size: 9, color: { argb: COLORS.purpleText } };
    } else if (s.aiStatus === 'pending') {
      aiCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.amberBg } };
      aiCell.font = { bold: true, size: 9, color: { argb: COLORS.amberText } };
    }

    // Risk styling
    const riskCell = row.getCell(totalCols);
    if (s.riskLevel === 'high') {
      riskCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.redBg } };
      riskCell.font = { bold: true, size: 9, color: { argb: COLORS.redText } };
    } else if (s.riskLevel === 'medium') {
      riskCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.amberBg } };
      riskCell.font = { bold: true, size: 9, color: { argb: COLORS.amberText } };
    } else {
      riskCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.greenBg } };
      riskCell.font = { bold: true, size: 9, color: { argb: COLORS.greenText } };
    }
  });

  // Summary AVERAGE row with live Excel formulas
  if (students.length > 0) {
    const lastDataRow = firstDataRow + students.length - 1;
    const totalRow = sheet.getRow(lastDataRow + 1);
    totalRow.height = 24;
    totalRow.getCell(1).value = '';
    totalRow.getCell(2).value = 'RATA-RATA KELAS';
    totalRow.getCell(3).value = `${students.length} mahasiswa`;

    // Formulas for quiz columns + avg columns
    const formulaCols = [
      ...quizzes.map((_, idx) => 4 + idx),
      4 + quizzes.length,
      4 + quizzes.length + 1,
      4 + quizzes.length + 2
    ];
    formulaCols.forEach((cIdx) => {
      const colL = colLetter(cIdx);
      const cell = totalRow.getCell(cIdx);
      cell.value = { formula: `IFERROR(AVERAGE(${colL}${firstDataRow}:${colL}${lastDataRow}),0)` };
      cell.numFmt = '0.0"%"';
    });

    totalRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (colNumber > totalCols) return;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.totalBg } };
      cell.font = { bold: true, size: 10, color: { argb: COLORS.textDark } };
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'middle', horizontal: colNumber === 2 ? 'left' : 'center' };
    });
  }

  sheet.autoFilter = {
    from: { row: headerRowIdx, column: 1 },
    to: { row: headerRowIdx + students.length, column: totalCols }
  };
  autoFitColumns(sheet, 12, 34);

  // --- SHEET 2: Analisis Per Quiz ---
  const quizSheet = workbook.addWorksheet('Analisis Per Quiz', {
    views: [{ state: 'frozen', ySplit: 4 }]
  });
  const qHeaders = [
    'Judul Quiz',
    'Kelas',
    'Jumlah Submisi',
    'Jumlah Soal',
    'Rata-rata Nilai (%)',
    'Median Durasi (mnt)',
    'Batas Adil Cepat (mnt)',
    'Jumlah Peringatan'
  ];
  addBanner(quizSheet, 'RINGKASAN & STANDAR KEWAJARAN PER QUIZ', 'Perbandingan objektif tiap quiz', qHeaders.length);
  quizSheet.getRow(3).height = 8;
  const qHeaderRow = quizSheet.getRow(4);
  qHeaderRow.values = qHeaders;
  styleHeaderRow(qHeaderRow, COLORS.indigo);

  quizzes.forEach((q, idx) => {
    const row = quizSheet.getRow(5 + idx);
    row.values = [
      q.title,
      q.className || '-',
      q.submissionCount,
      q.questionCount || '-',
      q.avgScore,
      q.medianDuration ?? '-',
      q.fairFastThreshold,
      q.flaggedCount
    ];
    row.height = 20;
    row.eachCell({ includeEmpty: true }, (cell, colNum) => {
      if (colNum > qHeaders.length) return;
      cell.border = THIN_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 1 ? COLORS.zebra : COLORS.white } };
      cell.alignment = { vertical: 'middle', horizontal: colNum <= 2 ? 'left' : 'center' };
    });
    const avgSt = getScoreStyle(q.avgScore);
    const avgCell = row.getCell(5);
    avgCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: avgSt.bg } };
    avgCell.font = { bold: true, color: { argb: avgSt.text } };
    avgCell.numFmt = '0"%"';

    const flagCell = row.getCell(8);
    if (q.flaggedCount > 0) {
      flagCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.redBg } };
      flagCell.font = { bold: true, color: { argb: COLORS.redText } };
    }
  });
  quizSheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: 4 + quizzes.length, column: qHeaders.length }
  };
  autoFitColumns(quizSheet, 14, 38);

  // --- SHEET 3: Peringatan & Diskusi AI ---
  const alertSheet = workbook.addWorksheet('Peringatan & AI', {
    views: [{ state: 'frozen', ySplit: 4 }]
  });
  const aHeaders = [
    'Peringkat',
    'Nama Mahasiswa',
    'Email',
    'Nilai Akhir (%)',
    'Status Diskusi AI',
    'Sesi AI',
    'Status Risiko',
    'Rincian Peringatan Per Quiz'
  ];
  addBanner(alertSheet, 'DAFTAR PERINGATAN PERILAKU & TINDAK LANJUT AI', 'Audit adil per quiz untuk dosen/admin', aHeaders.length);
  alertSheet.getRow(3).height = 8;
  const aHeaderRow = alertSheet.getRow(4);
  aHeaderRow.values = aHeaders;
  styleHeaderRow(aHeaderRow, COLORS.slateHeader);

  const alertStudents = students.filter((s) => s.riskLevel !== 'normal' || s.aiStatus === 'pending');
  alertStudents.forEach((s, idx) => {
    const row = alertSheet.getRow(5 + idx);
    row.values = [
      s.rank,
      s.name,
      s.email,
      s.averageScore,
      s.aiStatus === 'done' ? 'Sudah Diskusi AI' : s.aiStatus === 'pending' ? 'Belum Diskusi AI' : s.aiStatus === 'perfect' ? 'Sempurna' : '-',
      s.aiChatCount,
      s.riskLevel === 'high' ? 'Tinggi' : s.riskLevel === 'medium' ? 'Perhatian' : 'Normal',
      s.riskReasons.join(' | ') || '-'
    ];
    row.height = 24;
    row.eachCell({ includeEmpty: true }, (cell, colNum) => {
      if (colNum > aHeaders.length) return;
      cell.border = THIN_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 1 ? COLORS.zebra : COLORS.white } };
      cell.alignment = { vertical: 'middle', horizontal: colNum === 2 || colNum === 3 || colNum === 8 ? 'left' : 'center', wrapText: colNum === 8 };
    });
    const riskCell = row.getCell(7);
    riskCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: s.riskLevel === 'high' ? COLORS.redBg : COLORS.amberBg } };
    riskCell.font = { bold: true, color: { argb: s.riskLevel === 'high' ? COLORS.redText : COLORS.amberText } };
    row.getCell(4).numFmt = '0"%"';
  });
  alertSheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: 4 + alertStudents.length, column: aHeaders.length }
  };
  autoFitColumns(alertSheet, 14, 52);

  const dateStamp = new Date().toISOString().split('T')[0];
  await downloadWorkbook(workbook, `Grades_Pivot_${sanitizeFilename(scopeLabel)}_${dateStamp}.xlsx`);
}

/* ============================================================================
 * 2. QUIZ SUBMISSIONS WORKBOOK (PIVOT JAWABAN PER SOAL)
 * ============================================================================ */

export async function exportQuizSubmissionsWorkbook(params: {
  quizTitle: string;
  submissions: Array<{
    score: number;
    total_points: number;
    submitted_at: string;
    profiles: { full_name: string; email: string };
    answers: Array<{
      student_answer: string;
      is_correct: boolean;
      points_earned: number;
      quiz_questions: { question_text: string; correct_answer: string; points: number };
    }>;
  }>;
}) {
  const { quizTitle, submissions } = params;
  const workbook = await createWorkbook(`Quiz Submissions - ${quizTitle}`);

  const sheet = workbook.addWorksheet('Ringkasan Quiz', {
    views: [{ state: 'frozen', ySplit: 4 }]
  });
  const headers = ['No', 'Nama Mahasiswa', 'Email', 'Skor', 'Total Poin', 'Persentase (%)', 'Benar', 'Salah', 'Tanggal Submit'];
  addBanner(sheet, `LAPORAN HASIL QUIZ — ${quizTitle.toUpperCase()}`, `Total Submisi: ${submissions.length} mahasiswa`, headers.length);
  sheet.getRow(3).height = 8;
  const hRow = sheet.getRow(4);
  hRow.values = headers;
  styleHeaderRow(hRow, COLORS.navy);

  submissions.forEach((sub, idx) => {
    const correctCount = sub.answers.filter((a) => a.is_correct).length;
    const incorrectCount = sub.answers.length - correctCount;
    const pct = sub.total_points > 0 ? Math.round((sub.score / sub.total_points) * 100) : 0;
    const row = sheet.getRow(5 + idx);
    row.values = [
      idx + 1,
      sub.profiles.full_name || '',
      sub.profiles.email || '',
      sub.score,
      sub.total_points,
      pct,
      correctCount,
      incorrectCount,
      new Date(sub.submitted_at).toLocaleString('id-ID')
    ];
    row.height = 20;
    row.eachCell({ includeEmpty: true }, (cell, colNum) => {
      if (colNum > headers.length) return;
      cell.border = THIN_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 1 ? COLORS.zebra : COLORS.white } };
      cell.alignment = { vertical: 'middle', horizontal: colNum === 2 || colNum === 3 ? 'left' : 'center' };
    });
    const pctCell = row.getCell(6);
    const st = getScoreStyle(pct);
    pctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
    pctCell.font = { bold: true, color: { argb: st.text } };
    pctCell.numFmt = '0"%"';
  });

  if (submissions.length > 0) {
    const lastRow = 4 + submissions.length;
    const sumRow = sheet.getRow(lastRow + 1);
    sumRow.getCell(2).value = 'RATA-RATA';
    sumRow.getCell(4).value = { formula: `IFERROR(AVERAGE(D5:D${lastRow}),0)` };
    sumRow.getCell(4).numFmt = '0.0';
    sumRow.getCell(6).value = { formula: `IFERROR(AVERAGE(F5:F${lastRow}),0)` };
    sumRow.getCell(6).numFmt = '0.0"%"';
    sumRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
      if (colNum > headers.length) return;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.totalBg } };
      cell.font = { bold: true, color: { argb: COLORS.textDark } };
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'middle', horizontal: colNum === 2 ? 'left' : 'center' };
    });
  }

  sheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: 4 + submissions.length, column: headers.length }
  };
  autoFitColumns(sheet, 10, 34);

  // Sheet 2: Pivot Jawaban Per Soal (Student × Question matrix)
  const maxQuestions = submissions.reduce((m, s) => Math.max(m, s.answers.length), 0);
  if (maxQuestions > 0) {
    const pivotSheet = workbook.addWorksheet('Pivot Jawaban', {
      views: [{ state: 'frozen', ySplit: 4, xSplit: 1 }]
    });
    const pHeaders = [
      'Nama Mahasiswa',
      ...Array.from({ length: maxQuestions }, (_, i) => `Q${i + 1}`),
      'Total Benar',
      'Akurasi (%)'
    ];
    addBanner(pivotSheet, `MATRIKS PIVOT JAWABAN — ${quizTitle.toUpperCase()}`, 'Hijau (✓) = Benar  •  Merah (✗) = Salah', pHeaders.length);
    pivotSheet.getRow(3).height = 8;
    const pHRow = pivotSheet.getRow(4);
    pHRow.values = pHeaders;
    styleHeaderRow(pHRow, COLORS.indigo);

    submissions.forEach((sub, idx) => {
      const row = pivotSheet.getRow(5 + idx);
      const correctCount = sub.answers.filter((a) => a.is_correct).length;
      const pct = sub.answers.length > 0 ? Math.round((correctCount / sub.answers.length) * 100) : 0;
      row.values = [
        sub.profiles.full_name || '',
        ...Array.from({ length: maxQuestions }, (_, qIdx) => {
          const ans = sub.answers[qIdx];
          if (!ans) return '-';
          return ans.is_correct ? '✓' : `✗ (${ans.student_answer || '-'})`;
        }),
        correctCount,
        pct
      ];
      row.height = 20;
      row.getCell(1).border = THIN_BORDER;
      row.getCell(1).font = { size: 10, bold: true };
      row.getCell(1).alignment = { vertical: 'middle', horizontal: 'left' };

      sub.answers.forEach((ans, qIdx) => {
        const cell = row.getCell(2 + qIdx);
        cell.border = THIN_BORDER;
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: ans.is_correct ? COLORS.greenBg : COLORS.redBg }
        };
        cell.font = {
          bold: true,
          color: { argb: ans.is_correct ? COLORS.greenText : COLORS.redText }
        };
      });

      const totalCell = row.getCell(2 + maxQuestions);
      totalCell.border = THIN_BORDER;
      totalCell.alignment = { vertical: 'middle', horizontal: 'center' };
      totalCell.font = { bold: true };

      const accCell = row.getCell(3 + maxQuestions);
      const st = getScoreStyle(pct);
      accCell.border = THIN_BORDER;
      accCell.alignment = { vertical: 'middle', horizontal: 'center' };
      accCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
      accCell.font = { bold: true, color: { argb: st.text } };
      accCell.numFmt = '0"%"';
    });

    autoFitColumns(pivotSheet, 10, 30);
  }

  const dateStamp = new Date().toISOString().split('T')[0];
  await downloadWorkbook(workbook, `Quiz_Pivot_${sanitizeFilename(quizTitle)}_${dateStamp}.xlsx`);
}

/* ============================================================================
 * 3. ASSIGNMENTS WORKBOOK
 * ============================================================================ */

export async function exportAssignmentsWorkbook(params: {
  jobsheetName: string;
  rows: Array<{
    name: string;
    email: string;
    nim: string;
    fileName: string;
    uploadedAt: string;
    grade: number | null;
    feedback: string;
    gradedAt: string;
  }>;
}) {
  const { jobsheetName, rows } = params;
  const workbook = await createWorkbook(`Assignments - ${jobsheetName}`);
  const sheet = workbook.addWorksheet('Rekap Tugas', {
    views: [{ state: 'frozen', ySplit: 4 }]
  });
  const headers = ['No', 'Nama Mahasiswa', 'Email', 'NIM', 'Nama File', 'Tanggal Upload', 'Nilai (%)', 'Feedback', 'Tanggal Nilai'];
  addBanner(sheet, `REKAP PENGUMPULAN TUGAS — ${jobsheetName.toUpperCase()}`, `Total Berkas: ${rows.length}`, headers.length);
  sheet.getRow(3).height = 8;
  const hRow = sheet.getRow(4);
  hRow.values = headers;
  styleHeaderRow(hRow, COLORS.navy);

  rows.forEach((r, idx) => {
    const row = sheet.getRow(5 + idx);
    row.values = [
      idx + 1,
      r.name,
      r.email,
      r.nim,
      r.fileName,
      r.uploadedAt,
      r.grade !== null ? r.grade : 'Belum Dinilai',
      r.feedback,
      r.gradedAt
    ];
    row.height = 20;
    row.eachCell({ includeEmpty: true }, (cell, colNum) => {
      if (colNum > headers.length) return;
      cell.border = THIN_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 1 ? COLORS.zebra : COLORS.white } };
      cell.alignment = { vertical: 'middle', horizontal: colNum === 2 || colNum === 3 || colNum === 5 || colNum === 8 ? 'left' : 'center', wrapText: colNum === 8 };
    });
    const gradeCell = row.getCell(7);
    if (typeof r.grade === 'number') {
      const st = getScoreStyle(r.grade);
      gradeCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
      gradeCell.font = { bold: true, color: { argb: st.text } };
      gradeCell.numFmt = '0"%"';
    } else {
      gradeCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.amberBg } };
      gradeCell.font = { bold: true, size: 9, color: { argb: COLORS.amberText } };
    }
  });

  sheet.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: 4 + rows.length, column: headers.length }
  };
  autoFitColumns(sheet, 12, 38);

  const dateStamp = new Date().toISOString().split('T')[0];
  await downloadWorkbook(workbook, `Assignments_${sanitizeFilename(jobsheetName)}_${dateStamp}.xlsx`);
}
