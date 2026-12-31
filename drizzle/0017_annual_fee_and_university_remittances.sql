-- Annual fee contracts and separate university remittance accounting. Additive; preserves historic semester records.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.fee_configurations ADD COLUMN billing_cycle text NOT NULL DEFAULT 'semester';
ALTER TABLE public.fee_configurations ADD CONSTRAINT fee_config_billing_cycle CHECK (billing_cycle IN ('semester','annual'));
ALTER TABLE public.fee_plans DROP CONSTRAINT IF EXISTS fee_plan_kind;
ALTER TABLE public.fee_plans ADD CONSTRAINT fee_plan_kind CHECK (kind IN ('full','semester','annual'));
ALTER TABLE public.fee_obligations ADD COLUMN academic_year integer;
DROP INDEX IF EXISTS public.fee_obligation_semester_idx;
CREATE UNIQUE INDEX fee_obligation_semester_idx ON public.fee_obligations(plan_id,semester) WHERE academic_year IS NULL;
CREATE UNIQUE INDEX fee_obligation_academic_year_idx ON public.fee_obligations(plan_id,academic_year) WHERE academic_year IS NOT NULL;
ALTER TABLE public.fee_obligations ADD CONSTRAINT fee_obligation_period CHECK ((academic_year IS NULL AND semester BETWEEN 0 AND 24) OR (academic_year BETWEEN 1 AND 24 AND semester = 0));
CREATE TABLE public.university_remittances (
  id bigserial PRIMARY KEY,
  university_id integer NOT NULL REFERENCES public.universities(id),
  course_id integer NOT NULL REFERENCES public.courses(id),
  academic_year integer NOT NULL CHECK (academic_year BETWEEN 1 AND 24),
  amount_paise integer NOT NULL CHECK (amount_paise BETWEEN 1 AND 1000000000),
  reference text NOT NULL UNIQUE,
  remitted_at date NOT NULL,
  recorded_by_admin_id integer NOT NULL REFERENCES public.admin(id),
  notes text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX university_remittance_scope_idx ON public.university_remittances(university_id,course_id,academic_year);
ALTER TABLE public.university_remittances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.university_remittances FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.university_remittances_id_seq FROM PUBLIC, anon, authenticated;
COMMIT;