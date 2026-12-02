"use server";
// ─────────────────────────────────────────────────────────────────────────────
// SERVER-ONLY — Authenticated server-action entry point for the Automation Engine.
//
// This file is the ONLY browser-callable entry point for running automation
// actions. `executeAction` authenticates the caller (Clerk session),
// requires `job:edit`, replaces the caller-supplied org/user with the session
// values, and delegates to `executeActionInternal`, which re-resolves the
// application, candidate and job from the database for the session org.
// Nothing about identity is trusted from the caller.
//
// The BullMQ worker never calls this file — it has no Clerk session and
// calls `executeActionInternal` directly with a queue-verified org.
// ─────────────────────────────────────────────────────────────────────────────
import type { AutomationAction, ATSContext, TriggerEvent } from "@/types";
import { automationActionSchema } from "@/zod";
import { requirePermission } from "@/server/permissions";
import { record_activity } from "@/server/activity/record-activity";
import { executeActionInternal } from "./automation-engine-executor";

/**
 * Execute a single automation action (browser/dashboard path).
 *
 * Security: this is a server action, so it is directly invocable from the
 * browser with arbitrary arguments. It therefore (1) authenticates via the
 * Clerk session, (2) requires `job:edit` — the same population that can
 * drag a kanban card (`application:move` is held by exactly the same roles,
 * org:admin and org:recruiter), (3) replaces `context.organization_id` /
 * `context.user_id` with the session org/user, discarding whatever the
 * caller supplied, and (4) delegates to `executeActionInternal`, which
 * re-resolves the application from the DB by id for the session org and
 * loads the candidate and job from the DB — so no action can touch another
 * org's data, and the caller-supplied candidate/job/settings are never
 * trusted for identity. In particular `add_note` now goes through the same
 * resolution, so the candidate is verified to belong to the session org
 * before any note is written.
 */
export async function executeAction(
    action: AutomationAction,
    event: TriggerEvent,
    context: ATSContext,
): Promise<unknown> {
    const session = await requirePermission("job:edit");
    // The action itself is browser-supplied: validate it against the
    // same schema rule saves use, so a crafted action (unknown
    // integration, empty body, …) fails here instead of deep in the
    // executor.
    const parsedAction = automationActionSchema.safeParse(action);
    if (!parsedAction.success) {
        throw new Error(`Invalid automation action: ${parsedAction.error.issues[0]?.message ?? "validation failed"}`);
    }
    // Settings allowlist: only a positive applicationId may cross this
    // boundary — everything else the caller put in settings is dropped.
    const rawApplicationId = Number(context.settings?.applicationId);
    const sessionContext: ATSContext = {
        ...context,
        organization_id: session.orgId,
        user_id: session.userId,
        settings:
            Number.isInteger(rawApplicationId) && rawApplicationId > 0
                ? { applicationId: rawApplicationId }
                : {},
    };
    try {
        return await executeActionInternal(parsedAction.data as AutomationAction, event, sessionContext);
    } catch (error) {
        // Browser-path failures get the same audit record the worker
        // writes (automation.execution_failed) — a failed run must not
        // vanish just because it ran from the dashboard.
        const applicationId =
            event.applicationId ??
            (Number.isInteger(rawApplicationId) && rawApplicationId > 0 ? rawApplicationId : undefined);
        if (applicationId) {
            await record_activity({
                action: "automation.execution_failed",
                entity_type: "application",
                entity_id: applicationId,
                summary: `Automation ${parsedAction.data.type} failed: ${error instanceof Error ? error.message : String(error)}`.slice(0, 512),
            });
        }
        throw error;
    }
}
