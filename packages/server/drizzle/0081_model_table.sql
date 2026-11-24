ALTER TABLE `projects` ADD `model_rows` text;--> statement-breakpoint
ALTER TABLE `projects` ADD `model_notes` text;--> statement-breakpoint
ALTER TABLE `workers` ADD `model_picked` integer DEFAULT false NOT NULL;