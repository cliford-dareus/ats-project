CREATE TABLE `org_billing` (
	`id` int AUTO_INCREMENT NOT NULL,
	`organization` varchar(255) NOT NULL,
	`plan` enum('free','starter','pro','enterprise') NOT NULL DEFAULT 'pro',
	`status` enum('trialing','active','past_due','canceled','incomplete') NOT NULL DEFAULT 'trialing',
	`stripe_customer_id` varchar(255),
	`stripe_subscription_id` varchar(255),
	`stripe_price_id` varchar(255),
	`current_period_start` timestamp,
	`current_period_end` timestamp,
	`trial_end` timestamp,
	`cancel_at_period_end` boolean NOT NULL DEFAULT false,
	`grace_until` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `org_billing_id` PRIMARY KEY(`id`),
	CONSTRAINT `org_billing_organization_unique` UNIQUE(`organization`),
	CONSTRAINT `org_billing_stripe_customer_id_unique` UNIQUE(`stripe_customer_id`),
	CONSTRAINT `org_billing_stripe_subscription_id_unique` UNIQUE(`stripe_subscription_id`)
);
--> statement-breakpoint
CREATE TABLE `org_usage` (
	`id` int AUTO_INCREMENT NOT NULL,
	`organization` varchar(255) NOT NULL,
	`metric` varchar(64) NOT NULL,
	`period_start` timestamp NOT NULL,
	`count` int NOT NULL DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `org_usage_id` PRIMARY KEY(`id`),
	CONSTRAINT `org_usage_org_metric_period_unique` UNIQUE(`organization`,`metric`,`period_start`)
);
--> statement-breakpoint
CREATE TABLE `stripe_webhook_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`event_id` varchar(255) NOT NULL,
	`type` varchar(128) NOT NULL,
	`processed_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `stripe_webhook_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `stripe_webhook_events_event_id_unique` UNIQUE(`event_id`)
);
--> statement-breakpoint
ALTER TABLE `activity_log` MODIFY COLUMN `entity_type` enum('job','candidate','application','interview','plugin','billing') NOT NULL;--> statement-breakpoint
-- ALTER TABLE `attachments` ADD `file_size` int;--> statement-breakpoint
ALTER TABLE `org_billing` ADD CONSTRAINT `org_billing_organization_organization_clerk_id_fk` FOREIGN KEY (`organization`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `org_usage` ADD CONSTRAINT `org_usage_organization_organization_clerk_id_fk` FOREIGN KEY (`organization`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Backfill (hand-appended): every existing organization starts its
-- 14-day Pro trial when this migration runs — no card, no Stripe
-- ids yet. New orgs get the same row at creation time
-- (create_organization in src/server/queries/drizzle/organization.ts).
INSERT INTO `org_billing` (`organization`, `plan`, `status`, `trial_end`)
SELECT `clerk_id`, 'pro', 'trialing', NOW() + INTERVAL 14 DAY FROM `organization`;
