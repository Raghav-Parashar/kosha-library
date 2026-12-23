CREATE TYPE "public"."catalog_draft_status" AS ENUM('draft', 'filed', 'discarded');--> statement-breakpoint
CREATE TABLE "catalog_draft" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"isbn13" text NOT NULL,
	"status" "catalog_draft_status" DEFAULT 'draft' NOT NULL,
	"source" text NOT NULL,
	"fields" jsonb NOT NULL,
	"estimated" text[] DEFAULT '{}'::text[] NOT NULL,
	"lookup_ms" integer,
	"created_by" uuid,
	"edition_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"filed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "catalog_draft" ADD CONSTRAINT "catalog_draft_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_draft" ADD CONSTRAINT "catalog_draft_created_by_member_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_draft" ADD CONSTRAINT "catalog_draft_edition_id_edition_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."edition"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catalog_draft_library_status_idx" ON "catalog_draft" USING btree ("library_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_draft_open_isbn_uq" ON "catalog_draft" USING btree ("library_id","isbn13") WHERE "catalog_draft"."status" = 'draft';