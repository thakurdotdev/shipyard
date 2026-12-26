CREATE TABLE "agent_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" uuid NOT NULL,
	"tool" text NOT NULL,
	"project" uuid,
	"status" text NOT NULL,
	"review_input" text,
	"created" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"digest" text NOT NULL,
	"scopes" text[] NOT NULL,
	"project_ids" uuid[],
	"review" boolean NOT NULL,
	"created" timestamp DEFAULT now() NOT NULL,
	"expires" timestamp NOT NULL,
	"revoked" timestamp,
	CONSTRAINT "agent_tokens_digest_unique" UNIQUE("digest")
);
--> statement-breakpoint
ALTER TABLE "agent_events" ADD CONSTRAINT "agent_events_token_agent_tokens_id_fk" FOREIGN KEY ("token") REFERENCES "public"."agent_tokens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_tokens" ADD CONSTRAINT "agent_tokens_owner_user_id_fk" FOREIGN KEY ("owner") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_events_token_idx" ON "agent_events" USING btree ("token","created");--> statement-breakpoint
CREATE INDEX "agent_owner_idx" ON "agent_tokens" USING btree ("owner");