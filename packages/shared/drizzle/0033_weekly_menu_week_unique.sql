DROP INDEX "idx_weekly_menus_user";--> statement-breakpoint
DROP INDEX "idx_weekly_menus_user_week";--> statement-breakpoint
ALTER TABLE "weekly_menus" ADD CONSTRAINT "uq_weekly_menus_user_week" UNIQUE("user_id","week_start");