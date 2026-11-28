CREATE TABLE `org_api_keys` (
	`id` int AUTO_INCREMENT NOT NULL,
	`organization` varchar(255) NOT NULL,
	`name` varchar(100) NOT NULL,
	`key_prefix` varchar(32) NOT NULL,
	`key_hash` varchar(64) NOT NULL,
	`key_last4` varchar(4) NOT NULL,
	`scopes` json NOT NULL,
	`created_by` varchar(255),
	`last_used_at` timestamp,
	`expires_at` timestamp,
	`revoked_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `org_api_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `org_api_keys_key_hash_unique` UNIQUE(`key_hash`)
);
--> statement-breakpoint
ALTER TABLE `org_api_keys` ADD CONSTRAINT `org_api_keys_organization_organization_clerk_id_fk` FOREIGN KEY (`organization`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `org_api_keys_org_created_idx` ON `org_api_keys` (`organization`,`created_at`);
