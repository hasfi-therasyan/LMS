'use client';

import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  ScatterChart,
  Scatter,
  ZAxis,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  Cell
} from 'recharts';
import { exportGradesWorkbook } from '@/lib/excelExport';
import toast from 'react-hot-toast';

export interface StudentGradeRecord {
  id: string;
  name: string;
  email: string;
  quizSubmissions: any[];
  assignments: any[];
  quizScores: Array<{
    score: number;
    quizTitle: string;
    date: string;
    dateValue: number;
    durationMinutes: number | null;
  }>;
  assignmentScores: Array<{
    score: number;
    assignmentName: string;
    date: string;
    dateValue: number;
  }>;
  allScores: Array<{
    score: number;
    date: string;
    dateValue: number;
    quizTitle?: string;
    assignmentName?: string;
  }>;
  averageScore: number;
  totalQuizzes: number;
  totalAssignments: number;
}

interface SubmissionBehaviorDetail {
  id: string;
  quizTitle: string;
  score: number;
  totalPoints: number;
  percentage: number;
  correctCount: number;
  incorrectCount: number;
  totalQuestions: number;
  durationMinutes: number | null;
  secondsPerQuestion: number | null;
  medianDuration: number | null;
  fairFastThreshold: number;
  isTooFast: boolean;
  tabViolations: number;
  autoSubmitted: boolean;
  violationLogs: Array<{ timestamp: string; reason: string }>;
  aiChatCount: number;
  submittedAt: string;
}

interface EnrichedStudent extends StudentGradeRecord {
  rank: number;
  quizAvg: number;
  assignmentAvg: number;
  aiChatCount: number;
  incorrectCount: number;
  totalQuestions: number;
  avgDurationMinutes: number | null;
  minDurationMinutes: number | null;
  violationCount: number;
  autoSubmitCount: number;
  fastSuspiciousCount: number;
  needsReviewCount: number;
  aiStatus: 'done' | 'pending' | 'perfect' | 'none';
  riskLevel: 'high' | 'medium' | 'normal';
  riskReasons: string[];
  submissionDetails: SubmissionBehaviorDetail[];
  gradeLetter: string;
}

type GradesTab = 'overview' | 'ranking' | 'behavior' | 'students';
type TrendChartMode = 'line' | 'area' | 'bar';
type FilterMode = 'all' | 'risk' | 'ai_done' | 'ai_pending' | 'top';
type SortMode = 'rank' | 'lowest' | 'name' | 'quizzes' | 'fastest';

const PASSING_SCORE = 70;

const DIST_COLORS = ['#ef4444', '#f59e0b', '#3b82f6', '#10b981'];
const PIE_COLORS = ['#10b981', '#f59e0b', '#6366f1', '#94a3b8'];

function getMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
  }
  return Math.round(sorted[mid] * 10) / 10;
}

interface QuizFairnessMeta {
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

function getGradeLetter(score: number): string {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'E';
}

function getScoreBadgeClass(score: number): string {
  if (score >= 85) return 'bg-emerald-100 text-emerald-700';
  if (score >= 70) return 'bg-blue-100 text-blue-700';
  if (score >= 50) return 'bg-amber-100 text-amber-700';
  return 'bg-red-100 text-red-700';
}

function getDurationMinutes(submission: any): number | null {
  if (!submission?.started_at || !submission?.submitted_at) return null;
  const diffMs = new Date(submission.submitted_at).getTime() - new Date(submission.started_at).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return null;
  return Math.max(0, Math.round((diffMs / 60000) * 10) / 10);
}

export default function GradesAnalyticsPanel({
  studentGrades,
  onSelectStudent
}: {
  studentGrades: StudentGradeRecord[];
  onSelectStudent: (student: { id: string; name: string; email: string }) => void;
}) {
  const [activeTab, setActiveTab] = useState<GradesTab>('overview');
  const [selectedQuizId, setSelectedQuizId] = useState<string>('all');
  const [trendMode, setTrendMode] = useState<TrendChartMode>('area');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [sortMode, setSortMode] = useState<SortMode>('rank');

  // 1. Compute fair per-quiz baseline statistics independently for EACH quiz
  const quizMetaMap = useMemo<Map<string, QuizFairnessMeta>>(() => {
    const grouped = new Map<string, {
      quizId: string;
      title: string;
      className: string;
      subs: any[];
    }>();

    studentGrades.forEach((s) => {
      (s.quizSubmissions || []).forEach((sub: any) => {
        const qId = sub.quiz_id || sub.quizzes?.id || 'unknown';
        let existing = grouped.get(qId);
        if (!existing) {
          existing = {
            quizId: qId,
            title: sub.quizzes?.title || 'Quiz',
            className: sub.quizzes?.classes?.name || sub.quizzes?.classes?.code || '',
            subs: []
          };
          grouped.set(qId, existing);
        }
        existing.subs.push(sub);
      });
    });

    const result = new Map<string, QuizFairnessMeta>();

    grouped.forEach((entry) => {
      const durations = entry.subs
        .map(getDurationMinutes)
        .filter((d): d is number => d !== null);
      const medianDuration = getMedian(durations);
      const questionCount = entry.subs.reduce(
        (max, sub) => Math.max(max, Number(sub.total_questions) || 0),
        0
      );
      const baseMinMinutes = Math.max(0.5, Math.round(questionCount * 0.25 * 10) / 10);
      const fairFastThreshold =
        medianDuration !== null && durations.length >= 3
          ? Math.round(Math.min(medianDuration * 0.35, Math.max(baseMinMinutes * 2, 2.5)) * 10) / 10
          : baseMinMinutes;

      let scoreSum = 0;
      let flaggedCount = 0;

      entry.subs.forEach((sub) => {
        const pct = sub.total_points > 0 ? Math.round((sub.score / sub.total_points) * 100) : 0;
        scoreSum += pct;
        const dur = getDurationMinutes(sub);
        const viol = Number(sub.tab_violations ?? sub.violation_count) || 0;
        if (viol > 0 || (dur !== null && dur < fairFastThreshold && pct >= 70)) {
          flaggedCount += 1;
        }
      });

      result.set(entry.quizId, {
        quizId: entry.quizId,
        title: entry.title,
        className: entry.className,
        submissionCount: entry.subs.length,
        questionCount,
        medianDuration,
        fairFastThreshold,
        avgScore: entry.subs.length > 0 ? Math.round(scoreSum / entry.subs.length) : 0,
        flaggedCount
      });
    });

    return result;
  }, [studentGrades]);

  const quizList = useMemo<QuizFairnessMeta[]>(
    () => Array.from(quizMetaMap.values()).sort((a, b) => a.title.localeCompare(b.title)),
    [quizMetaMap]
  );

  const selectedQuizMeta = selectedQuizId === 'all' ? null : quizMetaMap.get(selectedQuizId) || null;

  // 2. Scope submissions & evaluate fairness PER QUIZ (ONLY students who actually submitted quiz)
  const enrichedStudents = useMemo<EnrichedStudent[]>(() => {
    const participants = studentGrades.filter((s) => {
      if (selectedQuizId === 'all') {
        return (s.quizSubmissions || []).length > 0;
      }
      return (s.quizSubmissions || []).some(
        (sub: any) => (sub.quiz_id || sub.quizzes?.id) === selectedQuizId
      );
    });

    const mapped = participants.map((s) => {
      const scopedQuizSubs =
        selectedQuizId === 'all'
          ? s.quizSubmissions
          : s.quizSubmissions.filter((sub: any) => (sub.quiz_id || sub.quizzes?.id) === selectedQuizId);

      const scopedQuizScores = scopedQuizSubs.map((sub: any) => ({
        score: sub.total_points > 0 ? Math.round((sub.score / sub.total_points) * 100) : 0,
        quizTitle: sub.quizzes?.title || 'Quiz',
        date: new Date(sub.submitted_at).toLocaleDateString('id-ID', { month: 'short', day: 'numeric' }),
        dateValue: new Date(sub.submitted_at).getTime(),
        durationMinutes: getDurationMinutes(sub)
      }));

      const scopedAssignments = selectedQuizId === 'all' ? s.assignments : [];
      const scopedAssignmentScores = selectedQuizId === 'all' ? s.assignmentScores : [];
      const scopedAllScores = [...scopedQuizScores, ...scopedAssignmentScores].sort(
        (a, b) => a.dateValue - b.dateValue
      );

      const quizAvg =
        scopedQuizScores.length > 0
          ? Math.round(scopedQuizScores.reduce((acc, q) => acc + q.score, 0) / scopedQuizScores.length)
          : 0;
      const assignmentAvg =
        scopedAssignmentScores.length > 0
          ? Math.round(scopedAssignmentScores.reduce((acc, a) => acc + a.score, 0) / scopedAssignmentScores.length)
          : 0;
      const averageScore =
        scopedAllScores.length > 0
          ? Math.round(scopedAllScores.reduce((acc, item) => acc + item.score, 0) / scopedAllScores.length)
          : 0;

      const aiChatCount = scopedQuizSubs.reduce((acc, sub) => acc + (Number(sub.ai_chat_count) || 0), 0);
      const incorrectCount = scopedQuizSubs.reduce((acc, sub) => {
        if (typeof sub.incorrect_count === 'number') return acc + sub.incorrect_count;
        return acc + (sub.score < sub.total_points ? 1 : 0);
      }, 0);
      const totalQuestions = scopedQuizSubs.reduce((acc, sub) => acc + (Number(sub.total_questions) || 0), 0);
      const violationCount = scopedQuizSubs.reduce(
        (acc, sub) => acc + (Number(sub.tab_violations ?? sub.violation_count) || 0),
        0
      );

      const durations = scopedQuizSubs
        .map(getDurationMinutes)
        .filter((d): d is number => d !== null);
      const avgDurationMinutes =
        durations.length > 0
          ? Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 10) / 10
          : null;
      const minDurationMinutes = durations.length > 0 ? Math.min(...durations) : null;

      let fastSuspiciousCount = 0;
      let autoSubmitCount = 0;
      const riskReasons: string[] = [];
      const submissionDetails: SubmissionBehaviorDetail[] = [];
      let riskLevel: EnrichedStudent['riskLevel'] = 'normal';

      // Fair per-quiz anomaly evaluation (each submission compared ONLY to its own quiz baseline)
      scopedQuizSubs.forEach((sub: any) => {
        const qId = sub.quiz_id || sub.quizzes?.id || 'unknown';
        const qMeta = quizMetaMap.get(qId);
        const qTitle = qMeta?.title || sub.quizzes?.title || 'Quiz';
        const dur = getDurationMinutes(sub);
        const pct = sub.total_points > 0 ? Math.round((sub.score / sub.total_points) * 100) : 0;
        const viol = Number(sub.tab_violations ?? sub.violation_count) || 0;
        const autoSub = Boolean(sub.auto_submitted);
        const logs = Array.isArray(sub.violation_logs) ? sub.violation_logs : [];
        const threshold = qMeta?.fairFastThreshold ?? 0.5;
        const qCount = Number(sub.total_questions) || qMeta?.questionCount || 0;
        const cCount = Number(sub.correct_count) || 0;
        const iCount = typeof sub.incorrect_count === 'number'
          ? sub.incorrect_count
          : (sub.score < sub.total_points ? 1 : 0);
        const secPerQ = dur !== null && qCount > 0 ? Math.round((dur * 60) / qCount) : null;
        const isTooFast = dur !== null && dur < threshold && pct >= 70;

        if (autoSub) autoSubmitCount += 1;

        submissionDetails.push({
          id: sub.id,
          quizTitle: qTitle,
          score: sub.score,
          totalPoints: sub.total_points,
          percentage: pct,
          correctCount: cCount,
          incorrectCount: iCount,
          totalQuestions: qCount,
          durationMinutes: dur,
          secondsPerQuestion: secPerQ,
          medianDuration: qMeta?.medianDuration ?? null,
          fairFastThreshold: threshold,
          isTooFast,
          tabViolations: viol,
          autoSubmitted: autoSub,
          violationLogs: logs,
          aiChatCount: Number(sub.ai_chat_count) || 0,
          submittedAt: sub.submitted_at
        });

        if (viol > 0) {
          riskReasons.push(
            `[${qTitle}] Keluar tab/jendela sebanyak ${viol}x${autoSub ? ' (Auto-Submit otomatis)' : ''}`
          );
          riskLevel = 'high';
        } else if (autoSub) {
          riskReasons.push(`[${qTitle}] Quiz terkumpul otomatis (batas waktu / pelanggaran)`);
          if (riskLevel === 'normal') riskLevel = 'medium';
        }
        if (isTooFast) {
          fastSuspiciousCount += 1;
          const medianText =
            qMeta?.medianDuration !== null && qMeta?.medianDuration !== undefined
              ? `, median kelas ${qMeta.medianDuration} mnt`
              : '';
          const paceText = secPerQ !== null ? ` (~${secPerQ} dtk/soal)` : '';
          riskReasons.push(
            `[${qTitle}] Selesai ${dur} mnt${paceText} — di bawah batas wajar ${threshold} mnt${medianText} dengan skor ${pct}%`
          );
          riskLevel = 'high';
        }
      });

      const needsReviewCount = Math.max(0, incorrectCount - aiChatCount);

      let aiStatus: EnrichedStudent['aiStatus'] = 'none';
      if (scopedQuizSubs.length === 0) {
        aiStatus = 'none';
      } else if (incorrectCount === 0) {
        aiStatus = 'perfect';
      } else if (aiChatCount > 0) {
        aiStatus = 'done';
      } else {
        aiStatus = 'pending';
      }

      if (scopedQuizSubs.length > 0 && averageScore < 50) {
        riskReasons.push(`Rata-rata nilai sangat rendah (${averageScore}%)`);
        if (riskLevel === 'normal') riskLevel = 'medium';
      } else if (scopedQuizSubs.length > 0 && averageScore < PASSING_SCORE) {
        riskReasons.push(`Di bawah KKM (${averageScore}% < ${PASSING_SCORE}%)`);
        if (riskLevel === 'normal') riskLevel = 'medium';
      }
      if (aiStatus === 'pending') {
        riskReasons.push(`Belum berdiskusi dengan AI (${incorrectCount} soal salah)`);
        if (riskLevel === 'normal') riskLevel = 'medium';
      }

      return {
        ...s,
        quizSubmissions: scopedQuizSubs,
        assignments: scopedAssignments,
        quizScores: scopedQuizScores,
        assignmentScores: scopedAssignmentScores,
        allScores: scopedAllScores,
        averageScore,
        totalQuizzes: scopedQuizSubs.length,
        totalAssignments: scopedAssignmentScores.length,
        rank: 0,
        quizAvg,
        assignmentAvg,
        aiChatCount,
        incorrectCount,
        totalQuestions,
        avgDurationMinutes,
        minDurationMinutes,
        violationCount,
        autoSubmitCount,
        fastSuspiciousCount,
        needsReviewCount,
        aiStatus,
        riskLevel,
        riskReasons,
        submissionDetails,
        gradeLetter: getGradeLetter(averageScore)
      };
    });

    // When inspecting a single quiz, keep students who submitted that quiz first
    const sortedForRank = [...mapped].sort((a, b) => {
      if (selectedQuizId !== 'all') {
        if ((b.totalQuizzes > 0 ? 1 : 0) !== (a.totalQuizzes > 0 ? 1 : 0)) {
          return (b.totalQuizzes > 0 ? 1 : 0) - (a.totalQuizzes > 0 ? 1 : 0);
        }
      }
      if (b.averageScore !== a.averageScore) return b.averageScore - a.averageScore;
      if (b.totalQuizzes !== a.totalQuizzes) return b.totalQuizzes - a.totalQuizzes;
      return b.aiChatCount - a.aiChatCount;
    });

    const rankMap = new Map<string, number>();
    sortedForRank.forEach((student, idx) => {
      rankMap.set(student.id, idx + 1);
    });

    return mapped
      .map((s) => ({ ...s, rank: rankMap.get(s.id) || 0 }))
      .sort((a, b) => a.rank - b.rank);
  }, [studentGrades, selectedQuizId, quizMetaMap]);

  // Overall metrics
  const metrics = useMemo(() => {
    const totalStudents = enrichedStudents.length;
    const activeStudents = enrichedStudents.filter((s) => s.totalQuizzes > 0 || s.totalAssignments > 0);
    const avgClassScore =
      totalStudents > 0
        ? Math.round(enrichedStudents.reduce((acc, s) => acc + s.averageScore, 0) / totalStudents)
        : 0;
    const passingCount = enrichedStudents.filter((s) => s.averageScore >= PASSING_SCORE).length;
    const passRate = totalStudents > 0 ? Math.round((passingCount / totalStudents) * 100) : 0;
    const aiDiscussedCount = enrichedStudents.filter((s) => s.aiStatus === 'done').length;
    const aiPendingCount = enrichedStudents.filter((s) => s.aiStatus === 'pending').length;
    const flaggedCount = enrichedStudents.filter((s) => s.riskLevel === 'high').length;
    const attentionCount = enrichedStudents.filter((s) => s.riskLevel !== 'normal').length;

    const allQuizSubs = enrichedStudents.flatMap((s) => s.quizSubmissions || []);
    const durations = allQuizSubs.map(getDurationMinutes).filter((d): d is number => d !== null);
    const avgDuration =
      durations.length > 0
        ? Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 10) / 10
        : null;
    const minDuration = durations.length > 0 ? Math.min(...durations) : null;
    const maxDuration = durations.length > 0 ? Math.max(...durations) : null;

    return {
      totalStudents,
      activeCount: activeStudents.length,
      avgClassScore,
      passingCount,
      passRate,
      aiDiscussedCount,
      aiPendingCount,
      flaggedCount,
      attentionCount,
      totalSubmissions: allQuizSubs.length,
      avgDuration,
      minDuration,
      maxDuration
    };
  }, [enrichedStudents]);

  // Chart datasets
  const scoreDistributionData = useMemo(() => {
    const buckets = [
      { range: '0-49 (D/E)', count: 0 },
      { range: '50-69 (C)', count: 0 },
      { range: '70-84 (B)', count: 0 },
      { range: '85-100 (A)', count: 0 }
    ];
    enrichedStudents.forEach((s) => {
      if (s.averageScore < 50) buckets[0].count += 1;
      else if (s.averageScore < 70) buckets[1].count += 1;
      else if (s.averageScore < 85) buckets[2].count += 1;
      else buckets[3].count += 1;
    });
    return buckets;
  }, [enrichedStudents]);

  const classTrendData = useMemo(() => {
    const byDate = new Map<string, { label: string; ts: number; sum: number; count: number }>();
    enrichedStudents.forEach((s) => {
      s.allScores.forEach((entry) => {
        const key = entry.date;
        const existing = byDate.get(key) || { label: key, ts: entry.dateValue, sum: 0, count: 0 };
        existing.sum += entry.score;
        existing.count += 1;
        byDate.set(key, existing);
      });
    });
    return Array.from(byDate.values())
      .sort((a, b) => a.ts - b.ts)
      .map((item) => ({
        date: item.label,
        average: Math.round(item.sum / item.count),
        submissions: item.count
      }));
  }, [enrichedStudents]);

  const topStudentsChartData = useMemo(() => {
    return enrichedStudents.slice(0, 10).map((s) => ({
      name: s.name.length > 14 ? `${s.name.slice(0, 14)}…` : s.name,
      Quiz: s.quizAvg,
      Tugas: s.assignmentAvg,
      'Rata-rata': s.averageScore
    }));
  }, [enrichedStudents]);

  const aiStatusPieData = useMemo(() => {
    const counts = {
      done: 0,
      pending: 0,
      perfect: 0,
      none: 0
    };
    enrichedStudents.forEach((s) => {
      counts[s.aiStatus] += 1;
    });
    return [
      { name: 'Sudah Diskusi AI', value: counts.done },
      { name: 'Belum Diskusi AI', value: counts.pending },
      { name: 'Sempurna (Tanpa Salah)', value: counts.perfect }
    ].filter((d) => d.value > 0);
  }, [enrichedStudents]);

  const scatterData = useMemo(() => {
    const normal: Array<{ duration: number; score: number; student: string; quiz: string }> = [];
    const flagged: Array<{ duration: number; score: number; student: string; quiz: string }> = [];

    enrichedStudents.forEach((s) => {
      s.quizSubmissions.forEach((sub) => {
        const dur = getDurationMinutes(sub);
        if (dur === null) return;
        const score = sub.total_points > 0 ? Math.round((sub.score / sub.total_points) * 100) : 0;
        const qId = sub.quiz_id || sub.quizzes?.id || 'unknown';
        const qMeta = quizMetaMap.get(qId);
        const threshold = qMeta?.fairFastThreshold ?? 0.5;
        const point = {
          duration: dur,
          score,
          student: s.name,
          quiz: sub.quizzes?.title || 'Quiz'
        };
        if (dur < threshold && score >= 70) {
          flagged.push(point);
        } else {
          normal.push(point);
        }
      });
    });

    return { normal, flagged };
  }, [enrichedStudents, quizMetaMap]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const list = enrichedStudents.filter((s) => {
      if (q && !s.name.toLowerCase().includes(q) && !s.email.toLowerCase().includes(q)) {
        return false;
      }
      if (filterMode === 'risk') return s.riskLevel !== 'normal';
      if (filterMode === 'ai_done') return s.aiStatus === 'done';
      if (filterMode === 'ai_pending') return s.aiStatus === 'pending';
      if (filterMode === 'top') return s.rank <= 5;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'lowest') return a.averageScore - b.averageScore;
      if (sortMode === 'name') return a.name.localeCompare(b.name);
      if (sortMode === 'quizzes') return b.totalQuizzes - a.totalQuizzes;
      if (sortMode === 'fastest') {
        if (a.avgDurationMinutes === null && b.avgDurationMinutes === null) return 0;
        if (a.avgDurationMinutes === null) return 1;
        if (b.avgDurationMinutes === null) return -1;
        return a.avgDurationMinutes - b.avgDurationMinutes;
      }
      return a.rank - b.rank;
    });
  }, [enrichedStudents, searchQuery, filterMode, sortMode]);

  const [exporting, setExporting] = useState(false);

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const scopeLabel = selectedQuizMeta ? selectedQuizMeta.title : 'Gabungan Semua Quiz';
      const exportQuizzes = selectedQuizMeta ? [selectedQuizMeta] : quizList;
      await exportGradesWorkbook({
        scopeLabel,
        students: enrichedStudents,
        quizzes: exportQuizzes,
        metrics: {
          totalStudents: metrics.totalStudents,
          avgClassScore: metrics.avgClassScore,
          passRate: metrics.passRate,
          aiDiscussedCount: metrics.aiDiscussedCount,
          flaggedCount: metrics.flaggedCount
        }
      });
      toast.success('File Excel Pivot (.xlsx) berhasil diekspor!');
    } catch (error) {
      console.error('Export Excel error:', error);
      toast.error('Gagal mengekspor file Excel');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Per-Quiz Grouping & Combined View Selector */}
      {quizList.length > 0 && (
        <div className="card p-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
            <div>
              <p className="text-sm font-bold text-gray-900">Filter Cakupan Analisis</p>
              <p className="text-xs text-gray-500">
                Pilih <strong>Gabungan</strong> atau pilih <strong>per quiz</strong> agar peringkat dan deteksi kecurangan dievaluasi secara adil.
              </p>
            </div>
            {selectedQuizMeta && (
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="px-2.5 py-1 bg-blue-50 text-blue-700 rounded-md font-medium">
                  Median Durasi: {selectedQuizMeta.medianDuration !== null ? `${selectedQuizMeta.medianDuration} mnt` : '—'}
                </span>
                <span className="px-2.5 py-1 bg-amber-50 text-amber-700 rounded-md font-medium">
                  Batas Adil Cepat: &lt; {selectedQuizMeta.fairFastThreshold} mnt
                </span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setSelectedQuizId('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                selectedQuizId === 'all'
                  ? 'bg-gray-900 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Gabungan (Semua Quiz)
            </button>
            {quizList.map((q) => (
              <button
                key={q.quizId}
                onClick={() => setSelectedQuizId(q.quizId)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                  selectedQuizId === q.quizId
                    ? 'bg-primary-600 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                <span>{q.title}</span>
                <span className={`px-1.5 py-0.5 rounded text-[10px] ${
                  selectedQuizId === q.quizId ? 'bg-white/20 text-white' : 'bg-white text-gray-600'
                }`}>
                  {q.submissionCount}
                </span>
                {q.flaggedCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] bg-red-500 text-white">
                    {q.flaggedCount}⚠
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Header & Navigation Bar */}
      <div className="card p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'overview', label: 'Ringkasan & Grafik' },
              { id: 'ranking', label: `Peringkat (${metrics.totalStudents})` },
              {
                id: 'behavior',
                label: `Analisis Perilaku & Peringatan${metrics.attentionCount > 0 ? ` (${metrics.attentionCount})` : ''}`
              },
              { id: 'students', label: 'Daftar Mahasiswa' }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as GradesTab)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  activeTab === tab.id
                    ? 'bg-primary-600 text-white shadow-sm'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            onClick={handleExportExcel}
            disabled={exporting}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 disabled:opacity-50 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            {exporting ? 'Menyiapkan Excel...' : 'Export Excel (.xlsx)'}
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="card p-4">
          <p className="text-xs text-gray-500">Peserta Quiz</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{metrics.totalStudents}</p>
          <p className="text-xs text-gray-500 mt-1">Sudah mengerjakan</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-gray-500">Rata-rata Kelas</p>
          <p className="text-2xl font-bold text-primary-600 mt-1">{metrics.avgClassScore}%</p>
          <p className="text-xs text-gray-500 mt-1">Grade {getGradeLetter(metrics.avgClassScore)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-gray-500">Tingkat Kelulusan</p>
          <p className="text-2xl font-bold text-emerald-600 mt-1">{metrics.passRate}%</p>
          <p className="text-xs text-gray-500 mt-1">{metrics.passingCount} ≥ {PASSING_SCORE}%</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-gray-500">Diskusi AI</p>
          <p className="text-2xl font-bold text-indigo-600 mt-1">{metrics.aiDiscussedCount}</p>
          <p className="text-xs text-amber-600 mt-1">{metrics.aiPendingCount} belum diskusi</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-gray-500">Rata-rata Durasi</p>
          <p className="text-2xl font-bold text-blue-600 mt-1">
            {metrics.avgDuration !== null ? `${metrics.avgDuration}m` : '—'}
          </p>
          <p className="text-xs text-gray-500 mt-1">
            {metrics.minDuration !== null ? `Tercepat ${metrics.minDuration}m` : 'Belum ada data'}
          </p>
        </div>
        <div className="card p-4 border-l-4 border-red-400">
          <p className="text-xs text-gray-500">Peringatan / Risiko</p>
          <p className="text-2xl font-bold text-red-600 mt-1">{metrics.flaggedCount}</p>
          <p className="text-xs text-gray-500 mt-1">{metrics.attentionCount} perlu perhatian</p>
        </div>
      </div>

      {/* TAB 1: Overview & Charts */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Trend Chart with mode switcher */}
            <div className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-base font-bold text-gray-900">Tren Rata-rata Nilai Kelas</h3>
                  <p className="text-xs text-gray-500">Perkembangan skor berdasarkan tanggal pengerjaan</p>
                </div>
                <div className="flex bg-gray-100 rounded-lg p-1 text-xs">
                  {(['line', 'area', 'bar'] as TrendChartMode[]).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => setTrendMode(mode)}
                      className={`px-2.5 py-1 rounded-md font-medium capitalize transition-colors ${
                        trendMode === mode ? 'bg-white text-primary-600 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
              {classTrendData.length > 0 ? (
                <ResponsiveContainer width="100%" height={260}>
                  {trendMode === 'line' ? (
                    <LineChart data={classTrendData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="date" fontSize={12} />
                      <YAxis domain={[0, 100]} fontSize={12} />
                      <Tooltip formatter={(value: any) => [`${value}%`, 'Rata-rata']} />
                      <Legend />
                      <Line type="monotone" dataKey="average" name="Rata-rata (%)" stroke="#2563eb" strokeWidth={2.5} dot={{ r: 4 }} />
                    </LineChart>
                  ) : trendMode === 'area' ? (
                    <AreaChart data={classTrendData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="date" fontSize={12} />
                      <YAxis domain={[0, 100]} fontSize={12} />
                      <Tooltip formatter={(value: any) => [`${value}%`, 'Rata-rata']} />
                      <Legend />
                      <Area type="monotone" dataKey="average" name="Rata-rata (%)" stroke="#2563eb" fill="#bfdbfe" strokeWidth={2} />
                    </AreaChart>
                  ) : (
                    <BarChart data={classTrendData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="date" fontSize={12} />
                      <YAxis domain={[0, 100]} fontSize={12} />
                      <Tooltip formatter={(value: any) => [`${value}%`, 'Rata-rata']} />
                      <Legend />
                      <Bar dataKey="average" name="Rata-rata (%)" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              ) : (
                <div className="h-[260px] flex items-center justify-center text-sm text-gray-400">
                  Belum ada data tren nilai.
                </div>
              )}
            </div>

            {/* Score Distribution Bar Chart */}
            <div className="card p-5">
              <h3 className="text-base font-bold text-gray-900">Distribusi Nilai Mahasiswa</h3>
              <p className="text-xs text-gray-500 mb-4">Jumlah mahasiswa per rentang nilai akhir</p>
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={scoreDistributionData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="range" fontSize={12} />
                  <YAxis allowDecimals={false} fontSize={12} />
                  <Tooltip formatter={(value: any) => [`${value} mahasiswa`, 'Jumlah']} />
                  <Bar dataKey="count" name="Jumlah Mahasiswa" radius={[6, 6, 0, 0]}>
                    {scoreDistributionData.map((_, index) => (
                      <Cell key={index} fill={DIST_COLORS[index % DIST_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Top 10 Comparison */}
            <div className="card p-5">
              <h3 className="text-base font-bold text-gray-900">Perbandingan Top 10 Mahasiswa</h3>
              <p className="text-xs text-gray-500 mb-4">Perbandingan skor rata-rata Quiz vs Tugas</p>
              {topStudentsChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={topStudentsChartData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" fontSize={11} angle={-20} textAnchor="end" height={55} />
                    <YAxis domain={[0, 100]} fontSize={12} />
                    <Tooltip formatter={(value: any) => `${value}%`} />
                    <Legend />
                    <Bar dataKey="Quiz" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Tugas" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[280px] flex items-center justify-center text-sm text-gray-400">
                  Belum ada data mahasiswa.
                </div>
              )}
            </div>

            {/* AI Discussion Pie Chart */}
            <div className="card p-5">
              <h3 className="text-base font-bold text-gray-900">Partisipasi Diskusi AI Tutor</h3>
              <p className="text-xs text-gray-500 mb-4">Status tindak lanjut mahasiswa terhadap soal yang salah</p>
              {aiStatusPieData.length > 0 ? (
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart>
                    <Pie
                      data={aiStatusPieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={92}
                      paddingAngle={3}
                      label={(entry: any) => `${entry.name}: ${entry.value}`}
                    >
                      {aiStatusPieData.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value: any) => [`${value} mahasiswa`, 'Jumlah']} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-[280px] flex items-center justify-center text-sm text-gray-400">
                  Belum ada data partisipasi AI.
                </div>
              )}
            </div>
          </div>

          {/* Per-Quiz Summary Comparison (only in Combined view) */}
          {selectedQuizId === 'all' && quizList.length > 0 && (
            <div className="card p-5">
              <div className="mb-4">
                <h3 className="text-base font-bold text-gray-900">Perbandingan Per Quiz (Rata-rata &amp; Peringatan)</h3>
                <p className="text-xs text-gray-500">
                  Klik salah satu quiz di bagian atas untuk melihat detail analitik dan standar kewajaran per quiz.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
                {quizList.map((q) => (
                  <div
                    key={q.quizId}
                    onClick={() => setSelectedQuizId(q.quizId)}
                    className="p-3.5 rounded-lg border border-gray-200 hover:border-primary-400 hover:bg-primary-50/30 cursor-pointer transition-all"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm text-gray-900">{q.title}</p>
                        <p className="text-[11px] text-gray-500">{q.className || 'Quiz'}</p>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-xs font-bold ${getScoreBadgeClass(q.avgScore)}`}>
                        {q.avgScore}%
                      </span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-600">
                      <span>{q.submissionCount} submisi</span>
                      <span>Median: {q.medianDuration !== null ? `${q.medianDuration}m` : '—'}</span>
                      <span>Batas cepat: &lt;{q.fairFastThreshold}m</span>
                      {q.flaggedCount > 0 && (
                        <span className="text-red-600 font-semibold">{q.flaggedCount} peringatan</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={quizList.map((q) => ({ name: q.title.length > 16 ? `${q.title.slice(0, 16)}…` : q.title, 'Rata-rata (%)': q.avgScore, Submisi: q.submissionCount }))}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" fontSize={11} />
                  <YAxis fontSize={12} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="Rata-rata (%)" fill="#2563eb" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Scatter Chart: Duration vs Score anomaly check */}
          {(scatterData.normal.length > 0 || scatterData.flagged.length > 0) && (
            <div className="card p-5">
              <div className="mb-4">
                <h3 className="text-base font-bold text-gray-900">Analisis Durasi vs Skor Quiz (Deteksi Anomali Adil Per Quiz)</h3>
                <p className="text-xs text-gray-500">
                  Titik merah dibandingkan terhadap <strong>batas kewajaran masing-masing quiz</strong> (jumlah soal &amp; median durasi kelas), bukan disamaratakan.
                </p>
              </div>
              <ResponsiveContainer width="100%" height={270}>
                <ScatterChart>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis type="number" dataKey="duration" name="Durasi" unit=" mnt" fontSize={12} />
                  <YAxis type="number" dataKey="score" name="Skor" unit="%" domain={[0, 100]} fontSize={12} />
                  <ZAxis range={[60, 100]} />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3' }}
                    formatter={(val: any, name: any) => (name === 'Durasi' ? `${val} menit` : `${val}%`)}
                    labelFormatter={() => ''}
                  />
                  <Legend />
                  <Scatter name="Normal" data={scatterData.normal} fill="#3b82f6" />
                  <Scatter name="Terlalu Cepat (Periksa)" data={scatterData.flagged} fill="#ef4444" />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Leaderboard / Ranking */}
      {activeTab === 'ranking' && (
        <div className="card p-5">
          <div className="mb-4">
            <h3 className="text-lg font-bold text-gray-900">Peringkat Mahasiswa</h3>
            <p className="text-xs text-gray-500">
              Diurutkan berdasarkan rata-rata nilai akhir, jumlah quiz, dan keaktifan diskusi dengan AI Tutor.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-gray-600 bg-gray-50">
                  <th className="py-3 px-3">Peringkat</th>
                  <th className="py-3 px-3">Mahasiswa</th>
                  <th className="py-3 px-3 text-center">Quiz</th>
                  <th className="py-3 px-3 text-center">Tugas</th>
                  <th className="py-3 px-3 text-center">Rata-rata</th>
                  <th className="py-3 px-3 text-center">Grade</th>
                  <th className="py-3 px-3 text-center">Diskusi AI</th>
                  <th className="py-3 px-3 text-center">Durasi Avg</th>
                  <th className="py-3 px-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody>
                {enrichedStudents.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => onSelectStudent({ id: s.id, name: s.name, email: s.email })}
                    className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-3 font-bold">
                      {s.rank === 1 ? '🥇 #1' : s.rank === 2 ? '🥈 #2' : s.rank === 3 ? '🥉 #3' : `#${s.rank}`}
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-semibold text-gray-900">{s.name}</p>
                      <p className="text-xs text-gray-500">{s.email}</p>
                    </td>
                    <td className="py-3 px-3 text-center">{s.totalQuizzes} ({s.quizAvg}%)</td>
                    <td className="py-3 px-3 text-center">{s.totalAssignments} ({s.assignmentAvg}%)</td>
                    <td className="py-3 px-3 text-center">
                      <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${getScoreBadgeClass(s.averageScore)}`}>
                        {s.averageScore}%
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-bold text-gray-800">{s.gradeLetter}</td>
                    <td className="py-3 px-3 text-center">
                      {s.aiStatus === 'done' && (
                        <span className="px-2 py-1 bg-indigo-100 text-indigo-700 rounded text-xs font-medium">
                          Sudah ({s.aiChatCount})
                        </span>
                      )}
                      {s.aiStatus === 'pending' && (
                        <span className="px-2 py-1 bg-amber-100 text-amber-700 rounded text-xs font-medium">
                          Belum ({s.incorrectCount} salah)
                        </span>
                      )}
                      {s.aiStatus === 'perfect' && (
                        <span className="px-2 py-1 bg-emerald-100 text-emerald-700 rounded text-xs font-medium">
                          Sempurna
                        </span>
                      )}
                      {s.aiStatus === 'none' && <span className="text-xs text-gray-400">—</span>}
                    </td>
                    <td className="py-3 px-3 text-center text-xs text-gray-700">
                      {s.avgDurationMinutes !== null ? `${s.avgDurationMinutes} mnt` : '—'}
                    </td>
                    <td className="py-3 px-3 text-center">
                      {s.riskLevel === 'high' ? (
                        <span className="px-2 py-1 bg-red-100 text-red-700 rounded text-xs font-semibold">
                          Peringatan
                        </span>
                      ) : s.riskLevel === 'medium' ? (
                        <span className="px-2 py-1 bg-amber-100 text-amber-700 rounded text-xs font-semibold">
                          Perhatian
                        </span>
                      ) : (
                        <span className="px-2 py-1 bg-emerald-100 text-emerald-700 rounded text-xs font-semibold">
                          Normal
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Behavior Analysis & Alerts */}
      {activeTab === 'behavior' && (
        <div className="space-y-6">
          {/* Clear Explanation Box for Fairness Threshold */}
          <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 space-y-1.5">
            <p className="font-bold text-sm text-blue-950">Cara Sistem Menilai Kewajaran &amp; Peringatan Per Quiz</p>
            <p>
              <strong>Apa itu &ldquo;Batas Adil Cepat&rdquo;?</strong> Batas waktu minimum yang dianggap wajar untuk menyelesaikan <em>satu quiz tertentu</em> (bukan disamaratakan antar quiz):
            </p>
            <ul className="list-disc list-inside space-y-0.5 pl-1">
              <li>
                <strong>Standar dasar soal:</strong> minimal <strong>15 detik per soal</strong> (minimal 0,5 menit total).
              </li>
              <li>
                <strong>Standar pembanding kelas:</strong> jika sudah ada <strong>≥ 3 mahasiswa</strong> dengan data durasi pada quiz tersebut, sistem membandingkan dengan <strong>35% dari median durasi kelas</strong> (nilai tengah kelas pada quiz yang sama).
              </li>
              <li>
                <strong>Peringatan keluar tab/jendela:</strong> setiap kali mahasiswa pindah tab, meminimalkan browser, atau membuka jendela lain saat quiz aktif, kejadian + waktunya (WIB) dicatat otomatis dan tampil pada rincian di bawah.
              </li>
            </ul>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="card p-4 border-l-4 border-red-500">
              <p className="text-xs font-semibold text-red-600 uppercase">Risiko Tinggi / Indikasi Curiga</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">{metrics.flaggedCount}</p>
              <p className="text-xs text-gray-500 mt-1">
                Keluar tab/jendela saat quiz atau selesai terlalu cepat dengan skor ≥ 70%.
              </p>
            </div>
            <div className="card p-4 border-l-4 border-amber-500">
              <p className="text-xs font-semibold text-amber-600 uppercase">Belum Diskusi AI Tutor</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">{metrics.aiPendingCount}</p>
              <p className="text-xs text-gray-500 mt-1">
                Mahasiswa yang punya jawaban salah namun belum melakukan diskusi dengan AI.
              </p>
            </div>
            <div className="card p-4 border-l-4 border-blue-500">
              <p className="text-xs font-semibold text-blue-600 uppercase">Di Bawah KKM (&lt; {PASSING_SCORE}%)</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">
                {enrichedStudents.filter((s) => s.totalQuizzes > 0 && s.averageScore < PASSING_SCORE).length}
              </p>
              <p className="text-xs text-gray-500 mt-1">
                Perlu pendampingan tambahan atau review materi oleh dosen.
              </p>
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-lg font-bold text-gray-900 mb-3">Rincian Peringatan &amp; Analisis Perilaku Per Quiz</h3>
            {enrichedStudents.filter((s) => s.riskLevel !== 'normal').length === 0 ? (
              <div className="text-center py-8 text-sm text-emerald-700 bg-emerald-50 rounded-lg">
                Tidak ada peringatan perilaku atau indikasi kecurangan terdeteksi saat ini.
              </div>
            ) : (
              <div className="space-y-4">
                {enrichedStudents
                  .filter((s) => s.riskLevel !== 'normal')
                  .sort((a, b) => {
                    const weight = { high: 0, medium: 1, normal: 2 };
                    return weight[a.riskLevel] - weight[b.riskLevel] || a.rank - b.rank;
                  })
                  .map((s) => (
                    <div
                      key={s.id}
                      className={`p-4 rounded-xl border transition-colors ${
                        s.riskLevel === 'high'
                          ? 'bg-red-50/70 border-red-200'
                          : 'bg-amber-50/70 border-amber-200'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 pb-3 border-b border-black/10">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-gray-900">{s.name}</span>
                            <span className={`px-2 py-0.5 rounded text-xs font-semibold ${
                              s.riskLevel === 'high' ? 'bg-red-200 text-red-800' : 'bg-amber-200 text-amber-800'
                            }`}>
                              {s.riskLevel === 'high' ? 'Peringatan Tinggi' : 'Perlu Perhatian'}
                            </span>
                            {s.violationCount > 0 && (
                              <span className="px-2 py-0.5 rounded text-xs font-semibold bg-red-600 text-white">
                                Keluar Tab: {s.violationCount}x
                              </span>
                            )}
                            {s.autoSubmitCount > 0 && (
                              <span className="px-2 py-0.5 rounded text-xs font-semibold bg-gray-800 text-white">
                                Auto-Submit
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-600 mt-0.5">{s.email}</p>
                        </div>
                        <div className="flex sm:flex-col items-center sm:items-end gap-2 sm:gap-0.5 shrink-0">
                          <p className="text-lg font-bold text-gray-900">{s.averageScore}% <span className="text-xs font-normal text-gray-600">(#{s.rank})</span></p>
                          <button
                            type="button"
                            onClick={() => onSelectStudent({ id: s.id, name: s.name, email: s.email })}
                            className="text-xs font-semibold text-primary-700 hover:underline"
                          >
                            Lihat Detail Jawaban →
                          </button>
                        </div>
                      </div>

                      {/* Ringkasan Alasan Peringatan */}
                      <ul className="mt-3 space-y-1 text-xs text-gray-800 list-disc list-inside">
                        {s.riskReasons.map((reason, idx) => (
                          <li key={idx}>{reason}</li>
                        ))}
                      </ul>

                      {/* Detail Per-Quiz & Log Keluar Tab */}
                      <div className="mt-3 space-y-2">
                        {s.submissionDetails.map((detail) => (
                          <div key={detail.id} className="bg-white/90 rounded-lg border border-gray-200 p-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                              <span className="font-bold text-gray-900">{detail.quizTitle}</span>
                              <span className={`px-2 py-0.5 rounded font-semibold ${getScoreBadgeClass(detail.percentage)}`}>
                                Skor {detail.score}/{detail.totalPoints} ({detail.percentage}%)
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-gray-700">
                              <span>
                                Jawaban: <strong className="text-emerald-700">{detail.correctCount} benar</strong>,{' '}
                                <strong className="text-red-700">{detail.incorrectCount} salah</strong>
                                {detail.totalQuestions > 0 ? ` (dari ${detail.totalQuestions} soal)` : ''}
                              </span>
                              <span>
                                Durasi:{' '}
                                <strong>
                                  {detail.durationMinutes !== null ? `${detail.durationMinutes} mnt` : '—'}
                                </strong>
                                {detail.secondsPerQuestion !== null ? ` (~${detail.secondsPerQuestion} dtk/soal)` : ''}
                                {detail.medianDuration !== null ? ` • Median kelas: ${detail.medianDuration} mnt` : ''}
                              </span>
                              <span>
                                Diskusi AI: <strong>{detail.aiChatCount}</strong>
                                {detail.incorrectCount > 0 && detail.aiChatCount === 0 ? ' (belum mulai)' : ''}
                              </span>
                            </div>

                            {detail.tabViolations > 0 && (
                              <div className="mt-2 p-2 rounded bg-red-50 border border-red-200">
                                <p className="font-semibold text-red-800 mb-1">
                                  Log Keluar Tab / Jendela ({detail.tabViolations} kejadian{detail.autoSubmitted ? ' — Auto-Submit' : ''}):
                                </p>
                                {detail.violationLogs.length > 0 ? (
                                  <ul className="space-y-0.5 text-red-700">
                                    {detail.violationLogs.map((log, lIdx) => (
                                      <li key={lIdx}>
                                        <span className="font-mono font-semibold">
                                          {new Date(log.timestamp).toLocaleTimeString('id-ID', {
                                            timeZone: 'Asia/Jakarta',
                                            hour: '2-digit',
                                            minute: '2-digit',
                                            second: '2-digit'
                                          })} WIB
                                        </span>{' '}
                                        — {log.reason}
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p className="text-red-700">
                                    Terdeteksi {detail.tabViolations} kali meninggalkan fokus quiz.
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Searchable & Filterable Student List */}
      {activeTab === 'students' && (
        <div className="card p-5 space-y-4">
          <div className="flex flex-col md:flex-row gap-3">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau email mahasiswa..."
              className="input-field flex-1"
            />
            <select
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as FilterMode)}
              className="input-field md:w-52"
            >
              <option value="all">Semua Mahasiswa</option>
              <option value="risk">Peringatan / Perlu Perhatian</option>
              <option value="ai_done">Sudah Diskusi AI</option>
              <option value="ai_pending">Belum Diskusi AI</option>
              <option value="top">Top 5 Peringkat</option>
            </select>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="input-field md:w-52"
            >
              <option value="rank">Urutkan: Peringkat Tertinggi</option>
              <option value="lowest">Urutkan: Nilai Terendah</option>
              <option value="name">Urutkan: Nama (A-Z)</option>
              <option value="quizzes">Urutkan: Quiz Terbanyak</option>
              <option value="fastest">Urutkan: Durasi Tercepat</option>
            </select>
          </div>

          {filteredStudents.length === 0 ? (
            <p className="text-center text-sm text-gray-500 py-8">Tidak ada mahasiswa yang cocok dengan filter.</p>
          ) : (
            <div className="space-y-3">
              {filteredStudents.map((student) => (
                <div
                  key={student.id}
                  onClick={() => onSelectStudent({ id: student.id, name: student.name, email: student.email })}
                  className="p-4 border border-gray-200 rounded-lg hover:bg-gray-50 hover:border-primary-300 cursor-pointer transition-all"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold px-2 py-0.5 bg-gray-100 text-gray-700 rounded">
                          #{student.rank}
                        </span>
                        <h4 className="font-semibold text-gray-900">{student.name}</h4>
                        {student.aiStatus === 'done' && (
                          <span className="text-xs px-2 py-0.5 bg-indigo-100 text-indigo-700 rounded font-medium">
                            Sudah Diskusi AI
                          </span>
                        )}
                        {student.aiStatus === 'pending' && (
                          <span className="text-xs px-2 py-0.5 bg-amber-100 text-amber-700 rounded font-medium">
                            Belum Diskusi AI
                          </span>
                        )}
                        {student.riskLevel === 'high' && (
                          <span className="text-xs px-2 py-0.5 bg-red-100 text-red-700 rounded font-semibold">
                            Peringatan
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-gray-600 mt-1">{student.email}</p>
                    </div>
                    <div className="flex items-center gap-5 shrink-0">
                      <div className="text-center">
                        <p className="text-xs text-gray-500">Quiz</p>
                        <p className="text-base font-bold text-primary-600">{student.totalQuizzes}</p>
                      </div>
                      <div className="text-center">
                        <p className="text-xs text-gray-500">Tugas</p>
                        <p className="text-base font-bold text-emerald-600">{student.totalAssignments}</p>
                      </div>
                      <div className="text-center">
                        <p className="text-xs text-gray-500">Rata-rata</p>
                        <p className={`text-base font-bold px-2 py-0.5 rounded ${getScoreBadgeClass(student.averageScore)}`}>
                          {student.averageScore}%
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
