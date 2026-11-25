ALTER TABLE `features` ADD `started_in_thread_id` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `hidden` integer DEFAULT false NOT NULL;