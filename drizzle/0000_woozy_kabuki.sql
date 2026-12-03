CREATE TABLE `changes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`request_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`action` text NOT NULL,
	`before_json` text,
	`after_json` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `change_request` ON `changes` (`user_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `change_entry` ON `changes` (`user_id`,`entry_id`);--> statement-breakpoint
CREATE TABLE `entries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`request_id` text NOT NULL,
	`date` text NOT NULL,
	`meal` text NOT NULL,
	`food` text NOT NULL,
	`portion` text NOT NULL,
	`calories` integer NOT NULL,
	`source` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entry_request` ON `entries` (`user_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `entry_date` ON `entries` (`user_id`,`date`);