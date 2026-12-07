CREATE TABLE `pull_request_choices` (
	`project_id` text PRIMARY KEY NOT NULL,
	`media` integer DEFAULT false NOT NULL,
	`credit` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `pull_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`kind` text NOT NULL,
	`target_id` text NOT NULL,
	`number` integer NOT NULL,
	`url` text NOT NULL,
	`head_branch` text NOT NULL,
	`base_branch` text NOT NULL,
	`pushed_sha` text NOT NULL,
	`state` text NOT NULL,
	`completes` integer DEFAULT false NOT NULL,
	`feature_ids` text NOT NULL,
	`media_folder` text,
	`opened_at` integer NOT NULL,
	`checked_at` integer,
	`closed_at` integer
);
--> statement-breakpoint
CREATE INDEX `pull_requests_project_state_idx` ON `pull_requests` (`project_id`,`state`);--> statement-breakpoint
CREATE INDEX `pull_requests_target_idx` ON `pull_requests` (`target_id`);