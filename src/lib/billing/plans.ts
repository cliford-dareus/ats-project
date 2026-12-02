// ─────────────────────────────────────────────────────────────────────────────
// Billing plan config — the SINGLE source of truth for plans, prices,
// limits, and feature gates.
//
// Both the public pricing page and every server-side enforcement check
// read from this module, so the marketing page can never again promise a
// limit or feature the code does not enforce.
//
// This file is pure data + pure helpers: no env reads, no DB, no Clerk —
// it is safe to import from client components. Stripe price IDs are
// resolved from env in @/lib/billing/stripe (server-only).
//
// Plan model (the org owner's original definitions):
//   • Free / Starter / Pro / Enterprise, with caps on open jobs,
//     candidates, members, and monthly AI scores.
//   • Every org gets a 14-day Pro trial, no card required; afterwards
//     Free limits apply until the org subscribes.
//   • AI allowance is one monthly counter ("AI scores"): AI scoring
//     (1 per application scored), platform resume parsing/summarizing
//     (1 per operation), and Claude screening-question generation
//     (1 per generation) all draw from it. Scoring runs on the org's
//     own provider keys, but the allowance meters it on every tier.
//   • Enterprise is provisioned manually (no self-serve checkout).
//
// Limits use `null` to mean unlimited.
// ─────────────────────────────────────────────────────────────────────────────

export type PlanKey = "free" | "starter" | "pro" | "enterprise";
export type BillingInterval = "monthly" | "annual";

export type PlanFeatureKey =
    | "automation_rules"
    | "job_syndication"
    | "background_checks"
    | "advanced_reports"
    | "chat_notifications"
    | "outbound_webhooks"
    | "docusign"
    | "sso";

export interface PlanLimits {
    /** Max OPEN (non-trashed) jobs. null = unlimited. Drafts never count. */
    active_jobs: number | null;
    /** Max non-trashed candidates. null = unlimited. */
    candidates: number | null;
    /** Max org members (memberships + pending invitations). null = unlimited. */
    members: number | null;
    /** Monthly AI allowance (scores / parses / generations). null = unlimited. */
    ai_scores_monthly: number | null;
    /** Max active inbound API keys. 0 = API access not included. null = unlimited. */
    api_keys: number | null;
}

export interface PlanConfig {
    key: PlanKey;
    name: string;
    tagline: string;
    /**
     * Display price per month, in USD cents, by billing interval.
     * Annual is the per-month equivalent of the yearly price (10× the
     * monthly price, i.e. two months free), rounded to whole dollars.
     * null = custom pricing (Enterprise — contact sales).
     */
    price_cents: Record<BillingInterval, number> | null;
    limits: PlanLimits;
    features: Record<PlanFeatureKey, boolean>;
    /** Honest, code-backed feature bullets for the pricing page + settings. */
    display_features: string[];
    /**
     * Env var holding this plan's Stripe price id, by interval.
     * null = not purchasable via Checkout (Free needs none; Enterprise
     * is provisioned manually).
     */
    stripe_price_env: Record<BillingInterval, string> | null;
    highlighted?: boolean;
    badge?: string;
}

/** Length of the no-card trial every org gets, in days. */
export const TRIAL_DAYS = 14;
/** Plan whose entitlements apply during the trial. */
export const TRIAL_PLAN: PlanKey = "pro";
/** Days of full entitlements after a failed payment before Free limits apply. */
export const PAST_DUE_GRACE_DAYS = 7;

export const PLANS: Record<PlanKey, PlanConfig> = {
    free: {
        key: "free",
        name: "Free",
        tagline: "For trying the product with a small team.",
        price_cents: { monthly: 0, annual: 0 },
        limits: {
            active_jobs: 3,
            candidates: 100,
            members: 3,
            ai_scores_monthly: 50,
            api_keys: 0,
        },
        features: {
            automation_rules: false,
            job_syndication: false,
            background_checks: false,
            advanced_reports: false,
            chat_notifications: false,
            outbound_webhooks: false,
            docusign: false,
            sso: false,
        },
        display_features: [
            "3 active job postings",
            "Up to 100 candidates",
            "Up to 3 team members",
            "50 AI scores / month",
            "Drag-and-drop candidate pipeline",
            "Branded careers page",
            "Screening questions",
            "Candidate email loops & templates",
            "Basic reports overview",
        ],
        stripe_price_env: null,
    },
    starter: {
        key: "starter",
        name: "Starter",
        tagline: "For small teams hiring regularly.",
        price_cents: { monthly: 4900, annual: 4100 },
        limits: {
            active_jobs: 15,
            candidates: 1000,
            members: 10,
            ai_scores_monthly: 500,
            api_keys: 3,
        },
        features: {
            automation_rules: true,
            job_syndication: true,
            background_checks: false,
            advanced_reports: true,
            chat_notifications: true,
            outbound_webhooks: false,
            docusign: false,
            sso: false,
        },
        display_features: [
            "15 active job postings",
            "Up to 1,000 candidates",
            "Up to 10 team members",
            "500 AI scores / month",
            "Automation rules",
            "Job syndication — Indeed feed & Google for Jobs",
            "Slack & Teams notifications",
            "Advanced reports & CSV exports",
            "API access (3 keys)",
            "Everything in Free",
        ],
        stripe_price_env: {
            monthly: "STRIPE_PRICE_STARTER_MONTHLY",
            annual: "STRIPE_PRICE_STARTER_ANNUAL",
        },
    },
    pro: {
        key: "pro",
        name: "Pro",
        tagline: "For growing companies with multiple open roles.",
        price_cents: { monthly: 14900, annual: 12400 },
        limits: {
            active_jobs: 50,
            candidates: 10000,
            members: 50,
            ai_scores_monthly: 5000,
            api_keys: 10,
        },
        features: {
            automation_rules: true,
            job_syndication: true,
            background_checks: true,
            advanced_reports: true,
            chat_notifications: true,
            outbound_webhooks: true,
            docusign: true,
            sso: false,
        },
        display_features: [
            "50 active job postings",
            "Up to 10,000 candidates",
            "Up to 50 team members",
            "5,000 AI scores / month",
            "Background checks (Checkr & Sterling)",
            "DocuSign offer letters",
            "Outbound webhooks",
            "API access (10 keys)",
            "Everything in Starter",
        ],
        stripe_price_env: {
            monthly: "STRIPE_PRICE_PRO_MONTHLY",
            annual: "STRIPE_PRICE_PRO_ANNUAL",
        },
        highlighted: true,
        badge: "Most Popular",
    },
    enterprise: {
        key: "enterprise",
        name: "Enterprise",
        tagline: "Custom limits, SSO, and support. Contact sales.",
        price_cents: null,
        limits: {
            active_jobs: null,
            candidates: null,
            members: null,
            ai_scores_monthly: null,
            api_keys: null,
        },
        features: {
            automation_rules: true,
            job_syndication: true,
            background_checks: true,
            advanced_reports: true,
            chat_notifications: true,
            outbound_webhooks: true,
            docusign: true,
            sso: true,
        },
        display_features: [
            "Unlimited job postings, candidates & members",
            "Unlimited AI scores",
            "SSO (SAML / OIDC)",
            "Unlimited API keys",
            "Everything in Pro",
            "Custom limits & support",
        ],
        stripe_price_env: null,
    },
};

export const PLAN_ORDER: PlanKey[] = ["free", "starter", "pro", "enterprise"];

/** Plans purchasable through Stripe Checkout (Free needs none; Enterprise is manual). */
export const PURCHASABLE_PLANS: PlanKey[] = ["starter", "pro"];

export const is_plan_key = (value: unknown): value is PlanKey =>
    value === "free" ||
    value === "starter" ||
    value === "pro" ||
    value === "enterprise";

/** Plan config for a stored/unknown key — unknown keys resolve to Free. */
export const get_plan = (key: string | null | undefined): PlanConfig =>
    is_plan_key(key) ? PLANS[key] : PLANS.free;

/** "Unlimited" for null limits, else the grouped number. */
export const format_limit = (value: number | null): string =>
    value === null ? "Unlimited" : value.toLocaleString();

/** Human label for a plan feature, for upgrade prompts. */
export const PLAN_FEATURE_LABELS: Record<PlanFeatureKey, string> = {
    automation_rules: "Automation rules",
    job_syndication: "Job syndication",
    background_checks: "Background checks",
    advanced_reports: "Advanced reports & exports",
    chat_notifications: "Slack & Teams notifications",
    outbound_webhooks: "Outbound webhooks",
    docusign: "DocuSign offer letters",
    sso: "SSO",
};

/** Cheapest plan that includes a feature — for "available on Pro" copy. */
export const min_plan_for_feature = (feature: PlanFeatureKey): PlanKey => {
    for (const key of PLAN_ORDER) {
        if (PLANS[key].features[feature]) return key;
    }
    return "enterprise";
};

// ── Plugin → plan feature mapping ────────────────────────────────────────────
// Plugins absent from this map are available on every plan (email,
// scheduling, video, SMS/WhatsApp messaging, and the AI plugins — AI
// work is metered by the monthly AI allowance instead of tier-gated).
// A plugin in the map can only be enabled — and only fires at worker
// dispatch time — when the org's effective plan includes the feature.
export const PLUGIN_PLAN_FEATURE: Record<string, PlanFeatureKey> = {
    indeed: "job_syndication",
    linkedin: "job_syndication",
    "slack-notify": "chat_notifications",
    "teams-notify": "chat_notifications",
    checkr: "background_checks",
    sterling: "background_checks",
    docusign: "docusign",
};

/** True when `plan` may run `pluginId` (unmapped plugins: every plan). */
export const plan_allows_plugin = (plan: PlanKey, pluginId: string): boolean => {
    const feature = PLUGIN_PLAN_FEATURE[pluginId];
    if (!feature) return true;
    return PLANS[plan].features[feature];
};

/** Format a cents amount as a whole-dollar display price ("$49"). */
export const format_price = (cents: number): string =>
    `$${Math.round(cents / 100)}`;
