-- CHECK constraints accept UNKNOWN, so a NULL array could bypass recurrence validation.
ALTER TABLE "medication_schedules"
ALTER COLUMN "weekdays" SET NOT NULL;

ALTER TABLE "medication_schedule_times"
ADD CONSTRAINT "medication_schedule_times_before_midnight_check"
CHECK ("local_time" < TIME '24:00:00');

ALTER TABLE "dose_occurrences"
ADD CONSTRAINT "dose_occurrences_confirmation_deadline_order_check"
CHECK ("confirmation_deadline" >= "scheduled_at_utc");