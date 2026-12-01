// ─────────────────────────────────────────────────────────────────────────────
// Billing plan config — the SINGLE source of truth for plans, prices,
// limits, and feature gates (feat: Stripe Billing + plan limits).
//
// Both the public pricing page and every server-side enforcement check
// read from this module, so the marketing page can never again promise a
// limit or feature the code does not enforce.
//
// This file is pure data + pure helpers: no env reads, no DB, no Clerk —
// it is safe to import from client components. Stripe price IDs are
// resolved from env in @/lib/billing/stripe (server-only).
//
// Product decisions baked in here (user-approved):
//   • Flat tiers, unlimited team members — no per-seat pricing.
//   • Every org gets a 14-day Growth trial, no card required.
//   • AI credits meter PLATFORM-key AI operations (the Gemini resume
//     parse/summarize path). AI scoring runs on the org's own plugin API
//     keys (BYOK), so it is a tier feature (Growth+), not metered.
// ─────────────────────────────────────────────────────────────────────────────

export type PlanKey = "starter" | "growth" | "scale";
export type BillingInterval = "monthly" | "annual";

export type PlanFeatureKey =
    | "ai_scoring"
    | "syndication"
    | "chat_notifications"
    | "outbound_webhooks"
    | "background_checks"
    | "docusign"
    | "sso";

export interface PlanLimits {
    /** Max OPEN (non-trashed) jobs. null = unlimited. Drafts never count. */
    active_jobs: number | null;
    /** Platform-key AI operations per usage period (resume parse/summarize). */
    ai_credits_monthly: number;
    /** Max non-revoked inbound API keys. 0 = API access not included. */
    api_keys: number;
}

export interface PlanConfig {
    key: PlanKey;
    name: string;
    tagline: string;
    /** Display price per month, in USD cents, by billing interval. */
    price_cents: Record<BillingInterval, number>;
    limits: PlanLimits;
    features: Record<PlanFeatureKey, boolean>;
    /** Honest, code-backed feature bullets for the pricing page + settings. */
    display_features: string[];
    /** Env var holding this plan's Stripe price id, by interval. */
    stripe_price_env: Record<BillingInterval, string>;
    highlighted?: boolean;
    badge?: string;
}

/** Length of the no-card trial every org gets, in days. */
export const TRIAL_DAYS = 14;
/** Plan whose entitlements apply during the trial. */
export const TRIAL_PLAN: PlanKey = "growth";
/** Days of full entitlements after a failed payment before Starter limits apply. */
export const PAST_DUE_GRACE_DAYS = 7;

export const PLANS: Record<PlanKey, PlanConfig> = {
    starter: {
        key: "starter",
        name: "Starter",
        tagline: "Ideal for early startups with 1 to 3 active open positions.",
        price_cents: { monthly: 9900, annual: 7900 },
        limits: { active_jobs: 3, ai_credits_monthly: 150, api_keys: 0 },
        features: {
            ai_scoring: false,
            syndication: false,
            chat_notifications: false,
            outbound_webhooks: false,
            background_checks: false,
            docusign: false,
            sso: false,
        },
        display_features: [
            "Up to 3 active job postings",
            "Drag-and-drop candidate pipeline",
            "AI resume parsing (150/mo)",
            "Branded careers page",
            "Screening questions",
            "Candidate email loops & templates",
            "Automations, reports & exports",
            "Unlimited team members",
        ],
        stripe_price_env: {
            monthly: "STRIPE_PRICE_STARTER_MONTHLY",
            annual: "STRIPE_PRICE_STARTER_ANNUAL",
        },
    },
    growth: {
        key: "growth",
        name: "Growth",
        tagline: "For fast-growing teams hiring continuously.",
        price_cents: { monthly: 24900, annual: 19900 },
        limits: { active_jobs: null, ai_credits_monthly: 1000, api_keys: 3 },
        features: {
            ai_scoring: true,
            syndication: true,
            chat_notifications: true,
            outbound_webhooks: false,
            background_checks: false,
            docusign: false,
            sso: false,
        },
        display_features: [
            "Unlimited active job postings",
            "AI resume scoring & screening (your API keys)",
            "AI resume parsing (1,000/mo)",
            "Job syndication — Indeed feed & Google for Jobs",
            "Slack & Teams notifications",
            "API access (3 keys)",
            "Everything in Starter",
            "Unlimited team members",
        ],
        stripe_price_env: {
            monthly: "STRIPE_PRICE_GROWTH_MONTHLY",
            annual: "STRIPE_PRICE_GROWTH_ANNUAL",
        },
        highlighted: true,
        badge: "Most Popular for SMBs",
    },
    scale: {
        key: "scale",
        name: "Scale",
        tagline: "For established organizations with multi-team hiring.",
        price_cents: { monthly: 49900, annual: 39900 },
        limits: { active_jobs: null, ai_credits_monthly: 5000, api_keys: 10 },
        features: {
            ai_scoring: true,
            syndication: true,
            chat_notifications: true,
            outbound_webhooks: true,
            background_checks: true,
            docusign: true,
            sso: true,
        },
        display_features: [
            "Everything in Growth",
            "AI resume parsing (5,000/mo)",
            "API access (10 keys)",
            "Outbound webhooks",
            "Background checks (Checkr & Sterling)",
            "DocuSign offer letters",
            "SSO (SAML / OIDC)",
            "Unlimited team members",
        ],
        stripe_price_env: {
            monthly: "STRIPE_PRICE_SCALE_MONTHLY",
            annual: "STRIPE_PRICE_SCALE_ANNUAL",
        },
    },
};

export const PLAN_ORDER: PlanKey[] = ["starter", "growth", "scale"];

export const is_plan_key = (value: unknown): value is PlanKey =>
    value === "starter" || value === "growth" || value === "scale";

/** Human label for a plan feature, for upgrade prompts. */
export const PLAN_FEATURE_LABELS: Record<PlanFeatureKey, string> = {
    ai_scoring: "AI resume scoring",
    syndication: "Job syndication",
    chat_notifications: "Slack & Teams notifications",
    outbound_webhooks: "Outbound webhooks",
    background_checks: "Background checks",
    docusign: "DocuSign offer letters",
    sso: "SSO",
};

/** Cheapest plan that includes a feature — for "available on Growth" copy. */
export const min_plan_for_feature = (feature: PlanFeatureKey): PlanKey => {
    for (const key of PLAN_ORDER) {
        if (PLANS[key].features[feature]) return key;
    }
    return "scale";
};

// ── Plugin → plan feature mapping ────────────────────────────────────────────
// Plugins absent from this map are available on every plan (email,
// scheduling, video, SMS/WhatsApp messaging). A plugin in the map can only
// be enabled — and only fires at worker dispatch time — when the org's
// effective plan includes the feature.
export const PLUGIN_PLAN_FEATURE: Record<string, PlanFeatureKey> = {
    indeed: "syndication",
    linkedin: "syndication",
    "slack-notify": "chat_notifications",
    "teams-notify": "chat_notifications",
    checkr: "background_checks",
    sterling: "background_checks",
    docusign: "docusign",
    google: "ai_scoring",
    "openai-scoring": "ai_scoring",
    "anthropic-screening": "ai_scoring",
};

/** True when `plan` may run `pluginId` (unmapped plugins: every plan). */
export const plan_allows_plugin = (plan: PlanKey, pluginId: string): boolean => {
    const feature = PLUGIN_PLAN_FEATURE[pluginId];
    if (!feature) return true;
    return PLANS[plan].features[feature];
};

/** Format a cents amount as a whole-dollar display price ("$99"). */
export const format_price = (cents: number): string =>
    `$${Math.round(cents / 100)}`;
