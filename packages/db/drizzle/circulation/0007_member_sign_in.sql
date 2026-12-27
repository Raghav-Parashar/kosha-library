ALTER TABLE "member" ADD COLUMN "setup_code_hash" text;--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "setup_code_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "failed_sign_ins" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "locked_until" timestamp with time zone;