-- Store the person who referred an inquiry to AIIT.
-- Additive and nullable so existing lead records remain unchanged.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS reference_name varchar(255);
COMMENT ON COLUMN public.leads.reference_name IS
  'Optional name of the person who referred the applicant to AIIT.';
COMMIT;
