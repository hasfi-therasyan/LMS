-- Migration: Add WIB schedule time fields (HH:MM) to quizzes
-- start_time and end_time are stored as 24-hour "HH:MM" strings interpreted in WIB (Asia/Jakarta, UTC+7)

ALTER TABLE public.quizzes
ADD COLUMN IF NOT EXISTS start_time TEXT;

ALTER TABLE public.quizzes
ADD COLUMN IF NOT EXISTS end_time TEXT;

COMMENT ON COLUMN public.quizzes.start_time IS 'Daily quiz open time in WIB (Asia/Jakarta), format HH:MM (24-hour).';
COMMENT ON COLUMN public.quizzes.end_time IS 'Daily quiz close/auto-archive time in WIB (Asia/Jakarta), format HH:MM (24-hour).';
