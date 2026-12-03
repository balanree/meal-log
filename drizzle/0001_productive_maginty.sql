CREATE TABLE `goal_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`request_id` text NOT NULL,
	`effective_date` text NOT NULL,
	`version` integer NOT NULL,
	`calories` integer,
	`protein_g` real,
	`carbs_g` real,
	`fat_g` real,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `goal_request` ON `goal_sets` (`user_id`,`request_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `goal_version` ON `goal_sets` (`user_id`,`effective_date`,`version`);--> statement-breakpoint
ALTER TABLE `entries` ADD `protein_g` real;--> statement-breakpoint
ALTER TABLE `entries` ADD `carbs_g` real;--> statement-breakpoint
ALTER TABLE `entries` ADD `fat_g` real;--> statement-breakpoint
ALTER TABLE `entries` ADD `status` text DEFAULT 'eaten' NOT NULL;