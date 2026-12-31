/**
 * PATCH /api/quizzes/:id/schedule
 * Configure daily WIB (Asia/Jakarta) start_time & end_time (HH:MM) for a quiz.
 * Automatically updates is_published according to the current WIB time.
 */

import { NextRequest } from 'next/server';
import { authenticate, requireRole, createErrorResponse, createSuccessResponse } from '@/lib/api/middleware/auth';
import { supabase } from '@/lib/api/config/supabase';
import { evaluateQuizSchedule, isValidHHMM } from '@/lib/quizSchedule';

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await authenticate(request);
    requireRole(user, 'admin');

    const body = await request.json();
    const rawStart = body.startTime ?? body.start_time ?? null;
    const rawEnd = body.endTime ?? body.end_time ?? null;

    const startTime = typeof rawStart === 'string' && rawStart.trim() ? rawStart.trim() : null;
    const endTime = typeof rawEnd === 'string' && rawEnd.trim() ? rawEnd.trim() : null;

    if ((startTime && !endTime) || (!startTime && endTime)) {
      return createErrorResponse('Isi kedua waktu (Jam Mulai dan Jam Selesai) dalam format HH:MM WIB.', 400);
    }

    if (startTime && !isValidHHMM(startTime)) {
      return createErrorResponse('Format Jam Mulai tidak valid. Gunakan format 24 jam HH:MM (contoh: 08:00).', 400);
    }

    if (endTime && !isValidHHMM(endTime)) {
      return createErrorResponse('Format Jam Selesai tidak valid. Gunakan format 24 jam HH:MM (contoh: 10:30).', 400);
    }

    if (startTime && endTime && startTime === endTime) {
      return createErrorResponse('Jam Mulai dan Jam Selesai tidak boleh sama.', 400);
    }

    const { data: quiz, error: fetchError } = await supabase
      .from('quizzes')
      .select('id, created_by, is_published')
      .eq('id', params.id)
      .single();

    if (fetchError || !quiz) {
      return createErrorResponse('Quiz not found', 404);
    }

    if (quiz.created_by !== user.id) {
      return createErrorResponse('You can only update your own quizzes', 403);
    }

    const updatePayload: Record<string, any> = {
      start_time: startTime,
      end_time: endTime
    };

    let evaluation = null;
    if (startTime && endTime) {
      evaluation = evaluateQuizSchedule({
        is_published: quiz.is_published,
        start_time: startTime,
        end_time: endTime
      });
      updatePayload.is_published = evaluation.isCurrentlyOpen;
    }

    const { data: updatedQuiz, error: updateError } = await supabase
      .from('quizzes')
      .update(updatePayload)
      .eq('id', params.id)
      .select()
      .single();

    if (updateError) {
      const msg = updateError.message || '';
      if (msg.includes('start_time') || msg.includes('end_time') || msg.includes('column')) {
        return createErrorResponse(
          'Kolom jadwal belum ada di database. Jalankan migrasi SQL database/ADD_QUIZ_SCHEDULE_WIB.sql di Supabase terlebih dahulu.',
          400
        );
      }
      throw updateError;
    }

    return createSuccessResponse({
      message: startTime && endTime
        ? `Jadwal WIB disimpan (${startTime}–${endTime} WIB). Status otomatis: ${evaluation?.isCurrentlyOpen ? 'Online' : 'Arsip'}.`
        : 'Jadwal otomatis dihapus.',
      quiz: updatedQuiz,
      schedule: evaluation
    });
  } catch (error: any) {
    if (error.message?.includes('authorization')) {
      return createErrorResponse('Missing or invalid authorization header', 401);
    }
    if (error.message?.includes('requires')) {
      return createErrorResponse(error.message, 403);
    }
    return createErrorResponse(error.message || 'Failed to update quiz schedule', 500);
  }
}
