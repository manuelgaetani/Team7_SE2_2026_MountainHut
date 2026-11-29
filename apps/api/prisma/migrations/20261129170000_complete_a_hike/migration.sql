-- MH-22: the hiker marks a hike as safely completed; completed before the departure, it is cancelled.

-- AlterTable
ALTER TABLE "hikes" ADD COLUMN "completed_at" TIMESTAMPTZ(3),
ADD COLUMN "cancelled" BOOLEAN NOT NULL DEFAULT false;

-- Only a completed hike can be cancelled.
ALTER TABLE "hikes" ADD CONSTRAINT "hikes_cancelled_check" CHECK (NOT "cancelled" OR "completed_at" IS NOT NULL);
