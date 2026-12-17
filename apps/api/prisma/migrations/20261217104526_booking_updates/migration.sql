-- CreateEnum
CREATE TYPE "booking_changed_by" AS ENUM ('STAFF', 'HIKER');

-- CreateTable
CREATE TABLE "booking_updates" (
    "id" SERIAL NOT NULL,
    "booking_id" INTEGER NOT NULL,
    "changed_by" "booking_changed_by" NOT NULL,
    "changes" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dismissed_at" TIMESTAMPTZ(3),

    CONSTRAINT "booking_updates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "booking_updates_booking_id_idx" ON "booking_updates"("booking_id");

-- AddForeignKey
ALTER TABLE "booking_updates" ADD CONSTRAINT "booking_updates_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
