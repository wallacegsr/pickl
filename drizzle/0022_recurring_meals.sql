CREATE TABLE `recurring_meals` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`scope` text DEFAULT 'shared' NOT NULL,
	`user_id` text DEFAULT '' NOT NULL,
	`weekday` integer NOT NULL,
	`meal_type` text DEFAULT 'dinner' NOT NULL,
	`recipe_id` text,
	`tag` text,
	`every_weeks` integer DEFAULT 1 NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`enabled` integer DEFAULT true NOT NULL,
	`filled_through` text,
	`created_by_user_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `recurring_meals_calendar_idx` ON `recurring_meals` (`household_id`,`scope`,`user_id`);--> statement-breakpoint
ALTER TABLE `plan_entries` ADD `recurring_id` text REFERENCES recurring_meals(id) ON DELETE SET NULL;