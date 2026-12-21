ALTER TABLE dawam_demo.companies
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Asia/Baghdad',
  ADD COLUMN IF NOT EXISTS max_shift_hours integer NOT NULL DEFAULT 16;

DO $$
DECLARE
  pay_check text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dawam_demo.companies'::regclass AND conname = 'company_timezone_valid'
  ) THEN
    ALTER TABLE dawam_demo.companies
      ADD CONSTRAINT company_timezone_valid
      CHECK (length(btrim(timezone)) > 0 AND length(timezone) <= 64 AND timezone ~ '^[A-Za-z0-9_/+.-]+$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dawam_demo.companies'::regclass AND conname = 'company_max_shift_hours'
  ) THEN
    ALTER TABLE dawam_demo.companies
      ADD CONSTRAINT company_max_shift_hours
      CHECK (max_shift_hours >= 1 AND max_shift_hours <= 24);
  END IF;

  FOR pay_check IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'dawam_demo.employees'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%pay_policy%'
      AND conname <> 'employees_pay_policy_check'
  LOOP
    EXECUTE format('ALTER TABLE dawam_demo.employees DROP CONSTRAINT %I', pay_check);
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dawam_demo.employees'::regclass
      AND conname = 'employees_pay_policy_check'
      AND pg_get_constraintdef(oid) NOT LIKE '%daily%'
  ) THEN
    ALTER TABLE dawam_demo.employees DROP CONSTRAINT employees_pay_policy_check;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dawam_demo.employees'::regclass AND conname = 'employees_pay_policy_check'
  ) THEN
    ALTER TABLE dawam_demo.employees
      ADD CONSTRAINT employees_pay_policy_check
      CHECK (pay_policy IN ('monthly', 'daily', 'hourly'));
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dawam_demo.hr_audit'::regclass
      AND conname = 'hr_audit_fields'
      AND pg_get_constraintdef(oid) NOT LIKE '%maxShiftHours%'
  ) THEN
    ALTER TABLE dawam_demo.hr_audit DROP CONSTRAINT hr_audit_fields;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dawam_demo.hr_audit'::regclass AND conname = 'hr_audit_fields'
  ) THEN
    ALTER TABLE dawam_demo.hr_audit
      ADD CONSTRAINT hr_audit_fields CHECK (
        CASE
          WHEN entity_type = 'company' AND action = 'update' THEN
            dawam_demo.hr_valid_changed_fields(
              changed_fields,
              ARRAY['displayName', 'preferredLocale', 'accent', 'timezone', 'maxShiftHours']
            )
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
      );
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS dawam_demo.salary_advances (
  id uuid PRIMARY KEY,
  company_id text NOT NULL,
  employee_id text NOT NULL,
  payroll_month text NOT NULL
    CONSTRAINT salary_advances_month_check CHECK (payroll_month ~ '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount integer NOT NULL
    CONSTRAINT salary_advances_amount_check CHECK (amount > 0 AND amount <= 1000000000),
  note text
    CONSTRAINT salary_advances_note_check CHECK (note IS NULL OR (length(btrim(note)) > 0 AND char_length(note) <= 200)),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  CONSTRAINT salary_advances_employee_fkey FOREIGN KEY (company_id, employee_id)
    REFERENCES dawam_demo.employees(company_id, id),
  CONSTRAINT salary_advances_actor_fkey FOREIGN KEY (company_id, created_by)
    REFERENCES dawam_demo.auth_accounts(company_id, username)
);

CREATE INDEX IF NOT EXISTS salary_advances_employee_month
  ON dawam_demo.salary_advances (company_id, employee_id, payroll_month, created_at, id);
