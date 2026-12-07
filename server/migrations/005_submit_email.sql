-- Email the report (summary + PDF) to the recipient list right after a guard submits it.
-- '' = nothing to send, 'pending' = waiting for the PDF from the guard's device,
-- 'sending' = claimed by a sender, 'sent' = done. After submit_email_due_at the server
-- sends the summary without a PDF (guard closed the app / PDF failed).
ALTER TABLE shift_reports ADD COLUMN submit_email_status TEXT NOT NULL DEFAULT '';
ALTER TABLE shift_reports ADD COLUMN submit_email_due_at TEXT NOT NULL DEFAULT '';

ALTER TABLE export_config ADD COLUMN email_on_submit INTEGER NOT NULL DEFAULT 1;
