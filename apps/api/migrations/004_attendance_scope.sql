DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dawam_demo.attendance_events'::regclass AND conname = 'attendance_employee_client_event'
  ) THEN
    ALTER TABLE dawam_demo.attendance_events
      ADD CONSTRAINT attendance_employee_client_event UNIQUE (company_id, employee_id, client_event_id);
  END IF;
END $$;

ALTER TABLE dawam_demo.attendance_events
  DROP CONSTRAINT IF EXISTS attendance_events_company_id_client_event_id_key;

CREATE INDEX IF NOT EXISTS attendance_employee_chronology
  ON dawam_demo.attendance_events (company_id, employee_id, occurred_at, id);

CREATE INDEX IF NOT EXISTS attendance_employee_accepted_time
  ON dawam_demo.attendance_events (company_id, employee_id, occurred_at, id)
  WHERE status = 'ACCEPTED';
