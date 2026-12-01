ALTER TABLE "build_logs" ADD COLUMN "seq" bigserial NOT NULL;--> statement-breakpoint
-- Existing lines get numbers in the order they were written, not the table's physical order.
WITH "ordered" AS (
  SELECT "id", row_number() OVER (ORDER BY "timestamp", "id") AS "n" FROM "build_logs"
)
UPDATE "build_logs" SET "seq" = "ordered"."n" FROM "ordered" WHERE "build_logs"."id" = "ordered"."id";--> statement-breakpoint
SELECT setval(pg_get_serial_sequence('"build_logs"', 'seq'), COALESCE((SELECT max("seq") FROM "build_logs"), 0) + 1, false);--> statement-breakpoint
CREATE INDEX "build_logs_seq_idx" ON "build_logs" USING btree ("build_id","seq");
