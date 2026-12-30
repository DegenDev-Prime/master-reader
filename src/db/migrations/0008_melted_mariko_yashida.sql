CREATE TABLE `annotations` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`novel_id` text NOT NULL,
	`chapter_id` text NOT NULL,
	`paragraph_index` integer NOT NULL,
	`color` text DEFAULT 'yellow' NOT NULL,
	`note` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `annotations_chapter_idx` ON `annotations` (`source_id`,`novel_id`,`chapter_id`);--> statement-breakpoint
CREATE INDEX `annotations_novel_idx` ON `annotations` (`source_id`,`novel_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `annotations_paragraph_unique_idx` ON `annotations` (`source_id`,`novel_id`,`chapter_id`,`paragraph_index`);