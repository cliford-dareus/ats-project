// ─────────────────────────────────────────────────────────────────────────────
// Billing queries — org_billing / org_usage / stripe_webhook_events CRUD.
//
// Worker-safe (no "server-only", no Clerk): the BullMQ worker resolves
// entitlements from these tables, and the Stripe webhook writes them.
// The org id always comes from the caller's verified context (Clerk
// session, or the Stripe customer row matched by a verified webhook) —
// never from client input.
// ─────────────────────────────────────────────────────────────────────────────
import { and, eq, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/drizzle/db";
import { org_billing, stripe_webhook_events } from "@/drizzle/schema";
import {
    PAST_DUE_GRACE_DAYS,
    PLANS,
    TRIAL_DAYS,
    TRIAL_PLAN,
    type PlanKey,
} from "@/lib/billing/plans";
import { plan_from_stripe_price_id } from "@/lib/billing/stripe";
import { record_activity_system } from "@/server/activity/record-activity-system";

export type OrgBillingRow = typeof org_billing.$inferSelect;
export type BillingStatus = OrgBillingRow["status"];

export const get_org_billing_row = async (
    orgId: string,
): Promise<OrgBillingRow | null> => {
    const [row] = await db
        .select()
        .from(org_billing)
        .where(eq(org_billing.organization, orgId))
        .limit(1);
    return row ?? null;
};

/** Values for a fresh no-card trial row (Pro, 14 days). */
export const trial_billing_values = (orgId: string) => ({
    organization: orgId,
    plan: TRIAL_PLAN,
    status: "trialing" as BillingStatus,
    trial_end: new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000),
});

/**
 * Insert the trial row if the org has none (idempotent — a duplicate
 * organization key is a no-op, so retries and double-paths are safe).
 */
export const ensure_org_trial_billing = async (orgId: string): Promise<void> => {
    await db
        .insert(org_billing)
        .values(trial_billing_values(orgId))
        .onDuplicateKeyUpdate({ set: { organization: sql`organization` } });
};

/** Org id for a Stripe customer id, from the stored billing row. */
export const get_org_id_by_stripe_customer = async (
    customerId: string,
): Promise<string | null> => {
    const [row] = await db
        .select({ organization: org_billing.organization })
        .from(org_billing)
        .where(eq(org_billing.stripe_customer_id, customerId))
        .limit(1);
    return row?.organization ?? null;
};

/**
 * Record a Stripe webhook event id BEFORE processing it. Returns true
 * when this delivery is new, false when the event was already recorded
 * (redelivery — the route answers 200 and does nothing).
 */
export const try_record_stripe_event = async (
    eventId: string,
    type: string,
): Promise<boolean> => {
    try {
        await db.insert(stripe_webhook_events).values({
            event_id: eventId,
            type,
        });
        return true;
    } catch (error) {
        if (is_duplicate_key_error(error)) return false;
        throw error;
    }
};

const is_duplicate_key_error = (error: unknown): boolean => {
    const code = (error as { code?: string; errno?: number } | null)?.code;
    const errno = (error as { errno?: number } | null)?.errno;
    return code === "ER_DUP_ENTRY" || errno === 1062;
};

// ── Subscription sync (retrieve-then-upsert) ─────────────────────────────────

const map_stripe_status = (status: Stripe.Subscription.Status): BillingStatus => {
    switch (status) {
        case "trialing":
            return "trialing";
        case "active":
            return "active";
        case "past_due":
            return "past_due";
        case "canceled":
            return "canceled";
        // incomplete / incomplete_expired / unpaid / paused — no paid
        // entitlement until Stripe says otherwise.
        default:
            return "incomplete";
    }
};

const epoch_to_date = (seconds: number | null | undefined): Date | null =>
    seconds == null ? null : new Date(seconds * 1000);

/**
 * Upsert org_billing from a RETRIEVED Stripe subscription (the webhook
 * retrieves first — event payloads are never trusted for ordering).
 *
 *   • Plan comes from the subscription item's price id via env mapping.
 *     An unknown price id keeps the previous plan (and logs loudly) —
 *     status/periods still sync.
 *   • Entering past_due starts the 7-day grace clock; staying past_due
 *     never extends it; recovering to active/trialing clears it.
 *   • Plan/status changes are written to the activity log (system
 *     actor, 'billing' entity) so admins can see billing history.
 */
export const upsert_org_billing_from_subscription = async (
    subscription: Stripe.Subscription,
    orgId: string,
    opts?: { payment_failed?: boolean },
): Promise<OrgBillingRow> => {
    const previous = await get_org_billing_row(orgId);

    const item = subscription.items.data[0];
    const priceId = item?.price?.id ?? null;
    const mappedPlan = plan_from_stripe_price_id(priceId);
    if (!mappedPlan) {
        console.error(
            `[billing] Unknown Stripe price id ${priceId ?? "(none)"} on subscription ${subscription.id} (org ${orgId}) — keeping plan ${previous?.plan ?? "free"}. Check STRIPE_PRICE_* env vars.`,
        );
    }
    const plan: PlanKey = mappedPlan ?? previous?.plan ?? "free";

    let status = map_stripe_status(subscription.status);
    if (opts?.payment_failed && status !== "canceled") {
        // invoice.payment_failed: Stripe may still report the
        // subscription as active for a beat — a failed payment means
        // past_due for entitlement purposes.
        status = "past_due";
    }

    const now = new Date();
    let graceUntil: Date | null = previous?.grace_until ?? null;
    if (status === "past_due") {
        if (previous?.status !== "past_due" || !graceUntil) {
            graceUntil = new Date(
                now.getTime() + PAST_DUE_GRACE_DAYS * 24 * 60 * 60 * 1000,
            );
        }
    } else {
        graceUntil = null;
    }

    const customerId =
        typeof subscription.customer === "string"
            ? subscription.customer
            : subscription.customer.id;

    const values = {
        organization: orgId,
        plan,
        status,
        stripe_customer_id: customerId,
        stripe_subscription_id: subscription.id,
        stripe_price_id: priceId,
        current_period_start: epoch_to_date(item?.current_period_start),
        current_period_end: epoch_to_date(item?.current_period_end),
        trial_end: epoch_to_date(subscription.trial_end),
        cancel_at_period_end: subscription.cancel_at_period_end,
        grace_until: graceUntil,
    };

    await db
        .insert(org_billing)
        .values(values)
        .onDuplicateKeyUpdate({
            set: {
                plan: values.plan,
                status: values.status,
                stripe_customer_id: values.stripe_customer_id,
                stripe_subscription_id: values.stripe_subscription_id,
                stripe_price_id: values.stripe_price_id,
                current_period_start: values.current_period_start,
                current_period_end: values.current_period_end,
                trial_end: values.trial_end,
                cancel_at_period_end: values.cancel_at_period_end,
                grace_until: values.grace_until,
            },
        });

    const row = await get_org_billing_row(orgId);
    if (!row) {
        throw new Error(`[billing] org_billing row missing after upsert (org ${orgId})`);
    }

    // Activity: only real transitions, never webhook noise.
    const planChanged = previous?.plan !== row.plan;
    const statusChanged = previous?.status !== row.status;
    if (planChanged || statusChanged || !previous) {
        await record_activity_system({
            orgId,
            action: "billing.subscription_changed",
            entity_type: "billing",
            entity_id: row.id,
            summary: billing_change_summary(previous, row),
        });
    }

    return row;
};

const billing_change_summary = (
    previous: OrgBillingRow | null,
    row: OrgBillingRow,
): string => {
    const planName = PLANS[row.plan].name;
    switch (row.status) {
        case "trialing":
            return `Started ${planName} trial`;
        case "active":
            return previous?.status === "past_due"
                ? `Payment recovered — ${planName} plan active`
                : `${planName} plan active`;
        case "past_due":
            return `Payment failed — ${PAST_DUE_GRACE_DAYS}-day grace period started (${planName} plan)`;
        case "canceled":
            return "Subscription canceled — Free limits apply";
        case "incomplete":
            return "Subscription incomplete — Free limits apply";
    }
};

/**
 * Mark the org past_due after invoice.payment_failed when the
 * subscription itself could not be retrieved (defensive path — the
 * webhook normally retrieves and upserts). Sets the grace clock only
 * when entering past_due.
 */
export const mark_org_past_due = async (orgId: string): Promise<void> => {
    const previous = await get_org_billing_row(orgId);
    if (!previous || previous.status === "canceled") return;
    if (previous.status === "past_due" && previous.grace_until) return;

    const graceUntil = new Date(
        Date.now() + PAST_DUE_GRACE_DAYS * 24 * 60 * 60 * 1000,
    );
    await db
        .update(org_billing)
        .set({ status: "past_due", grace_until: graceUntil })
        .where(
            and(
                eq(org_billing.organization, orgId),
                eq(org_billing.id, previous.id),
            ),
        );

    await record_activity_system({
        orgId,
        action: "billing.subscription_changed",
        entity_type: "billing",
        entity_id: previous.id,
        summary: `Payment failed — ${PAST_DUE_GRACE_DAYS}-day grace period started (${PLANS[previous.plan].name} plan)`,
    });
<<<<<<< Updated upstream
<<<<<<< Updated upstream
};
=======
};
>>>>>>> Stashed changes
=======
};
>>>>>>> Stashed changes
