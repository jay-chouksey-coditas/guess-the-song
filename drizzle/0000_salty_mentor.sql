CREATE TABLE "round_scores" (
	"game_id" text NOT NULL,
	"round" integer NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"points" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "round_scores_game_id_round_email_pk" PRIMARY KEY("game_id","round","email")
);
