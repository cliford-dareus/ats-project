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
// new code. Plans are free | starter | pro | enterprise with caps on
// open jobs, candidates, members, and monthly AI scores.
// ───────────────────────────────────────────────────────────────────────────────

import {
    check_active_job_limit,
    check_candidate_limit,
    check_member_limit,
    get_org_entitlements,
    has_plan_feature,
} from "@/server/billing/entitlements";
import type { PlanFeatureKey, PlanKey } from "@/lib/billing/plans";

export {
    get_org_entitlements,
    check_active_job_limit,
    check_candidate_limit,
    check_member_limit,
    consume_ai_score,
    get_usage,
    has_plan_feature,
    plugin_allowed,
    count_active_jobs,
    count_candidates,
    count_members,
    active_job_limit_message,
    candidate_limit_message,
    member_limit_message,
    feature_upgrade_message,
    ai_scores_exhausted_message,
} from "@/server/billing/entitlements";
export type {
    OrgEntitlements,
    LimitCheck,
    UsageSnapshot,
} from "@/server/billing/entitlements";

/** Back-compat alias for the job-limit check shape. */
export type ActiveJobLimitCheck = import("@/server/billing/entitlements").LimitCheck;

/**
 * The plan whose limits/features currently apply to the org
 * (trial → pro; past-due grace → stored plan; expired/canceled → free).
 */
export async function getOrgPlan(orgId: string): Promise<PlanKey> {
    const entitlements = await get_org_entitlements(orgId);
    return entitlements.effective_plan;
}

export type LimitCheckResult =
    | { allowed: true }
    | { allowed: false; reason: string; limit: number | null; current: number };

const to_limit_check_result = (
    check: { allowed: boolean; used: number; limit: number | null },
    reason: string,
): LimitCheckResult =>
    check.allowed
        ? { allowed: true }
        : {
              allowed: false,
              reason,
              limit: check.limit,
              current: check.used,
          };

export async function checkCanCreateJob(orgId: string): Promise<LimitCheckResult> {
    return to_limit_check_result(
        await check_active_job_limit(orgId),
        "Active job limit reached for the current plan.",
    );
}

/**
 * Recruiter-side candidate creation check (quick-add / import).
 * Public applications are soft-capped and never blocked, so this is
 * only for recruiter seams.
 */
export async function checkCanAddCandidate(
    orgId: string,
): Promise<LimitCheckResult> {
    return to_limit_check_result(
        await check_candidate_limit(orgId),
        "Candidate limit reached for the current plan.",
    );
}

/** Member check — memberships + pending invitations count against the cap. */
export async function checkCanInviteMember(
    orgId: string,
): Promise<LimitCheckResult> {
    return to_limit_check_result(
        await check_member_limit(orgId),
        "Member limit reached for the current plan.",
    );
}

export async function hasFeature(
    orgId: string,
    feature: string,
): Promise<boolean> {
    const entitlements = await get_org_entitlements(orgId);
    return has_plan_feature(entitlements, feature as PlanFeatureKey);
}
