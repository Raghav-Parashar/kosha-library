DROP INDEX "work_sim_rank_idx";--> statement-breakpoint
ALTER TABLE "work_sim" DROP CONSTRAINT "work_sim_work_id_other_work_id_kind_pk";--> statement-breakpoint
ALTER TABLE "work_sim" ADD COLUMN "library_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "work_sim" ADD CONSTRAINT "work_sim_library_id_work_id_other_work_id_kind_pk" PRIMARY KEY("library_id","work_id","other_work_id","kind");--> statement-breakpoint
CREATE INDEX "work_sim_rank_idx" ON "work_sim" USING btree ("library_id","work_id","kind","score");
