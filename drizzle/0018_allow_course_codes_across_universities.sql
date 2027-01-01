BEGIN;
DROP INDEX IF EXISTS public.courses_course_code_unique;
CREATE INDEX IF NOT EXISTS courses_course_code_idx
  ON public.courses USING btree (course_code)
  WHERE course_code IS NOT NULL;
COMMIT;
