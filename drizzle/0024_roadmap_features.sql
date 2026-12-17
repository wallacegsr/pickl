CREATE TABLE `pantry_staples` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`created_by_user_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pantry_staples_household_id_name_key_unique` ON `pantry_staples` (`household_id`,`name_key`);--> statement-breakpoint
CREATE TABLE `plan_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`scope` text DEFAULT 'shared' NOT NULL,
	`user_id` text DEFAULT '' NOT NULL,
	`name` text NOT NULL,
	`items` text NOT NULL,
	`created_by_user_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `plan_templates_calendar_idx` ON `plan_templates` (`household_id`,`scope`,`user_id`);--> statement-breakpoint
CREATE TABLE `recipe_cooks` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`recipe_id` text NOT NULL,
	`user_id` text NOT NULL,
	`plan_entry_id` text,
	`date` text NOT NULL,
	`rating` integer,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_entry_id`) REFERENCES `plan_entries`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `recipe_cooks_household_recipe_idx` ON `recipe_cooks` (`household_id`,`recipe_id`);--> statement-breakpoint
CREATE INDEX `recipe_cooks_household_date_idx` ON `recipe_cooks` (`household_id`,`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `recipe_cooks_user_id_plan_entry_id_unique` ON `recipe_cooks` (`user_id`,`plan_entry_id`);--> statement-breakpoint
CREATE TABLE `recipe_share_links` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`recipe_id` text NOT NULL,
	`token` text NOT NULL,
	`created_by_user_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recipe_share_links_recipe_id_unique` ON `recipe_share_links` (`recipe_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `recipe_share_links_token_unique` ON `recipe_share_links` (`token`);--> statement-breakpoint
CREATE TABLE `shopping_aisles` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`food_key` text NOT NULL,
	`aisle` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `households`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_aisles_household_id_food_key_unique` ON `shopping_aisles` (`household_id`,`food_key`);--> statement-breakpoint
ALTER TABLE `households` ADD `recipe_sharing` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `plan_entries` ADD `note` text;--> statement-breakpoint
ALTER TABLE `recipe_images` ADD `thumb` blob;--> statement-breakpoint
ALTER TABLE `recipe_images` ADD `thumb_content_type` text;--> statement-breakpoint
ALTER TABLE `recipes` ADD `calories_per_serving` integer;--> statement-breakpoint
ALTER TABLE `recipes` ADD `protein_grams` integer;--> statement-breakpoint
ALTER TABLE `recipes` ADD `carbs_grams` integer;--> statement-breakpoint
ALTER TABLE `recipes` ADD `fat_grams` integer;