CREATE TABLE "bot_domains" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bot_id" uuid NOT NULL,
	"hostname" text NOT NULL,
	"edge_label" text NOT NULL,
	"verify_token" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"provider_ref" text,
	"ssl_status" text,
	"dns_verified_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bot_domains_hostname_unique" UNIQUE("hostname"),
	CONSTRAINT "bot_domains_edge_label_unique" UNIQUE("edge_label")
);
--> statement-breakpoint
ALTER TABLE "bot_domains" ADD CONSTRAINT "bot_domains_bot_id_bots_id_fk" FOREIGN KEY ("bot_id") REFERENCES "public"."bots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bot_domains_bot_idx" ON "bot_domains" USING btree ("bot_id");