-- MH-23: the hiker may give the size of the party and the details of its other members.

-- AlterTable
ALTER TABLE "hikes" ADD COLUMN "party_size" INTEGER;

-- The party size counts the registering hiker: from 1 to 20 people, or not given.
ALTER TABLE "hikes" ADD CONSTRAINT "hikes_party_size_check" CHECK ("party_size" IS NULL OR "party_size" BETWEEN 1 AND 20);

-- CreateTable
CREATE TABLE "hike_party_members" (
    "id" SERIAL NOT NULL,
    "hike_id" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT,
    "phone" TEXT,

    CONSTRAINT "hike_party_members_pkey" PRIMARY KEY ("id")
);

-- Details may be partial, but a member without any of them says nothing.
ALTER TABLE "hike_party_members" ADD CONSTRAINT "hike_party_members_details_check" CHECK ("name" IS NOT NULL OR "phone" IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "hike_party_members_hike_id_position_key" ON "hike_party_members"("hike_id", "position");

-- AddForeignKey
ALTER TABLE "hike_party_members" ADD CONSTRAINT "hike_party_members_hike_id_fkey" FOREIGN KEY ("hike_id") REFERENCES "hikes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
