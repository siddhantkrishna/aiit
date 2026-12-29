-- Add institution classification and requested catalogue entries.
-- Smart O System is a certification body, not a university.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.universities
  ADD COLUMN IF NOT EXISTS institution_type varchar(50) DEFAULT 'UNIVERSITY';
UPDATE public.universities
SET institution_type = 'UNIVERSITY'
WHERE institution_type IS NULL;
ALTER TABLE public.universities
  ALTER COLUMN institution_type SET DEFAULT 'UNIVERSITY',
  ALTER COLUMN institution_type SET NOT NULL;

COMMENT ON COLUMN public.universities.institution_type IS
  'Catalogue classification: UNIVERSITY or CERTIFICATION_BODY.';

WITH requested(name, institution_type) AS (
  VALUES
    ('Smart O System', 'CERTIFICATION_BODY'),
    ('Atal Bihari Vajpayee University', 'UNIVERSITY'),
    ('Swami Vivekanand University', 'UNIVERSITY'),
    ('Chaudhary Charan Singh University, Meerut', 'UNIVERSITY'),
    ('ISBM University', 'UNIVERSITY'),
    ('Kalinga University', 'UNIVERSITY'),
    ('Sri Krishna Global University', 'UNIVERSITY'),
    ('MATS University', 'UNIVERSITY')
)
INSERT INTO public.universities (name, institution_type, enabled)
SELECT requested.name, requested.institution_type, true
FROM requested
WHERE NOT EXISTS (
  SELECT 1
  FROM public.universities existing
  WHERE lower(trim(existing.name)) = lower(requested.name)
);

-- Keep matching pre-existing catalogue rows enabled and correctly classified.
WITH requested(name, institution_type) AS (
  VALUES
    ('Smart O System', 'CERTIFICATION_BODY'),
    ('Atal Bihari Vajpayee University', 'UNIVERSITY'),
    ('Swami Vivekanand University', 'UNIVERSITY'),
    ('Chaudhary Charan Singh University, Meerut', 'UNIVERSITY'),
    ('ISBM University', 'UNIVERSITY'),
    ('Kalinga University', 'UNIVERSITY'),
    ('Sri Krishna Global University', 'UNIVERSITY'),
    ('MATS University', 'UNIVERSITY')
)
UPDATE public.universities existing
SET institution_type = requested.institution_type,
    enabled = true
FROM requested
WHERE lower(trim(existing.name)) = lower(requested.name);

COMMIT;
