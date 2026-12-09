CREATE TYPE "public"."age_band" AS ENUM('child', 'teen', 'adult');--> statement-breakpoint
CREATE TYPE "public"."ai_action_status" AS ENUM('pending', 'confirmed', 'cancelled', 'expired');--> statement-breakpoint
CREATE TYPE "public"."copy_status" AS ENUM('available', 'on_loan', 'on_hold_shelf', 'in_transit', 'lost', 'damaged', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."fine_status" AS ENUM('open', 'paid', 'waived');--> statement-breakpoint
CREATE TYPE "public"."hold_status" AS ENUM('waiting', 'ready', 'fulfilled', 'expired', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."member_role" AS ENUM('member', 'librarian', 'admin');--> statement-breakpoint
CREATE TYPE "public"."member_type" AS ENUM('student', 'faculty', 'staff');--> statement-breakpoint
CREATE TYPE "public"."purchase_request_status" AS ENUM('open', 'ordered', 'received', 'declined');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_action" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "ai_action_status" DEFAULT 'pending' NOT NULL,
	"result" jsonb,
	"expires_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"library_id" uuid NOT NULL,
	"actor_member_id" uuid,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "closed_day" (
	"library_id" uuid NOT NULL,
	"day" date NOT NULL,
	"reason" text NOT NULL,
	CONSTRAINT "closed_day_library_id_day_pk" PRIMARY KEY("library_id","day")
);
--> statement-breakpoint
CREATE TABLE "copy" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"edition_id" uuid NOT NULL,
	"accession_no" text NOT NULL,
	"barcode" text NOT NULL,
	"shelf" text NOT NULL,
	"status" "copy_status" DEFAULT 'available' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "demo_quota" (
	"library_id" uuid NOT NULL,
	"session_id" text NOT NULL,
	"day" date NOT NULL,
	"writes" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "demo_quota_library_id_session_id_day_pk" PRIMARY KEY("library_id","session_id","day")
);
--> statement-breakpoint
CREATE TABLE "edition" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"work_id" text NOT NULL,
	"ol_work_id" text,
	"ol_edition_id" text,
	"isbn13" text,
	"title" text NOT NULL,
	"subtitle" text,
	"authors" text[] DEFAULT '{}'::text[] NOT NULL,
	"author_line" text DEFAULT '' NOT NULL,
	"subjects" text[] DEFAULT '{}'::text[] NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"publisher" text,
	"year" integer,
	"pages" integer,
	"call_number_class" text,
	"call_number_cutter" text,
	"cover_id" integer,
	"source" text DEFAULT 'manual' NOT NULL,
	"search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english'::regconfig, coalesce("edition"."title", '') || ' ' || coalesce("edition"."subtitle", '')), 'A') || setweight(to_tsvector('simple'::regconfig, "edition"."author_line"), 'B')) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fine" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"loan_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"amount_paise" integer NOT NULL,
	"rule" jsonb NOT NULL,
	"status" "fine_status" DEFAULT 'open' NOT NULL,
	"reason" text,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fine_amount_positive" CHECK ("fine"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "hold" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"edition_id" uuid NOT NULL,
	"status" "hold_status" DEFAULT 'waiting' NOT NULL,
	"copy_id" uuid,
	"ready_at" timestamp with time zone,
	"ready_until" timestamp with time zone,
	"pickup_shelf" text,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "idempotency_record" (
	"library_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"key" text NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"request_hash" text NOT NULL,
	"status_code" integer,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_record_library_id_member_id_key_pk" PRIMARY KEY("library_id","member_id","key")
);
--> statement-breakpoint
CREATE TABLE "library" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"timezone" text DEFAULT 'Asia/Kolkata' NOT NULL,
	"pickup_shelf" text DEFAULT 'H-1' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "library_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "loan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"copy_id" uuid NOT NULL,
	"member_id" uuid,
	"issued_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"returned_at" timestamp with time zone,
	"renewals" integer DEFAULT 0 NOT NULL,
	"issued_by" uuid,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loan_renewals_nonneg" CHECK ("loan"."renewals" >= 0)
);
--> statement-breakpoint
CREATE TABLE "member" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"user_id" text,
	"display_name" text NOT NULL,
	"card_number" text NOT NULL,
	"role" "member_role" DEFAULT 'member' NOT NULL,
	"member_type" "member_type" DEFAULT 'student' NOT NULL,
	"age_band" "age_band" DEFAULT 'adult' NOT NULL,
	"history_opt_in" boolean DEFAULT false NOT NULL,
	"endpaper_seed" integer DEFAULT 0 NOT NULL,
	"demo_persona" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "policy" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"member_type" "member_type" NOT NULL,
	"loan_days" integer NOT NULL,
	"max_loans" integer NOT NULL,
	"max_renewals" integer NOT NULL,
	"max_holds" integer DEFAULT 5 NOT NULL,
	"fine_per_day_paise" integer NOT NULL,
	"grace_days" integer DEFAULT 0 NOT NULL,
	"fine_cap_paise" integer NOT NULL,
	"max_open_fines_paise" integer NOT NULL,
	"hold_shelf_days" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"member_id" uuid,
	"title" text NOT NULL,
	"author" text,
	"isbn13" text,
	"note" text,
	"status" "purchase_request_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reading_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"edition_id" uuid NOT NULL,
	"work_id" text NOT NULL,
	"borrowed_at" timestamp with time zone NOT NULL,
	"returned_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "search_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "search_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"library_id" uuid NOT NULL,
	"query" text NOT NULL,
	"result_count" integer NOT NULL,
	"day" date NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_action" ADD CONSTRAINT "ai_action_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_action" ADD CONSTRAINT "ai_action_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_member_id_member_id_fk" FOREIGN KEY ("actor_member_id") REFERENCES "public"."member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closed_day" ADD CONSTRAINT "closed_day_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy" ADD CONSTRAINT "copy_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy" ADD CONSTRAINT "copy_edition_id_edition_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."edition"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "demo_quota" ADD CONSTRAINT "demo_quota_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "edition" ADD CONSTRAINT "edition_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fine" ADD CONSTRAINT "fine_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fine" ADD CONSTRAINT "fine_loan_id_loan_id_fk" FOREIGN KEY ("loan_id") REFERENCES "public"."loan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fine" ADD CONSTRAINT "fine_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fine" ADD CONSTRAINT "fine_resolved_by_member_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hold" ADD CONSTRAINT "hold_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hold" ADD CONSTRAINT "hold_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hold" ADD CONSTRAINT "hold_edition_id_edition_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."edition"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hold" ADD CONSTRAINT "hold_copy_id_copy_id_fk" FOREIGN KEY ("copy_id") REFERENCES "public"."copy"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_record" ADD CONSTRAINT "idempotency_record_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_record" ADD CONSTRAINT "idempotency_record_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan" ADD CONSTRAINT "loan_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan" ADD CONSTRAINT "loan_copy_id_copy_id_fk" FOREIGN KEY ("copy_id") REFERENCES "public"."copy"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan" ADD CONSTRAINT "loan_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loan" ADD CONSTRAINT "loan_issued_by_member_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "policy" ADD CONSTRAINT "policy_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_request" ADD CONSTRAINT "purchase_request_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_request" ADD CONSTRAINT "purchase_request_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_log" ADD CONSTRAINT "reading_log_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_log" ADD CONSTRAINT "reading_log_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reading_log" ADD CONSTRAINT "reading_log_edition_id_edition_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."edition"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_log" ADD CONSTRAINT "search_log_library_id_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "ai_action_member_idx" ON "ai_action" USING btree ("member_id","status");--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" USING btree ("library_id","entity","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "copy_library_accession_uq" ON "copy" USING btree ("library_id","accession_no");--> statement-breakpoint
CREATE UNIQUE INDEX "copy_library_barcode_uq" ON "copy" USING btree ("library_id","barcode");--> statement-breakpoint
CREATE INDEX "copy_edition_idx" ON "copy" USING btree ("edition_id","status");--> statement-breakpoint
CREATE INDEX "edition_library_work_idx" ON "edition" USING btree ("library_id","work_id");--> statement-breakpoint
CREATE UNIQUE INDEX "edition_library_isbn_uq" ON "edition" USING btree ("library_id","isbn13") WHERE "edition"."isbn13" is not null;--> statement-breakpoint
CREATE INDEX "edition_search_gin" ON "edition" USING gin ("search");--> statement-breakpoint
CREATE INDEX "edition_title_trgm" ON "edition" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "edition_author_trgm" ON "edition" USING gin ("author_line" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "fine_member_status_idx" ON "fine" USING btree ("member_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "fine_one_per_loan_uq" ON "fine" USING btree ("loan_id");--> statement-breakpoint
CREATE INDEX "hold_queue_idx" ON "hold" USING btree ("edition_id","status","created_at");--> statement-breakpoint
CREATE INDEX "hold_member_idx" ON "hold" USING btree ("member_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "hold_one_open_per_member_uq" ON "hold" USING btree ("member_id","edition_id") WHERE "hold"."status" in ('waiting', 'ready');--> statement-breakpoint
CREATE UNIQUE INDEX "hold_one_ready_per_copy_uq" ON "hold" USING btree ("copy_id") WHERE "hold"."status" = 'ready';--> statement-breakpoint
CREATE UNIQUE INDEX "loan_one_active_per_copy_uq" ON "loan" USING btree ("copy_id") WHERE "loan"."returned_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "loan_idempotency_uq" ON "loan" USING btree ("library_id","member_id","idempotency_key") WHERE "loan"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "loan_member_active_idx" ON "loan" USING btree ("member_id","returned_at");--> statement-breakpoint
CREATE INDEX "loan_library_due_idx" ON "loan" USING btree ("library_id","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "member_library_card_uq" ON "member" USING btree ("library_id","card_number");--> statement-breakpoint
CREATE UNIQUE INDEX "member_library_user_uq" ON "member" USING btree ("library_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "member_library_persona_uq" ON "member" USING btree ("library_id","demo_persona");--> statement-breakpoint
CREATE INDEX "notification_unsent_idx" ON "notification" USING btree ("library_id","sent_at");--> statement-breakpoint
CREATE UNIQUE INDEX "policy_library_type_uq" ON "policy" USING btree ("library_id","member_type");--> statement-breakpoint
CREATE INDEX "reading_log_member_idx" ON "reading_log" USING btree ("member_id","returned_at");--> statement-breakpoint
CREATE INDEX "search_log_library_day_idx" ON "search_log" USING btree ("library_id","day");