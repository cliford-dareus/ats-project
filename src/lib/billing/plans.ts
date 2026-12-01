// ───────────────────────────────────────────────────────────────────────────────
// Billing plans and resource limits for multi-tenant ATS organizations.
//
// This is the source of truth for what each plan allows. Enforcement
// happens server-side (see src/server/billing.ts). The plan stored on
// the organization (or returned by Clerk Billing later) is looked up
// here to decide whether an action is allowed.
//
// Limits use `null` to mean unlimited.
// ───────────────────────────────────────────────────────────────────────────────

export type PlanId = "free" | "starter" | "pro" | "enterprise";

export type PlanLimits = {
    /** Maximum open (non-trashed) jobs. null = unlimited */
    max_open_jobs: number | null;
    /** Maximum candidates (non-trashed). null = unlimited */
    max_candidates: number | null;
    /** Maximum organization members. null = unlimited */
    max_members: number | null;
    /** Monthly AI resume scores. null = unlimited */
    max_ai_scores_per_month: number | null;
    /** Whether automation rules are available */
    automation_rules: boolean;
    /** Whether external job-board syndication (Indeed/LinkedIn) is available */
    job_syndication: boolean;
    /** Whether background checks (Checkr/Sterling) can be initiated */
    background_checks: boolean;
    /** Whether advanced reports / exports are available */
    advanced_reports: boolean;
};

export type Plan = {
    id: PlanId;
    name: string;
    description: string;
    /** Monthly price in USD cents. 0 = free. null = custom / contact sales */
    price_cents_monthly: number | null;
    limits: PlanLimits;
};

export const PLANS: Record<PlanId, Plan> = {
    free: {
        id: "free",
        name: "Free",
        description: "For trying the product with a small team.",
        price_cents_monthly: 0,
        limits: {
            max_open_jobs: 3,
            max_candidates: 100,
            max_members: 3,
            max_ai_scores_per_month: 50,
            automation_rules: false,
            job_syndication: false,
            background_checks: false,
            advanced_reports: false,
        },
    },
    starter: {
        id: "starter",
        name: "Starter",
        description: "For small teams hiring regularly.",
        price_cents_monthly: 4900,
        limits: {
            max_open_jobs: 15,
            max_candidates: 1000,
            max_members: 10,
            max_ai_scores_per_month: 500,
            automation_rules: true,
            job_syndication: true,
            background_checks: false,
            advanced_reports: true,
        },
    },
    pro: {
        id: "pro",
        name: "Pro",
        description: "For growing companies with multiple open roles.",
        price_cents_monthly: 14900,
        limits: {
            max_open_jobs: 50,
            max_candidates: 10000,
            max_members: 50,
            max_ai_scores_per_month: 5000,
            automation_rules: true,
            job_syndication: true,
            background_checks: true,
            advanced_reports: true,
        },
    },
    enterprise: {
        id: "enterprise",
        name: "Enterprise",
        description: "Custom limits, SSO, and support. Contact sales.",
        price_cents_monthly: null,
        limits: {
            max_open_jobs: null,
            max_candidates: null,
            max_members: null,
            max_ai_scores_per_month: null,
            automation_rules: true,
            job_syndication: true,
            background_checks: true,
            advanced_reports: true,
        },
    },
};

export const DEFAULT_PLAN_ID: PlanId = "free";

export const getPlan = (id: string | null | undefined): Plan => {
    if (id && id in PLANS) return PLANS[id as PlanId];
    return PLANS[DEFAULT_PLAN_ID];
};

export const formatLimit = (value: number | null): string =>
    value === null ? "Unlimited" : value.toLocaleString();
