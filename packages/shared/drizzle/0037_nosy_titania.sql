CREATE TABLE "deals_perk_memberships" (
	"user_id" uuid NOT NULL,
	"program_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "deals_perk_memberships_user_id_program_id_pk" PRIMARY KEY("user_id","program_id")
);
--> statement-breakpoint
ALTER TABLE "deals_perk_memberships" ADD CONSTRAINT "deals_perk_memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;