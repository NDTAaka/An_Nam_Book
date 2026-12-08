CREATE EXTENSION IF NOT EXISTS unaccent;
ALTER TABLE "User" ADD COLUMN "gender" text, ADD COLUMN "birthDate" date;
ALTER TABLE "Event" DROP CONSTRAINT "Event_type_check",
  ADD CONSTRAINT "Event_type_check" CHECK ("type" IN ('view_product','add_to_cart','purchase','impression','click','search_click'));
