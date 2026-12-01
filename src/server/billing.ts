import "server-only";

// ───────────────────────────────────────────────────────────────────────────────
// Compatibility shim for the original billing foundation on this branch.
//
// The shipped implementation lives in:
//   • Plan definitions:  src/lib/billing/plans.ts
//   • Entitlements:      src/server/billing/entitlements.ts
//   • Stripe sync:       src/app/api/webhooks/stripe/route.ts
//   • Checkout/portal:   src/server/actions/billing-actions.ts
//
// The helpers below keep the foundation's names working, mapped onto the
// real entitlements. Prefer importing the entitlements module directly in
// new code. Note the plan model changed: plans are now
// starter | growth | scale (matching the pricing page), members and
// candidates are not capped, and AI usage is metered in credits.
// ───────────────────────────────────────────────────────────────────────────────

import {
    check_active_job_limit,
    get_org_entitlements,
    has_plan_feature,
} from "@/server/billing/entitlements";
import type { PlanFeatureKey, PlanKey } from "@/lib/billing/plans";

export {
    get_org_entitlements,
    check_active_job_limit,
    consume_ai_credit,
    get_usage,
    has_plan_feature,
    plugin_allowed,
    count_active_jobs,
    active_job_limit_message,
    feature_upgrade_message,
    ai_credits_exhausted_message,
} from "@/server/billing/entitlements";
export type {
    OrgEntitlements,
    ActiveJobLimitCheck,
    UsageSnapshot,
} from "@/server/billing/entitlements";

/**
 * The plan whose limits/features currently apply to the org
 * (trial → growth; past-due grace → stored plan; expired/canceled → starter).
 */
export async function getOrgPlan(orgId: string): Promise<PlanKey> {
    const entitlements = await get_org_entitlements(orgId);
    return entitlements.effective_plan;
}

export type LimitCheckResult =
    | { allowed: true }
    | { allowed: false; reason: string; limit: number | null; current: number };

export async function checkCanCreateJob(orgId: string): Promise<LimitCheckResult> {
    const check = await check_active_job_limit(orgId);
    if (check.allowed) return { allowed: true };
    return {
        allowed: false,
        reason: "Active job limit reached for the current plan.",
        limit: check.limit,
        current: check.used,
    };
}

/** The shipped plans do not cap candidates; applications are never blocked. */
export async function checkCanAddCandidate(
    _orgId: string,
): Promise<LimitCheckResult> {
    return { allowed: true };
}

/** The shipped plans do not cap members ("no per-seat penalties"). */
export async function checkCanInviteMember(
    _orgId: string,
): Promise<LimitCheckResult> {
    return { allowed: true };
}

const LEGACY_FEATURE_MAP: Record<string, PlanFeatureKey | "always"> = {
    automation_rules: "always",
    advanced_reports: "always",
    job_syndication: "syndication",
    background_checks: "background_checks",
};

export async function hasFeature(
    orgId: string,
    feature: string,
): Promise<boolean> {
    const mapped = LEGACY_FEATURE_MAP[feature] ?? feature;
    if (mapped === "always") return true;
    const entitlements = await get_org_entitlements(orgId);
    return has_plan_feature(entitlements, mapped as PlanFeatureKey);
}
