CREATE SCHEMA IF NOT EXISTS dawam_demo;

CREATE TABLE IF NOT EXISTS dawam_demo.companies (
  id text PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS dawam_demo.branches (
  company_id text NOT NULL REFERENCES dawam_demo.companies(id),
  id text NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (company_id, id)
);

CREATE TABLE IF NOT EXISTS dawam_demo.employees (
  company_id text NOT NULL,
  id text NOT NULL,
  branch_id text NOT NULL,
  display_name text NOT NULL,
  pay_policy text NOT NULL CHECK (pay_policy IN ('monthly', 'hourly')),
  pay_rate integer NOT NULL CHECK (pay_rate >= 0),
  PRIMARY KEY (company_id, id),
  FOREIGN KEY (company_id, branch_id) REFERENCES dawam_demo.branches(company_id, id),
  UNIQUE (company_id, branch_id, id)
);

CREATE TABLE IF NOT EXISTS dawam_demo.attendance_events (
  id uuid PRIMARY KEY,
  company_id text NOT NULL,
  branch_id text NOT NULL,
  employee_id text NOT NULL,
  client_event_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('IN', 'OUT')),
  occurred_at timestamptz NOT NULL,
  occurred_at_input text NOT NULL CHECK (occurred_at_input::timestamptz = occurred_at),
  source text NOT NULL CHECK (source IN ('KIOSK', 'PHONE')),
  verification text NOT NULL CHECK (verification IN ('DEMO_PIN', 'DEMO_QR')),
  status text NOT NULL CHECK (status IN ('ACCEPTED', 'REVIEW')),
  received_at timestamptz NOT NULL,
  FOREIGN KEY (company_id, branch_id, employee_id)
    REFERENCES dawam_demo.employees(company_id, branch_id, id),
  UNIQUE (company_id, client_event_id)
);

CREATE INDEX IF NOT EXISTS attendance_employee_time
  ON dawam_demo.attendance_events (company_id, employee_id, occurred_at DESC, id);

CREATE INDEX IF NOT EXISTS attendance_company_time
  ON dawam_demo.attendance_events (company_id, occurred_at, id);
