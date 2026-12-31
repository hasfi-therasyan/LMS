/**
 * GET /api/submissions/all
 * Get all quiz submissions for admin (grouped by student)
 */

import { NextRequest } from 'next/server';
import { authenticate, requireRole, createErrorResponse, createSuccessResponse } from '@/lib/api/middleware/auth';
import { supabase } from '@/lib/api/config/supabase';

export async function GET(request: NextRequest) {
  try {
    const user = await authenticate(request);
    requireRole(user, 'admin');

    const { data: adminQuizzes } = await supabase
      .from('quizzes')
      .select('id')
      .eq('created_by', user.id);
    const quizIds = (adminQuizzes || []).map((q: any) => q.id);

    let query = supabase
      .from('quiz_submissions')
      .select(`
        *,
        profiles (
          id,
          full_name,
          email
        ),
        quizzes (
          id,
          title,
          description,
          classes (
            code,
            name
          )
        )
      `)
      .order('submitted_at', { ascending: false });

    if (quizIds.length > 0) {
      query = query.in('quiz_id', quizIds);
    } else {
      return createSuccessResponse([]);
    }

    const { data: submissions, error } = await query;

    if (error) {
      throw error;
    }

    const enrichedSubmissions = submissions || [];
    const submissionIds = enrichedSubmissions.map((s: any) => s.id).filter(Boolean);

    if (submissionIds.length > 0) {
      try {
        const [{ data: aiSessions }, { data: answerRows }] = await Promise.all([
          supabase
            .from('ai_chat_sessions')
            .select('submission_id, question_id')
            .in('submission_id', submissionIds),
          supabase
            .from('quiz_answers')
            .select('submission_id, is_correct')
            .in('submission_id', submissionIds)
        ]);

        const aiCountBySubmission = new Map<string, Set<string>>();
        (aiSessions || []).forEach((row: any) => {
          if (!aiCountBySubmission.has(row.submission_id)) {
            aiCountBySubmission.set(row.submission_id, new Set());
          }
          if (row.question_id) {
            aiCountBySubmission.get(row.submission_id)!.add(row.question_id);
          }
        });

        const answerStatsBySubmission = new Map<string, { correct: number; incorrect: number; total: number }>();
        (answerRows || []).forEach((row: any) => {
          const current = answerStatsBySubmission.get(row.submission_id) || {
            correct: 0,
            incorrect: 0,
            total: 0
          };
          current.total += 1;
          if (row.is_correct) current.correct += 1;
          else current.incorrect += 1;
          answerStatsBySubmission.set(row.submission_id, current);
        });

        const merged = enrichedSubmissions.map((s: any) => {
          const aiSet = aiCountBySubmission.get(s.id);
          const stats = answerStatsBySubmission.get(s.id);
          return {
            ...s,
            ai_chat_count: aiSet ? aiSet.size : 0,
            correct_count: stats ? stats.correct : 0,
            incorrect_count: stats ? stats.incorrect : 0,
            total_questions: stats ? stats.total : 0
          };
        });

        return createSuccessResponse(merged);
      } catch (enrichError) {
        console.warn('Could not enrich submissions with AI/answer stats:', enrichError);
      }
    }

    return createSuccessResponse(enrichedSubmissions);
  } catch (error: any) {
    if (error.message?.includes('authorization')) {
      return createErrorResponse('Missing or invalid authorization header', 401);
    }
    if (error.message?.includes('requires')) {
      return createErrorResponse(error.message, 403);
    }
    return createErrorResponse(error.message || 'Failed to fetch submissions', 500);
  }
}
