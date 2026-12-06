CREATE TABLE `plan_suggestions` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`scope` text NOT NULL,
	`user_id` text DEFAULT '' NOT NULL,
	`items` text NOT NULL,
	`note` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_by_user_id` text,
	`source` text NOT NULL,
	`created_at` integer NOT NULL,
	`resolved_by_user_id` text,
	`resolved_at` integer,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`resolved_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `plan_suggestions_calendar_idx` ON `plan_suggestions` (`household_id`,`scope`,`user_id`,`status`);