-- MH-23 (story clarification): each member given has a first name and a last name; the phone is
-- optional.

-- AlterTable
ALTER TABLE "hike_party_members" ADD COLUMN "first_name" TEXT, ADD COLUMN "last_name" TEXT;

-- The members stored before had one name, or only a phone. A member whose name is missing or a
-- single word cannot get both names: it is deleted. The others are split at the last space.
DELETE FROM "hike_party_members" WHERE "name" IS NULL OR btrim("name") !~ '\s';
UPDATE "hike_party_members"
SET "first_name" = regexp_replace(btrim("name"), '\s+\S+$', ''),
    "last_name" = substring(btrim("name") from '\S+$');

ALTER TABLE "hike_party_members" ALTER COLUMN "first_name" SET NOT NULL, ALTER COLUMN "last_name" SET NOT NULL;

-- Both names are always given now: the old rule (a name or a phone) goes with the old column.
ALTER TABLE "hike_party_members" DROP CONSTRAINT "hike_party_members_details_check";
ALTER TABLE "hike_party_members" DROP COLUMN "name";

-- A name is never empty (the API trims it and requires a letter).
ALTER TABLE "hike_party_members" ADD CONSTRAINT "hike_party_members_names_check" CHECK ("first_name" <> '' AND "last_name" <> '');
