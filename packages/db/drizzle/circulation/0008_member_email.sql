ALTER TABLE "member" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "email_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "pending_email" text;--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "email_token_hash" text;--> statement-breakpoint
ALTER TABLE "member" ADD COLUMN "email_token_expires_at" timestamp with time zone;