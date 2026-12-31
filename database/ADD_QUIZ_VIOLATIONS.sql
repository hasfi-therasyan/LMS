-- Migration: Add tab-switching / focus-loss violation tracking to quiz_submissions
-- Used by Admin Grades & Analytics to display detailed anti-cheat behavior reports

ALTER TABLE public.quiz_submissions
ADD COLUMN IF NOT EXISTS tab_violations INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.quiz_submissions
ADD COLUMN IF NOT EXISTS auto_submitted BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.quiz_submissions
ADD COLUMN IF NOT EXISTS violation_logs JSONB DEFAULT '[]'::jsonb;

COMMENT ON COLUMN public.quiz_submissions.tab_violations IS 'Number of times the student left the quiz tab/window or exited fullscreen during the attempt.';
COMMENT ON COLUMN public.quiz_submissions.auto_submitted IS 'True if the quiz was automatically submitted due to max tab violations or time expiry.';
COMMENT ON COLUMN public.quiz_submissions.violation_logs IS 'JSON array of violation events: [{ timestamp, reason }].';
