CREATE TABLE "finance_receipts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"budget_id" integer NOT NULL,
	"date" date,
	"time" text,
	"total" numeric(18, 4),
	"currency" text,
	"shop" text,
	"company" text,
	"paid_in_cash" boolean NOT NULL,
	"needs_review" boolean NOT NULL,
	"details" jsonb NOT NULL,
	"transaction_id" integer,
	"linked_by" text,
	"items_added" boolean DEFAULT false NOT NULL,
	"payment_added" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "finance_budget_members" ADD COLUMN "receipt_card_account_id" integer;--> statement-breakpoint
ALTER TABLE "finance_budget_members" ADD COLUMN "receipt_cash_account_id" integer;--> statement-breakpoint
ALTER TABLE "finance_receipts" ADD CONSTRAINT "finance_receipts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_receipts" ADD CONSTRAINT "finance_receipts_budget_id_finance_budgets_id_fk" FOREIGN KEY ("budget_id") REFERENCES "public"."finance_budgets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_receipts" ADD CONSTRAINT "finance_receipts_transaction_id_finance_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."finance_transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_finance_receipts_transaction" ON "finance_receipts" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "idx_finance_receipts_user" ON "finance_receipts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_finance_receipts_budget_date" ON "finance_receipts" USING btree ("budget_id","date");--> statement-breakpoint
ALTER TABLE "finance_budget_members" ADD CONSTRAINT "finance_budget_members_receipt_card_account_id_finance_accounts_id_fk" FOREIGN KEY ("receipt_card_account_id") REFERENCES "public"."finance_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_budget_members" ADD CONSTRAINT "finance_budget_members_receipt_cash_account_id_finance_accounts_id_fk" FOREIGN KEY ("receipt_cash_account_id") REFERENCES "public"."finance_accounts"("id") ON DELETE set null ON UPDATE no action;