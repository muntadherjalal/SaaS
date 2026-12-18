CREATE TABLE IF NOT EXISTS dawam_demo.auth_accounts (
  username text PRIMARY KEY CHECK (username ~ '^[a-z][a-z0-9-]{0,63}$'),
  role text NOT NULL CHECK (role IN ('admin', 'accountant', 'employee', 'kiosk')),
  company_id text NOT NULL REFERENCES dawam_demo.companies(id),
  branch_id text NOT NULL,
  employee_id text,
  enabled boolean NOT NULL DEFAULT true,
  password_version smallint NOT NULL CHECK (password_version = 1),
  password_salt bytea NOT NULL CHECK (octet_length(password_salt) >= 16),
  password_verifier bytea NOT NULL CHECK (octet_length(password_verifier) = 32),
  FOREIGN KEY (company_id, branch_id) REFERENCES dawam_demo.branches(company_id, id),
  FOREIGN KEY (company_id, branch_id, employee_id)
    REFERENCES dawam_demo.employees(company_id, branch_id, id),
  CHECK (
    (role = 'employee' AND employee_id IS NOT NULL AND employee_id = username) OR
    (role <> 'employee' AND employee_id IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS dawam_demo.auth_sessions (
  token_digest bytea PRIMARY KEY CHECK (octet_length(token_digest) = 32),
  username text NOT NULL REFERENCES dawam_demo.auth_accounts(username),
  csrf_nonce bytea NOT NULL CHECK (octet_length(csrf_nonce) = 32),
  created_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  CHECK (created_at <= last_seen_at AND last_seen_at < expires_at),
  CHECK (expires_at = created_at + interval '8 hours')
);

CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON dawam_demo.auth_sessions (expires_at);
CREATE INDEX IF NOT EXISTS auth_sessions_account ON dawam_demo.auth_sessions (username);

CREATE OR REPLACE FUNCTION dawam_demo.revoke_disabled_account_sessions()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.enabled AND NOT NEW.enabled THEN
    DELETE FROM dawam_demo.auth_sessions WHERE username = NEW.username;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER revoke_disabled_account_sessions
AFTER UPDATE OF enabled ON dawam_demo.auth_accounts
FOR EACH ROW EXECUTE FUNCTION dawam_demo.revoke_disabled_account_sessions();
