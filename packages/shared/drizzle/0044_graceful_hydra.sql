DROP INDEX "uq_finance_receipts_transaction";--> statement-breakpoint
CREATE INDEX "idx_finance_receipts_transaction" ON "finance_receipts" USING btree ("transaction_id");