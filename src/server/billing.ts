import "server-only";

import { db } from "@/drizzle";
import { organization, job_listings, candidates, organization_member } from "@/drizzle/schema";
import { eq, and, isNull, count } from "drizzle-orm";
import { getPlan, type PlanId, type PlanLimits } from "@/lib/billing/plans";

/**
 * Current plan for an organization.
 *
 * Today this reads a simple column (or defaults to free). When Clerk Billing
 * is enabled, replace the body with a lookup of the org's active subscription
 * / plan from Clerk (auth().has({ plan }) or a stored webhook-synced value).
 */
export async function getOrgPlan(orgId: string): Promise<PlanId> {
    // TODO: read from organization.plan or a billing table once the column exists.
    // For now every org is on free until the schema migration lands and
    // a plan is assigned (manually or via Clerk Billing webhook).
    const row = await db
        .select({ clerk_id: organization.clerk_id })
        .from(organization)
        .where(eq(organization.clerk_id, orgId))
        .limit(1);

    if (!row.length) return "free";
    // Placeholder — once `plan` column exists, return row[0].plan ?? "free"
    return "free";
}

export type LimitCheckResult =
    | { allowed: true }
    | { allowed: false; reason: string; limit: number | null; current: number };

async function countOpenJobs(orgId: string): Promise<number> {
    const [row] = await db
        .select({ value: count() })
        .from(job_listings)
        .where(and(eq(job_listings.organization, orgId), isNull(job_listings.deleted_at)));
    return Number(row?.value ?? 0);
}

async function countCandidates(orgId: string): Promise<number> {
    const [row] = await db
        .select({ value: count() })
        .from(candidates)
        .where(and(eq(candidates.organization, orgId), isNull(candidates.deleted_at)));
    return Number(row?.value ?? 0);
}

async function countMembers(orgId: string): Promise<number> {
    const [row] = await db
        .select({ value: count() })
        .from(organization_member)
        .where(eq(organization_member.organization_id, orgId));
    return Number(row?.value ?? 0);
}

/**
 * Check whether the organization is allowed to create another open job.
 */
export async function checkCanCreateJob(orgId: string): Promise<LimitCheckResult> {
    const plan = getPlan(await getOrgPlan(orgId));
    const limit = plan.limits.max_open_jobs;
    if (limit === null) return { allowed: true };

    const current = await countOpenJobs(orgId);
    if (current >= limit) {
        return {
            allowed: false,
            reason: `${plan.name} plan is limited to ${limit} open jobs.`,
            limit,
            current,
        };
    }
    return { allowed: true };
}

/**
 * Check whether the organization can add another candidate.
 */
export async function checkCanAddCandidate(orgId: string): Promise<LimitCheckResult> {
    const plan = getPlan(await getOrgPlan(orgId));
    const limit = plan.limits.max_candidates;
    if (limit === null) return { allowed: true };

    const current = await countCandidates(orgId);
    if (current >= limit) {
        return {
            allowed: false,
            reason: `${plan.name} plan is limited to ${limit.toLocaleString()} candidates.`,
            limit,
            current,
        };
    }
    return { allowed: true };
}

/**
 * Check whether the organization can invite another member.
 */
export async function checkCanInviteMember(orgId: string): Promise<LimitCheckResult> {
    const plan = getPlan(await getOrgPlan(orgId));
    const limit = plan.limits.max_members;
    if (limit === null) return { allowed: true };

    const current = await countMembers(orgId);
    if (current >= limit) {
        return {
            allowed: false,
            reason: `${plan.name} plan is limited to ${limit} members.`,
            limit,
            current,
        };
    }
    return { allowed: true };
}

/**
 * Feature flag style checks (boolean capabilities).
 */
export async function hasFeature(
    orgId: string,
    feature: keyof Pick<
        PlanLimits,
        "automation_rules" | "job_syndication" | "background_checks" | "advanced_reports"
    >
): Promise<boolean> {
    const plan = getPlan(await getOrgPlan(orgId));
    return plan.limits[feature];
}
