CREATE TABLE "shopping_deal_alerts" (
	"id" serial PRIMARY KEY NOT NULL,
	"item_id" integer NOT NULL,
	"shop" text NOT NULL,
	"catalogue" text NOT NULL,
	"product" text NOT NULL,
	"price" numeric(12, 2),
	"compare_price" numeric(12, 2),
	"compare_unit" text,
	"url" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "shopping_list_items" ADD COLUMN "deal_terms" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "shopping_list_items" ADD COLUMN "deal_watch" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "shopping_deal_alerts" ADD CONSTRAINT "shopping_deal_alerts_item_id_shopping_list_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."shopping_list_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uniq_shopping_deal_alerts_item_section" ON "shopping_deal_alerts" USING btree ("item_id","shop","catalogue");