CREATE TABLE `library_shelf_items` (
	`shelf_id` text NOT NULL,
	`source_id` text NOT NULL,
	`story_id` text NOT NULL,
	`added_at` integer DEFAULT (unixepoch()) NOT NULL,
	PRIMARY KEY(`shelf_id`, `source_id`, `story_id`)
);
--> statement-breakpoint
CREATE INDEX `library_shelf_items_story_idx` ON `library_shelf_items` (`source_id`,`story_id`);--> statement-breakpoint
CREATE TABLE `library_shelves` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `library_entries` ADD `status` text DEFAULT 'reading' NOT NULL;