-- MH-24: alerts about hikers late on their expected return, the pop-ups closed by each staff member,
-- and the emails sent for each alert.

-- CreateEnum
CREATE TYPE "hike_alert_kind" AS ENUM ('OVERDUE', 'RETURNED');

-- AlterEnum
ALTER TYPE "notification_type" ADD VALUE 'HIKE_OVERDUE';
ALTER TYPE "notification_type" ADD VALUE 'HIKE_RETURNED';

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "hike_alert_id" INTEGER;

-- CreateTable
CREATE TABLE "hike_alerts" (
    "id" SERIAL NOT NULL,
    "hike_id" INTEGER NOT NULL,
    "kind" "hike_alert_kind" NOT NULL,
    "hours_overdue" INTEGER,
    "skipped" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hike_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hike_alert_dismissals" (
    "alert_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "dismissed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hike_alert_dismissals_pkey" PRIMARY KEY ("alert_id","user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "hike_alerts_hike_id_kind_hours_overdue_key" ON "hike_alerts"("hike_id", "kind", "hours_overdue");

-- CreateIndex
CREATE INDEX "hike_alert_dismissals_user_id_idx" ON "hike_alert_dismissals"("user_id");

-- CreateIndex
CREATE INDEX "notifications_hike_alert_id_idx" ON "notifications"("hike_alert_id");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_hike_alert_id_fkey" FOREIGN KEY ("hike_alert_id") REFERENCES "hike_alerts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hike_alerts" ADD CONSTRAINT "hike_alerts_hike_id_fkey" FOREIGN KEY ("hike_id") REFERENCES "hikes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hike_alert_dismissals" ADD CONSTRAINT "hike_alert_dismissals_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "hike_alerts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hike_alert_dismissals" ADD CONSTRAINT "hike_alert_dismissals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- OVERDUE: one of the hours 2..6 after the expected return. RETURNED: no hour, never skipped.
ALTER TABLE "hike_alerts" ADD CONSTRAINT "hike_alerts_kind_check" CHECK (
    ("kind" = 'OVERDUE' AND "hours_overdue" BETWEEN 2 AND 6)
    OR ("kind" = 'RETURNED' AND "hours_overdue" IS NULL AND NOT "skipped")
);
