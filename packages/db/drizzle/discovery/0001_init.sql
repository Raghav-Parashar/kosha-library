CREATE TYPE "public"."work_sim_kind" AS ENUM('co_borrow', 'content');--> statement-breakpoint
CREATE TABLE "collection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collection_item" (
	"collection_id" uuid NOT NULL,
	"work_id" text NOT NULL,
	"position" integer NOT NULL,
	"note" text,
	CONSTRAINT "collection_item_collection_id_work_id_pk" PRIMARY KEY("collection_id","work_id")
);
--> statement-breakpoint
CREATE TABLE "work" (
	"id" text PRIMARY KEY NOT NULL,
	"ol_work_id" text,
	"title" text NOT NULL,
	"subtitle" text,
	"authors" text[] DEFAULT '{}'::text[] NOT NULL,
	"author_line" text DEFAULT '' NOT NULL,
	"subjects" text[] DEFAULT '{}'::text[] NOT NULL,
	"subject_line" text DEFAULT '' NOT NULL,
	"first_year" integer,
	"cover_id" integer,
	"description" text,
	"language" text DEFAULT 'en' NOT NULL,
	"popularity" integer DEFAULT 0 NOT NULL,
	"source" text DEFAULT 'open-library' NOT NULL,
	"search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english'::regconfig, coalesce("work"."title", '') || ' ' || coalesce("work"."subtitle", '')), 'A') || setweight(to_tsvector('simple'::regconfig, "work"."author_line"), 'B') || setweight(to_tsvector('english'::regconfig, "work"."subject_line"), 'C')) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_ol_work_id_unique" UNIQUE("ol_work_id")
);
--> statement-breakpoint
CREATE TABLE "work_ai" (
	"work_id" text PRIMARY KEY NOT NULL,
	"moods" text[] DEFAULT '{}'::text[] NOT NULL,
	"themes" text[] DEFAULT '{}'::text[] NOT NULL,
	"age_band_est" text,
	"content_notes" text[] DEFAULT '{}'::text[] NOT NULL,
	"summary" text,
	"model" text NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	"verified" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_embedding" (
	"work_id" text PRIMARY KEY NOT NULL,
	"embedding" halfvec(384) NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_sim" (
	"work_id" text NOT NULL,
	"other_work_id" text NOT NULL,
	"kind" "work_sim_kind" NOT NULL,
	"score" real NOT NULL,
	CONSTRAINT "work_sim_work_id_other_work_id_kind_pk" PRIMARY KEY("work_id","other_work_id","kind")
);
--> statement-breakpoint
ALTER TABLE "collection_item" ADD CONSTRAINT "collection_item_collection_id_collection_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_item" ADD CONSTRAINT "collection_item_work_id_work_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_ai" ADD CONSTRAINT "work_ai_work_id_work_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_embedding" ADD CONSTRAINT "work_embedding_work_id_work_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_sim" ADD CONSTRAINT "work_sim_work_id_work_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."work"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_sim" ADD CONSTRAINT "work_sim_other_work_id_work_id_fk" FOREIGN KEY ("other_work_id") REFERENCES "public"."work"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collection_library_slug_uq" ON "collection" USING btree ("library_id","slug");--> statement-breakpoint
CREATE INDEX "work_search_gin" ON "work" USING gin ("search");--> statement-breakpoint
CREATE INDEX "work_title_trgm" ON "work" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "work_author_trgm" ON "work" USING gin ("author_line" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "work_popularity_idx" ON "work" USING btree ("popularity");--> statement-breakpoint
CREATE INDEX "work_embedding_hnsw" ON "work_embedding" USING hnsw ("embedding" halfvec_cosine_ops);--> statement-breakpoint
CREATE INDEX "work_sim_rank_idx" ON "work_sim" USING btree ("work_id","kind","score");