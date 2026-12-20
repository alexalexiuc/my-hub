ALTER TABLE "weekly_menu_shopping_items" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "weekly_menu_shopping_items" CASCADE;--> statement-breakpoint
CREATE INDEX "idx_shopping_list_items_source" ON "shopping_list_items" USING btree ("source");