// ─────────────────────────────────────────────────────────────────────────────
// Plan entitlements — the one place "what may this org do?" is answered.
//
// Worker-safe (no "server-only", no top-level Clerk import): the BullMQ
// worker enforces the AI allowance and plugin/automation gates through
// this module, and server actions call it right after their permission
// check with the session orgId. Member counting needs Clerk's Backend
// API, so it dynamic-imports it — the worker never calls that path.
//
// Effective-plan rules:
//   • trialing, trial not over      → the trial plan (app trials store
//                                      plan 'pro'; a Stripe trial on a
//                                      chosen plan yields that plan)
//   • active                         → the stored plan
//   • past_due, within 7-day grace   → the stored plan
//   • past_due past grace / canceled
//     / incomplete / trial expired   → Free limits (data is never
//                                      deleted; limits only block new
//                                      usage, e.g. new job publishes)
//   • no org_billing row             → Free (defensive; logged —
//                                      every creation path writes a
//                                      trial row, so this means a bug)
//
// Usage periods are monthly windows anchored to the org's billing
// cycle: the subscription's period start for paying orgs, the trial
// start during trials, the calendar month otherwise.
// ─────────────────────────────────────────────────────────────────────────────
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { candidates, job_listings, org_usage, organization_member } from "@/drizzle/schema";
import {
    PLANS,
    TRIAL_DAYS,
    format_limit,
    min_plan_for_feature,
    plan_allows_plugin,
    PLAN_FEATURE_LABELS,
    type PlanFeatureKey,
    type PlanKey,
    type PlanLimits,
} from "@/lib/billing/plans";
import { BillingStatus, get_org_billing_row, OrgBillingRow } from "./queries";


export interface OrgEntitlements {
    organization: string;
    /** Stored plan (what Stripe/app trial says). */
    plan: PlanKey;
    status: BillingStatus;
    /** Plan whose limits/features actually apply right now. */
    effective_plan: PlanKey;
    limits: PlanLimits;
    features: Record<PlanFeatureKey, boolean>;
    trial_end: Date | null;
    grace_until: Date | null;
    current_period_start: Date | null;
    current_period_end: Date | null;
    cancel_at_period_end: boolean;
    has_stripe_customer: boolean;
    has_stripe_subscription: boolean;
    /** True when no org_billing row exists (defensive Free fallback). */
    billing_row_missing: boolean;
    /** Start of the org's current monthly usage window. */
    usage_period_start: Date;
    /** End of the current usage window (when counters reset). */
    usage_period_end: Date;
}

/** Pure effective-plan resolution — exported for direct verification. */
export const resolve_effective_plan = (
    row: OrgBillingRow | null,
    now: Date = new Date(),
): PlanKey => {
    if (!row) return "free";
    switch (row.status) {
        case "trialing":
            return !row.trial_end || now < row.trial_end ? row.plan : "free";
        case "active":
            return row.plan;
        case "past_due":
            return row.grace_until && now < row.grace_until
                ? row.plan
                : "free";
        case "canceled":
        case "incomplete":
            return "free";
    }
};

// ── Usage-period anchoring ───────────────────────────────────────────────────

/** Add whole months in UTC, clamping the day to the target month's length. */
const add_months_utc = (date: Date, months: number): Date => {
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + months;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const day = Math.min(date.getUTCDate(), lastDay);
    return new Date(
        Date.UTC(
            year,
            month,
            day,
            date.getUTCHours(),
            date.getUTCMinutes(),
            date.getUTCSeconds(),
            date.getUTCMilliseconds(),
        ),
    );
};

/** Monthly window [start, start+1mo) containing `now`, stepped from `anchor`. */
const monthly_window_start = (anchor: Date, now: Date): Date => {
    let start = new Date(anchor);
    // Bounded loops: anchors are at most a subscription lifetime away.
    for (let i = 0; i < 600 && add_months_utc(start, 1) <= now; i++) {
        start = add_months_utc(start, 1);
    }
    for (let i = 0; i < 600 && start > now; i++) {
        start = add_months_utc(start, -1);
    }
    return start;
};

const period_anchor = (row: OrgBillingRow | null, now: Date): Date => {
    // Paying orgs (incl. past-due grace and Stripe trials): monthly
    // windows from the subscription's period start.
    if (
        row?.stripe_subscription_id &&
        row.current_period_start &&
        (row.status === "active" ||
            row.status === "past_due" ||
            row.status === "trialing")
    ) {
        return row.current_period_start;
    }
    // App trial (no Stripe subscription yet): windows from trial start,
    // while the trial is still running.
    if (row?.status === "trialing" && row.trial_end && now < row.trial_end) {
        return new Date(
            row.trial_end.getTime() - TRIAL_DAYS * 24 * 60 * 60 * 1000,
        );
    }
    // Free limits without a live subscription (Free plan, trial
    // expired, canceled, incomplete): calendar-month windows.
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
};

/** Start of the org's current monthly usage window. */
export const usage_period_start = (
    row: OrgBillingRow | null,
    now: Date = new Date(),
): Date => {
    const start = monthly_window_start(period_anchor(row, now), now);
    // MySQL TIMESTAMP stores whole seconds: a period start carrying
    // milliseconds (trial anchors derive from JS Dates) would not
    // match its own stored row on the next equality lookup. Truncate
    // so storage and comparison always agree.
    start.setUTCMilliseconds(0);
    return start;
};

// ── Entitlements ─────────────────────────────────────────────────────────────

export const get_org_entitlements = async (
    orgId: string,
    now: Date = new Date(),
): Promise<OrgEntitlements> => {
    const row = await get_org_billing_row(orgId);    
    if (!row) {
        console.warn(
            `[billing] No org_billing row for org ${orgId} — Free limits apply. Every org creation path writes a trial row; this indicates a missed path.`,
        );
    }

    const effective = resolve_effective_plan(row, now);
    const periodStart = usage_period_start(row, now);

    return {
        organization: orgId,
        plan: row?.plan ?? "free",
        status: row?.status ?? "incomplete",
        effective_plan: effective,
        limits: PLANS[effective].limits,
        features: PLANS[effective].features,
        trial_end: row?.trial_end ?? null,
        grace_until: row?.grace_until ?? null,
        current_period_start: row?.current_period_start ?? null,
        current_period_end: row?.current_period_end ?? null,
        cancel_at_period_end: row?.cancel_at_period_end ?? false,
        has_stripe_customer: Boolean(row?.stripe_customer_id),
        has_stripe_subscription: Boolean(row?.stripe_subscription_id),
        billing_row_missing: !row,
        usage_period_start: periodStart,
        usage_period_end: add_months_utc(periodStart, 1),
    };
};

export const has_plan_feature = (
    ent: OrgEntitlements,
    feature: PlanFeatureKey,
): boolean => ent.features[feature];

/** True when the org's effective plan may run this plugin. */
export const plugin_allowed = (ent: OrgEntitlements, pluginId: string): boolean =>
    plan_allows_plugin(ent.effective_plan, pluginId);

// ── Counted limits (jobs / candidates / members) ─────────────────────────────

export interface LimitCheck {
    allowed: boolean;
    used: number;
    limit: number | null;
}

/** Count OPEN, non-trashed jobs — the "active jobs" a plan limits. */
export const count_active_jobs = async (orgId: string): Promise<number> => {
    const [row] = await db
        .select({ count: sql<number>`count(*)` })
        .from(job_listings)
        .where(
            and(
                eq(job_listings.organization, orgId),
                eq(job_listings.status, "OPEN"),
                isNull(job_listings.deleted_at),
            ),
        );
    return Number(row?.count ?? 0);
};

/**
 * May the org publish one more job? Counts current OPEN jobs; drafts
 * never count. Check-then-act: two simultaneous publishes at exactly
 * the limit could both pass — the window is one request and the next
 * publish is blocked, so the overshoot is bounded at +1 and self-heals.
 */
export const check_active_job_limit = async (
    orgId: string,
    ent?: OrgEntitlements,
): Promise<LimitCheck> => {
    const entitlements = ent ?? (await get_org_entitlements(orgId));
    const limit = entitlements.limits.active_jobs;
    const used = await count_active_jobs(orgId);
    return { allowed: limit === null || used < limit, used, limit };
};

/** Count non-trashed candidates in the org. */
export const count_candidates = async (orgId: string): Promise<number> => {
    const [row] = await db
        .select({ count: sql<number>`count(*)` })
        .from(candidates)
        .where(
            and(
                eq(candidates.organization, orgId),
                isNull(candidates.deleted_at),
            ),
        );
    return Number(row?.count ?? 0);
};

/**
 * May a recruiter add one more candidate? Recruiter-side creation
 * (quick-add, CSV import) is hard-blocked at the cap; public
 * applications are soft-capped instead (always accepted — see
 * docs/billing.md), so this check is only for recruiter seams.
 */
export const check_candidate_limit = async (
    orgId: string,
    ent?: OrgEntitlements,
): Promise<LimitCheck> => {
    const entitlements = ent ?? (await get_org_entitlements(orgId));
    const limit = entitlements.limits.candidates;
    const used = await count_candidates(orgId);
    return { allowed: limit === null || used < limit, used, limit };
};

/**
 * Count org members the way the settings members UI does: Clerk
 * memberships + pending invitations (a pending invite already holds
 * a seat). Server-side that is the Clerk Backend API. If Clerk is
 * unreachable, fall back to the local membership mirror (pending
 * invitations are not mirrored, so the fallback can undercount —
 * but the invite call itself would fail against Clerk anyway).
 */
export const count_members = async (orgId: string): Promise<number> => {
    try {
        const { clerkClient } = await import("@clerk/nextjs/server");
        const client = await clerkClient();
        const [memberships, invitations] = await Promise.all([
            client.organizations.getOrganizationMembershipList({
                organizationId: orgId,
                limit: 1,
            }),
            client.organizations.getOrganizationInvitationList({
                organizationId: orgId,
                status: ["pending"],
                limit: 1,
            }),
        ]);
        return memberships.totalCount + invitations.totalCount;
    } catch (err) {
        console.error(
            `[billing] Clerk member count failed for org ${orgId}, falling back to local membership mirror:`,
            err,
        );
        const [row] = await db
            .select({ count: sql<number>`count(*)` })
            .from(organization_member)
            .where(eq(organization_member.organization_id, orgId));
        return Number(row?.count ?? 0);
    }
};

/**
 * May the org invite one more member? Counts memberships + pending
 * invitations. On downgrade nobody is removed — invites stay blocked
 * until the org is under its cap.
 */
export const check_member_limit = async (
    orgId: string,
    ent?: OrgEntitlements,
): Promise<LimitCheck> => {
    const entitlements = ent ?? (await get_org_entitlements(orgId));
    const limit = entitlements.limits.members;
    const used = await count_members(orgId);
    return { allowed: limit === null || used < limit, used, limit };
};

// ── Metered usage (AI scores) ────────────────────────────────────────────────

export const AI_SCORES_METRIC = "ai_scores";

export interface UsageSnapshot {
    metric: string;
    used: number;
    /** null = unlimited (usage still counted for visibility). */
    limit: number | null;
    period_start: Date;
    period_end: Date;
}

/** Current-period usage for one metric (0 when no counter row exists). */
export const get_usage = async (
    orgId: string,
    metric: string,
    ent?: OrgEntitlements,
): Promise<UsageSnapshot> => {
    const entitlements = ent ?? (await get_org_entitlements(orgId));
    const [row] = await db
        .select({ count: org_usage.count })
        .from(org_usage)
        .where(
            and(
                eq(org_usage.organization, orgId),
                eq(org_usage.metric, metric),
                eq(org_usage.period_start, entitlements.usage_period_start),
            ),
        )
        .limit(1);
    return {
        metric,
        used: row?.count ?? 0,
        limit: entitlements.limits.ai_scores_monthly,
        period_start: entitlements.usage_period_start,
        period_end: entitlements.usage_period_end,
    };
};

/**
 * Consume one unit of the org's monthly AI allowance. One unit covers
 * one AI operation: an application scored (dual-scorer Google+OpenAI
 * still counts once), one platform resume parse/summarize, or one
 * Claude screening-question generation. Returns false when the
 * period's allowance is exhausted — the caller skips the AI call
 * (applications are still accepted; only the AI step is skipped).
 * Unlimited plans always succeed; usage is still counted.
 *
 * Atomic: the counter row is locked (SELECT ... FOR UPDATE) inside a
 * transaction, so concurrent consumers can never overspend the limit.
 * A failed AI call after a successful consume does not refund the
 * unit (the provider key was still spent on the attempt's request).
 */
export const consume_ai_score = async (
    orgId: string,
    ent?: OrgEntitlements,
): Promise<boolean> => {
    const entitlements = ent ?? (await get_org_entitlements(orgId));
    const limit = entitlements.limits.ai_scores_monthly;
    const periodStart = entitlements.usage_period_start;

    return db.transaction(async (trx) => {
        await trx
            .insert(org_usage)
            .values({
                organization: orgId,
                metric: AI_SCORES_METRIC,
                period_start: periodStart,
                count: 0,
            })
            .onDuplicateKeyUpdate({ set: { count: sql`count` } });

        const [row] = await trx
            .select({ id: org_usage.id, count: org_usage.count })
            .from(org_usage)
            .where(
                and(
                    eq(org_usage.organization, orgId),
                    eq(org_usage.metric, AI_SCORES_METRIC),
                    eq(org_usage.period_start, periodStart),
                ),
            )
            .for("update");

        if (!row) return false;
        if (limit !== null && row.count >= limit) return false;

        await trx
            .update(org_usage)
            .set({ count: row.count + 1 })
            .where(eq(org_usage.id, row.id));
        return true;
    });
};

// ── Honest, actionable limit messages (shared by every seam) ────────────────

export const active_job_limit_message = (check: LimitCheck): string =>
    `Your plan allows ${format_limit(check.limit)} active jobs and you have ${check.used} open. Close or archive a job, or upgrade in Settings → Billing.`;

export const candidate_limit_message = (check: LimitCheck): string =>
    `Your plan allows ${format_limit(check.limit)} candidates and you have ${check.used}. Move candidates to Trash to free space, or upgrade in Settings → Billing.`;

export const member_limit_message = (check: LimitCheck): string =>
    `Your plan allows ${format_limit(check.limit)} team members (including pending invitations) and you have ${check.used}. Revoke a pending invitation or remove a member, or upgrade in Settings → Billing.`;

export const feature_upgrade_message = (feature: PlanFeatureKey): string =>
    `${PLAN_FEATURE_LABELS[feature]} is available on the ${PLANS[min_plan_for_feature(feature)].name} plan. Upgrade in Settings → Billing.`;

export const ai_scores_exhausted_message = (usage: UsageSnapshot): string =>
<<<<<<< Updated upstream
<<<<<<< Updated upstream
    `Your plan's AI scores for this period are used up (${usage.used}/${format_limit(usage.limit)}). They reset on ${usage.period_end.toISOString().slice(0, 10)}, or upgrade in Settings → Billing.`;
=======
    `Your plan's AI scores for this period are used up (${usage.used}/${format_limit(usage.limit)}). They reset on ${usage.period_end.toISOString().slice(0, 10)}, or upgrade in Settings → Billing.`;
>>>>>>> Stashed changes
=======
    `Your plan's AI scores for this period are used up (${usage.used}/${format_limit(usage.limit)}). They reset on ${usage.period_end.toISOString().slice(0, 10)}, or upgrade in Settings → Billing.`;
>>>>>>> Stashed changes
