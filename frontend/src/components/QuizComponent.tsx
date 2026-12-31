'use client';

/**
 * Quiz Component
 * 
 * Displays a quiz and handles submission.
 * After submission, if there are incorrect answers, it triggers the AI chatbot.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { apiClient } from '@/lib/api';
import { getSecondsUntilWIBEnd, formatCountdown } from '@/lib/quizSchedule';
import toast from 'react-hot-toast';
import AIChatbot from './AIChatbot';

const MAX_TAB_VIOLATIONS = 3;
const TAB_LOCK_HEARTBEAT_MS = 2000;
const TAB_LOCK_STALE_MS = 6000;

interface Question {
  id: string;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  option_e: string;
  points: number;
  order_index: number;
}

interface Quiz {
  id: string;
  title: string;
  description: string;
  start_time?: string | null;
  end_time?: string | null;
  questions: Question[];
  alreadySubmitted?: boolean;
  submission?: QuizSubmission;
}

interface QuizSubmission {
  id: string;
  score: number;
  total_points: number;
  submitted_at: string;
  incorrectQuestions?: Array<{
    questionId: string;
    questionText: string;
    studentAnswer: string;
    correctAnswer: string;
    questionNumber?: number;
  }>;
  answers?: Array<{
    id: string;
    student_answer: string;
    is_correct: boolean;
    points_earned: number;
    quiz_questions: {
      id: string;
      question_text: string;
      option_a: string;
      option_b: string;
      option_c: string;
      option_d: string;
      option_e?: string;
      correct_answer: string;
      points: number;
      order_index: number;
    };
  }>;
}

export default function QuizComponent({ quizId }: { quizId: string }) {
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const [submission, setSubmission] = useState<QuizSubmission | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [activeChatQuestionId, setActiveChatQuestionId] = useState<string | null>(null);
  const [quizOpenedAt, setQuizOpenedAt] = useState<string | null>(null);
  const [tabViolations, setTabViolations] = useState(0);
  const [showTabWarning, setShowTabWarning] = useState(false);
  const [lastViolationReason, setLastViolationReason] = useState<string>('');
  const [isDuplicateTab, setIsDuplicateTab] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const autoSubmitTriggeredByTimerRef = useRef(false);

  const answersRef = useRef<Record<string, string>>({});
  const quizRef = useRef<Quiz | null>(null);
  const quizOpenedAtRef = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const submittedRef = useRef(false);
  const violationCountRef = useRef(0);
  const violationLogsRef = useRef<Array<{ timestamp: string; reason: string }>>([]);
  const lastViolationAtRef = useRef(0);
  const tabIdRef = useRef<string>('');
  const enteredFullscreenRef = useRef(false);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    quizRef.current = quiz;
  }, [quiz]);

  useEffect(() => {
    quizOpenedAtRef.current = quizOpenedAt;
  }, [quizOpenedAt]);

  useEffect(() => {
    submittingRef.current = submitting;
  }, [submitting]);

  useEffect(() => {
    submittedRef.current = submitted;
  }, [submitted]);

  useEffect(() => {
    loadQuiz();
  }, [quizId]);

  const loadQuiz = async () => {
    try {
      const response = await apiClient.getQuiz(quizId);
      const quizData = response.data;
      setQuiz(quizData);
      
      if (quizData.alreadySubmitted && quizData.submission) {
        setSubmission(quizData.submission);
        setSubmitted(true);
      } else {
        setQuizOpenedAt(new Date().toISOString());
      }
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Failed to load quiz');
    } finally {
      setLoading(false);
    }
  };

  const handleAnswerChange = (questionId: string, answer: string) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: answer
    }));
  };

  const submitQuizAnswers = useCallback(async (forceAutoSubmit = false, reason: 'violation' | 'time_up' = 'violation') => {
    const currentQuiz = quizRef.current;
    if (!currentQuiz || currentQuiz.alreadySubmitted || submittingRef.current || submittedRef.current) {
      return;
    }

    const currentAnswers = answersRef.current;

    if (!forceAutoSubmit) {
      const unanswered = currentQuiz.questions.filter((q) => !currentAnswers[q.id]);
      if (unanswered.length > 0) {
        toast.error('Please answer all questions');
        return;
      }
    }

    setSubmitting(true);
    submittingRef.current = true;

    try {
      const answerArray = currentQuiz.questions
        .filter((q) => currentAnswers[q.id])
        .map((q) => ({
          questionId: q.id,
          answer: currentAnswers[q.id]
        }));

      const response = await apiClient.submitQuiz(quizId, {
        answers: answerArray,
        ...(quizOpenedAtRef.current && { startedAt: quizOpenedAtRef.current }),
        tabViolations: violationCountRef.current,
        autoSubmitted: forceAutoSubmit,
        violationLogs: violationLogsRef.current
      });
      setSubmission(response.data.submission);
      setSubmitted(true);
      submittedRef.current = true;
      setShowTabWarning(false);

      // Exit fullscreen cleanly if active after submission
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }

      if (forceAutoSubmit) {
        toast.error(
          reason === 'time_up'
            ? 'Waktu quiz telah berakhir! Jawaban Anda otomatis dikumpulkan.'
            : 'Quiz otomatis dikumpulkan karena melebihi batas pelanggaran berpindah tab/jendela.',
          { duration: 6000 }
        );
      } else {
        toast.success('Quiz submitted successfully!');
      }

      // If there are incorrect questions, show chatbot option
      if (response.data.submission.incorrectQuestions?.length > 0) {
        toast.success(
          `You got ${response.data.submission.incorrectQuestions.length} question(s) wrong. Click to discuss with AI tutor.`,
          { duration: 5000 }
        );
      }
    } catch (error: any) {
      const msg = error.response?.data?.error || error.response?.data?.message || 'Failed to submit quiz';
      toast.error(msg);
    } finally {
      setSubmitting(false);
      submittingRef.current = false;
    }
  }, [quizId]);

  const handleSubmit = async () => {
    await submitQuizAnswers(false);
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        enteredFullscreenRef.current = true;
        setIsFullscreen(true);
      } else if (document.exitFullscreen) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      toast.error('Browser tidak mengizinkan mode layar penuh secara otomatis.');
    }
  };

  // Single-tab lock & anti-tab/window switching enforcement while quiz is in progress
  const isQuizActive = Boolean(!loading && quiz && !submitted && !quiz.alreadySubmitted);

  // Live countdown timer toward admin-configured end_time (WIB).
  // Only shown and active when quiz.end_time is set by admin.
  useEffect(() => {
    if (!isQuizActive || !quiz?.end_time) {
      setRemainingSeconds(null);
      return;
    }

    autoSubmitTriggeredByTimerRef.current = false;

    const tick = () => {
      const secs = getSecondsUntilWIBEnd(quiz.start_time, quiz.end_time);
      setRemainingSeconds(secs);
      if (secs !== null && secs <= 0 && !autoSubmitTriggeredByTimerRef.current && !submittedRef.current) {
        autoSubmitTriggeredByTimerRef.current = true;
        submitQuizAnswers(true, 'time_up');
      }
    };

    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [isQuizActive, quiz?.start_time, quiz?.end_time, submitQuizAnswers]);

  useEffect(() => {
    if (!isQuizActive) return;

    if (!tabIdRef.current) {
      tabIdRef.current = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
    const tabId = tabIdRef.current;
    const lockKey = `lms_active_quiz_lock_${quizId}`;

    const checkLock = () => {
      try {
        const raw = localStorage.getItem(lockKey);
        if (!raw) return false;
        const data = JSON.parse(raw) as { tabId: string; ts: number };
        const isFresh = Date.now() - data.ts < TAB_LOCK_STALE_MS;
        return isFresh && data.tabId !== tabId;
      } catch {
        return false;
      }
    };

    const writeLock = () => {
      try {
        localStorage.setItem(lockKey, JSON.stringify({ tabId, ts: Date.now() }));
      } catch {
        // Ignore storage errors (e.g., private mode restrictions)
      }
    };

    if (checkLock()) {
      setIsDuplicateTab(true);
      return;
    }

    setIsDuplicateTab(false);
    writeLock();

    const heartbeat = window.setInterval(() => {
      if (!checkLock()) {
        writeLock();
      }
    }, TAB_LOCK_HEARTBEAT_MS);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(`lms_quiz_channel_${quizId}`);
      channel.postMessage({ type: 'CLAIM', tabId });
      channel.onmessage = (event) => {
        if (event.data?.type === 'CLAIM' && event.data?.tabId !== tabId) {
          channel?.postMessage({ type: 'ALREADY_OPEN', tabId });
        } else if (event.data?.type === 'ALREADY_OPEN' && event.data?.tabId !== tabId) {
          setIsDuplicateTab(true);
        }
      };
    }

    const recordViolation = (reason: string) => {
      if (submittedRef.current || submittingRef.current) return;
      const now = Date.now();
      if (now - lastViolationAtRef.current < 1000) return;
      lastViolationAtRef.current = now;

      const nextCount = violationCountRef.current + 1;
      violationCountRef.current = nextCount;
      violationLogsRef.current = [
        ...violationLogsRef.current,
        { timestamp: new Date().toISOString(), reason }
      ];
      setTabViolations(nextCount);
      setLastViolationReason(reason);

      if (nextCount >= MAX_TAB_VIOLATIONS) {
        submitQuizAnswers(true);
      } else {
        setShowTabWarning(true);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        recordViolation('Anda berpindah ke tab lain atau meminimalkan browser.');
      }
    };

    let blurTimer: number | null = null;
    const handleWindowBlur = () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        if (!document.hasFocus() && !submittedRef.current) {
          recordViolation('Fokus keluar dari jendela quiz (jendela/aplikasi lain terdeteksi).');
        }
      }, 150);
    };

    const handleFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active && enteredFullscreenRef.current && !submittedRef.current && !submittingRef.current) {
        recordViolation('Anda keluar dari mode layar penuh selama quiz berlangsung.');
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && ['t', 'n', 'w'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        toast.error('Tidak diperbolehkan membuka tab atau jendela baru selama quiz!');
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!submittedRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === lockKey && checkLock()) {
        recordViolation('Terdeteksi quiz dibuka di tab atau jendela browser lain.');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('storage', handleStorage);

    return () => {
      window.clearInterval(heartbeat);
      if (blurTimer) window.clearTimeout(blurTimer);
      if (channel) channel.close();
      try {
        const raw = localStorage.getItem(lockKey);
        if (raw) {
          const data = JSON.parse(raw) as { tabId: string };
          if (data.tabId === tabId) {
            localStorage.removeItem(lockKey);
          }
        }
      } catch {
        // Ignore cleanup errors
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('storage', handleStorage);
    };
  }, [isQuizActive, quizId, submitQuizAnswers]);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading quiz...</p>
        </div>
      </div>
    );
  }

  if (!quiz) {
    return (
      <div className="p-8 text-center">
        <p className="text-red-600">Quiz not found</p>
      </div>
    );
  }

  if (submitted && submission) {
    const percentage = submission.total_points > 0
      ? Math.round((submission.score / submission.total_points) * 100)
      : 0;
    const isPassing = percentage >= 70;
    const answersList = submission.answers || [];
    const totalQuestions = answersList.length > 0
      ? answersList.length
      : quiz.questions.length;
    const correctCount = answersList.length > 0
      ? answersList.filter((a: any) => Boolean(a.is_correct)).length
      : Math.max(0, totalQuestions - (submission.incorrectQuestions?.length || 0));
    const incorrectCount = answersList.length > 0
      ? answersList.filter((a: any) => !a.is_correct).length
      : (submission.incorrectQuestions?.length || 0);
    const sortedAnswers = [...answersList].sort(
      (a: any, b: any) => (a.quiz_questions?.order_index ?? 0) - (b.quiz_questions?.order_index ?? 0)
    );
    
    return (
      <div
        className="max-w-4xl mx-auto p-6 select-none"
        style={{ WebkitUserSelect: 'none', userSelect: 'none' } as React.CSSProperties}
        onContextMenu={(e) => e.preventDefault()}
        onCopy={(e) => e.preventDefault()}
        onCut={(e) => e.preventDefault()}
      >
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-2xl font-bold">Quiz Results & Summary</h2>
            <span className={`px-4 py-2 rounded-lg font-semibold ${
              isPassing 
                ? 'bg-green-100 text-green-700' 
                : percentage >= 50 
                  ? 'bg-yellow-100 text-yellow-700'
                  : 'bg-red-100 text-red-700'
            }`}>
              {percentage}%
            </span>
          </div>
          
          <div className="mb-6 p-4 bg-gray-50 rounded-lg">
            <div className="grid grid-cols-2 gap-4 mb-4">
              <div>
                <p className="text-sm text-gray-600 mb-1">Score</p>
                <p className="text-2xl font-bold text-gray-900">
                  {submission.score} / {submission.total_points}
                </p>
              </div>
              <div>
                <p className="text-sm text-gray-600 mb-1">Submitted At</p>
                <p className="text-sm font-medium text-gray-900">
                  {new Date(submission.submitted_at).toLocaleString()}
                </p>
              </div>
            </div>
            
            <div className="mt-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-gray-700">Progress</span>
                <span className="text-sm font-medium text-gray-700">{percentage}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-3">
                <div
                  className={`h-3 rounded-full transition-all ${
                    isPassing ? 'bg-green-500' : percentage >= 50 ? 'bg-yellow-500' : 'bg-red-500'
                  }`}
                  style={{ width: `${percentage}%` }}
                ></div>
              </div>
            </div>
          </div>
          
          {/* Summary Section */}
          <div className="mb-6 p-4 border border-gray-200 rounded-lg">
            <h3 className="text-lg font-semibold mb-3">Summary</h3>
            <div className="grid grid-cols-3 gap-4">
              <div className="text-center p-3 bg-green-50 rounded-lg">
                <p className="text-2xl font-bold text-green-700">
                  {correctCount}
                </p>
                <p className="text-sm text-gray-600">Correct</p>
              </div>
              <div className="text-center p-3 bg-red-50 rounded-lg">
                <p className="text-2xl font-bold text-red-700">
                  {incorrectCount}
                </p>
                <p className="text-sm text-gray-600">Incorrect</p>
              </div>
              <div className="text-center p-3 bg-blue-50 rounded-lg">
                <p className="text-2xl font-bold text-blue-700">
                  {totalQuestions}
                </p>
                <p className="text-sm text-gray-600">Total Questions</p>
              </div>
            </div>
          </div>
          
          {/* Detailed Answers */}
          {sortedAnswers.length > 0 && (
            <div className="mb-6">
              <h3 className="text-lg font-semibold mb-4">Your Answers</h3>
              <div className="space-y-4">
                {sortedAnswers.map((answer: any, index: number) => {
                    const question = answer.quiz_questions;
                    const isCorrect = answer.is_correct;
                    
                    return (
                      <div
                        key={answer.id}
                        className={`border rounded-lg p-4 ${
                          isCorrect
                            ? 'border-green-200 bg-green-50'
                            : 'border-red-200 bg-red-50'
                        }`}
                      >
                        <div className="flex items-start justify-between mb-2">
                          <div className="flex items-center space-x-2">
                            <span className={`px-2 py-1 rounded text-xs font-bold ${
                              isCorrect ? 'bg-green-200 text-green-800' : 'bg-red-200 text-red-800'
                            }`}>
                              Q{index + 1}
                            </span>
                            <span className={`px-2 py-1 rounded text-xs font-semibold ${
                              isCorrect ? 'text-green-700' : 'text-red-700'
                            }`}>
                              {isCorrect ? '✓ Correct' : '✗ Incorrect'}
                            </span>
                          </div>
                          <span className="text-sm text-gray-600">
                            {answer.points_earned} / {question.points} points
                          </span>
                        </div>
                        
                        <p className="font-medium text-gray-900 mb-3">{question.question_text}</p>
                        
                        <div className="grid grid-cols-2 gap-2 mb-3">
                          {['A', 'B', 'C', 'D', 'E'].map((option) => {
                            const optionKey = `option_${option.toLowerCase()}` as keyof typeof question;
                            const optionText = question[optionKey] as string;
                            const isStudentAnswer = answer.student_answer === option;
                            return (
                              <div
                                key={option}
                                className={`p-2 rounded border ${
                                  isStudentAnswer && !isCorrect
                                    ? 'border-red-500 bg-red-100'
                                    : isStudentAnswer && isCorrect
                                      ? 'border-green-500 bg-green-100'
                                      : 'border-gray-200 bg-white'
                                }`}
                              >
                                <div className="flex items-center space-x-2">
                                  <span className="font-medium">{option}.</span>
                                  <span className="text-sm">{optionText}</span>
                                  {isStudentAnswer && isCorrect && (
                                    <span className="ml-auto text-green-600 font-bold">✓</span>
                                  )}
                                  {isStudentAnswer && !isCorrect && (
                                    <span className="ml-auto text-red-600 font-bold">✗</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        
                        {!isCorrect && (
                          <div className="mt-2 p-2 bg-amber-50 border border-amber-200 rounded">
                            <p className="text-xs text-gray-600">
                              <span className="font-semibold">Jawaban Anda:</span> {answer.student_answer || 'Tidak dijawab'}. Diskusikan dengan AI Tutor untuk memahami jawaban yang benar.
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* AI Chatbot Section for Incorrect Questions */}
          {submission.incorrectQuestions && submission.incorrectQuestions.length > 0 && (
            <div className="mt-6">
              <h3 className="text-xl font-semibold mb-4">
                Questions to Review with AI Tutor ({submission.incorrectQuestions.length})
              </h3>
              <p className="text-sm text-gray-600 mb-4">
                Click "Discuss with AI Tutor" below to get personalized explanations for questions you got wrong.
              </p>
              <div className="space-y-4">
                {submission.incorrectQuestions.map((incorrect, index) => (
                  <div
                    key={incorrect.questionId}
                    className="border border-red-200 rounded-lg p-4 bg-red-50"
                  >
                    <p className="font-semibold mb-2">
                      Pertanyaan {incorrect.questionNumber ?? index + 1}: {incorrect.questionText}
                    </p>
                    <p className="text-sm text-gray-600 mb-4">
                      Jawaban Anda: <span className="font-medium text-red-600">{incorrect.studentAnswer}</span>. Klik tombol di bawah untuk berdiskusi dengan AI Tutor dan menemukan jawaban yang benar.
                    </p>
                    <button
                      onClick={() => setActiveChatQuestionId(incorrect.questionId)}
                      className="px-4 py-2 bg-primary-600 text-white rounded-md hover:bg-primary-700 transition-colors"
                    >
                      Discuss with AI Tutor
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(!submission.incorrectQuestions || submission.incorrectQuestions.length === 0) && (
            <div className="mt-6 p-4 bg-green-50 border border-green-200 rounded-lg">
              <p className="text-green-800 font-semibold text-lg">🎉 Excellent! You got all questions correct!</p>
              <p className="text-green-700 text-sm mt-2">Perfect score! Keep up the great work!</p>
            </div>
          )}
        </div>

        {activeChatQuestionId && submission && (
          <AIChatbot
            submissionId={submission.id}
            questionId={activeChatQuestionId}
            onClose={() => setActiveChatQuestionId(null)}
          />
        )}
      </div>
    );
  }

  // If already submitted, don't show the form (should have been caught above)
  if (quiz.alreadySubmitted) {
    return (
      <div className="max-w-4xl mx-auto p-6">
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <div className="text-center py-8">
            <div className="w-16 h-16 bg-primary-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-gray-900 mb-2">Quiz Already Completed</h2>
            <p className="text-gray-600">You have already submitted this quiz. Please check the results above.</p>
          </div>
        </div>
      </div>
    );
  }

  if (isDuplicateTab) {
    return (
      <div className="max-w-2xl mx-auto p-6">
        <div className="bg-white rounded-lg shadow-md border border-red-200 p-8 text-center">
          <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-red-700 mb-2">Tab / Jendela Quiz Ganda Terdeteksi</h2>
          <p className="text-gray-600">
            Quiz ini sedang aktif di tab atau jendela browser lain. Tutup tab ini dan lanjutkan pengerjaan di tab utama.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="max-w-4xl mx-auto p-6 select-none relative"
      style={{ WebkitUserSelect: 'none', userSelect: 'none' }}
      onContextMenu={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
    >
      {/* Blocking warning overlay when tab/window switch is detected */}
      {showTabWarning && (
        <div className="fixed inset-0 z-50 bg-gray-900/90 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 text-center">
            <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-red-700 mb-2">Peringatan Keamanan Quiz!</h2>
            <p className="text-gray-700 text-sm mb-3">
              {lastViolationReason || 'Tidak diperbolehkan berpindah ke tab atau jendela browser lain saat mengerjakan quiz.'}
            </p>
            <div className="bg-red-50 border border-red-200 rounded-lg py-2 px-4 mb-4">
              <p className="text-sm font-semibold text-red-700">
                Pelanggaran: {tabViolations} / {MAX_TAB_VIOLATIONS}
              </p>
              <p className="text-xs text-red-600 mt-1">
                Jika mencapai {MAX_TAB_VIOLATIONS} kali, quiz akan otomatis dikumpulkan.
              </p>
            </div>
            <button
              onClick={() => setShowTabWarning(false)}
              className="w-full py-2.5 px-4 bg-primary-600 text-white rounded-lg hover:bg-primary-700 font-semibold transition-colors"
            >
              Kembali ke Quiz
            </button>
          </div>
        </div>
      )}

      {/* Anti-cheat focus status bar */}
      <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-start sm:items-center gap-2 text-sm text-amber-800">
          <svg className="w-5 h-5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
          <span>
            <strong>Mode Fokus Aktif:</strong> Dilarang membuka atau berpindah ke tab/jendela lain selama quiz berlangsung.
          </span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className={`px-2.5 py-1 rounded text-xs font-semibold ${
            tabViolations > 0 ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'
          }`}>
            Peringatan: {tabViolations} / {MAX_TAB_VIOLATIONS}
          </span>
          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="px-3 py-1 bg-white border border-amber-300 text-amber-800 rounded text-xs font-medium hover:bg-amber-100 transition-colors"
          >
            {isFullscreen ? 'Keluar Layar Penuh' : 'Layar Penuh'}
          </button>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow-md p-6 mb-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-2">
          <h1 className="text-3xl font-bold">{quiz.title}</h1>
          {quiz.end_time && remainingSeconds !== null && (
            <div className={`shrink-0 px-3.5 py-2 rounded-lg border flex items-center gap-2 text-sm font-bold ${
              remainingSeconds <= 300
                ? 'bg-red-50 border-red-300 text-red-700 animate-pulse'
                : 'bg-blue-50 border-blue-200 text-blue-800'
            }`}>
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div className="leading-tight">
                <p className="text-[10px] font-medium opacity-80">Sisa waktu (s/d {quiz.end_time} WIB)</p>
                <p className="font-mono text-base">{formatCountdown(remainingSeconds)}</p>
              </div>
            </div>
          )}
        </div>
        {quiz.description && (
          <p className="text-gray-600 mb-6">{quiz.description}</p>
        )}

        <div className="space-y-6">
          {quiz.questions.map((question, index) => (
            <div key={question.id} className="border-b border-gray-200 pb-6">
              <div className="mb-4">
                <p className="text-lg font-semibold mb-2">
                  Question {index + 1} ({question.points} point{question.points !== 1 ? 's' : ''})
                </p>
                <p className="text-gray-800">{question.question_text}</p>
              </div>

              <div className="space-y-2">
                {['A', 'B', 'C', 'D', 'E'].map((option) => {
                  const optionKey = `option_${option.toLowerCase()}` as keyof Question;
                  const optionText = question[optionKey] as string;
                  
                  return (
                    <label
                      key={option}
                      className="flex items-center p-3 border border-gray-300 rounded-md hover:bg-gray-50 cursor-pointer"
                    >
                      <input
                        type="radio"
                        name={`question-${question.id}`}
                        value={option}
                        checked={answers[question.id] === option}
                        onChange={() => handleAnswerChange(question.id, option)}
                        className="mr-3"
                      />
                      <span className="font-medium mr-2">{option}.</span>
                      <span>{optionText}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-8">
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="w-full py-3 px-4 bg-primary-600 text-white rounded-md hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed font-semibold"
          >
            {submitting ? 'Submitting...' : 'Submit Quiz'}
          </button>
        </div>
      </div>
    </div>
  );
}
