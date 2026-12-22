-- AlterTable
ALTER TABLE "users" ADD COLUMN "emailVerified" DATETIME;

-- Every account from before confirmation existed counts as confirmed (3w-5c): signing in
-- keeps working for everyone who could sign in yesterday.
UPDATE "users" SET "emailVerified" = "createdAt" WHERE "emailVerified" IS NULL;
