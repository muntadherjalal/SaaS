ALTER TABLE dawam_demo.companies
  ADD COLUMN IF NOT EXISTS display_name text,
  ADD COLUMN IF NOT EXISTS preferred_locale text NOT NULL DEFAULT 'ar'
    CONSTRAINT hr_company_locale CHECK (preferred_locale IN ('ar', 'en')),
  ADD COLUMN IF NOT EXISTS accent text NOT NULL DEFAULT 'blue'
    CONSTRAINT hr_company_accent CHECK (accent IN ('blue', 'teal', 'purple', 'amber')),
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1
    CONSTRAINT hr_company_version CHECK (version > 0);

UPDATE dawam_demo.companies
SET display_name = CASE id
  WHEN 'company-1' THEN 'Synthetic Company 1'
  WHEN 'company-2' THEN 'Synthetic Company 2'
  ELSE left('Synthetic Company ' || id, 120)
END
WHERE display_name IS NULL;

ALTER TABLE dawam_demo.companies ALTER COLUMN display_name SET NOT NULL;

ALTER TABLE dawam_demo.branches ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1
  CONSTRAINT hr_branch_version CHECK (version > 0);

CREATE TABLE IF NOT EXISTS dawam_demo.departments (
  company_id text NOT NULL REFERENCES dawam_demo.companies(id),
  id text NOT NULL,
  name text NOT NULL,
  version integer NOT NULL DEFAULT 1 CONSTRAINT hr_department_version CHECK (version > 0),
  PRIMARY KEY (company_id, id)
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM dawam_demo.branches GROUP BY company_id, lower(btrim(name)) HAVING count(*) > 1)
     OR EXISTS (SELECT 1 FROM dawam_demo.departments GROUP BY company_id, lower(btrim(name)) HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Existing organization names collide within a tenant.' USING ERRCODE = '23505';
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS hr_branch_normalized_name
  ON dawam_demo.branches (company_id, lower(btrim(name)));
CREATE UNIQUE INDEX IF NOT EXISTS hr_department_normalized_name
  ON dawam_demo.departments (company_id, lower(btrim(name)));

ALTER TABLE dawam_demo.employees
  ADD COLUMN IF NOT EXISTS department_id text,
  ADD COLUMN IF NOT EXISTS job_title text,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1
    CONSTRAINT hr_employee_version CHECK (version > 0);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'dawam_demo.employees'::regclass AND conname = 'hr_employee_department'
  ) THEN
    ALTER TABLE dawam_demo.employees ADD CONSTRAINT hr_employee_department
      FOREIGN KEY (company_id, department_id) REFERENCES dawam_demo.departments(company_id, id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'dawam_demo.auth_accounts'::regclass AND conname = 'hr_account_actor'
  ) THEN
    ALTER TABLE dawam_demo.auth_accounts ADD CONSTRAINT hr_account_actor UNIQUE (company_id, username);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION dawam_demo.hr_valid_changed_fields(fields text[], allowed text[])
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT
RETURN array_ndims(fields) = 1 AND cardinality(fields) > 0 AND fields <@ allowed
   AND cardinality(fields) = (SELECT count(DISTINCT field) FROM unnest(fields) AS f(field));

CREATE TABLE IF NOT EXISTS dawam_demo.hr_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL,
  actor_username text NOT NULL,
  entity_type text NOT NULL CONSTRAINT hr_audit_entity CHECK (entity_type IN ('company', 'branch', 'department', 'employee')),
  entity_id text NOT NULL,
  action text NOT NULL CONSTRAINT hr_audit_action CHECK (action IN ('create', 'update')),
  occurred_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  resulting_version integer NOT NULL CONSTRAINT hr_audit_version CHECK (resulting_version > 0),
  changed_fields text[] NOT NULL,
  CONSTRAINT hr_audit_actor FOREIGN KEY (company_id, actor_username)
    REFERENCES dawam_demo.auth_accounts(company_id, username),
  CONSTRAINT hr_audit_entity_version UNIQUE (company_id, entity_type, entity_id, resulting_version),
  CONSTRAINT hr_audit_fields CHECK (
    CASE
      WHEN entity_type = 'company' AND action = 'update' THEN
        dawam_demo.hr_valid_changed_fields(changed_fields, ARRAY['displayName', 'preferredLocale', 'accent'])
      WHEN entity_type IN ('branch', 'department') THEN
        dawam_demo.hr_valid_changed_fields(changed_fields, ARRAY['name'])
      WHEN entity_type = 'employee' AND action = 'update' THEN
        dawam_demo.hr_valid_changed_fields(changed_fields, ARRAY['displayName', 'departmentId', 'jobTitle'])
      WHEN entity_type = 'employee' AND action = 'create' THEN
        cardinality(changed_fields) = 6 AND dawam_demo.hr_valid_changed_fields(
          changed_fields, ARRAY['displayName', 'branchId', 'departmentId', 'jobTitle', 'payPolicy', 'payRate']
        )
      ELSE false
    END
  )
);
