// ─────────────────────────────────────────────────────────────────────────────
// Billing server actions — Settings → Billing (Stripe Billing direct).
//
// Every action:
//   • takes the org from the Clerk session (requirePermission returns
//     it) — a client-supplied orgId is never accepted;
//   • requires `billing:manage` (org:admin only), so only admins can
//     view or change billing;
//   • returns plain-JSON results ({ok:true,...} | {ok:false,error}) —
//     dates cross the server→client boundary as ISO strings.
//
// org_billing is the source of truth for entitlements; Stripe is only
// touched here to start Checkout / the Customer Portal. Subscription
// state changes arrive via the Stripe webhook (retrieve-then-upsert),
// never from these actions' return values.
// ─────────────────────────────────────────────────────────────────────────────
"use server";

import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { org_billing, organization } from "@/drizzle/schema";
import {
    PLANS,
    PURCHASABLE_PLANS,
    type BillingInterval,
    type PlanKey,
} from "@/lib/billing/plans";
import {
    get_stripe,
    interval_from_stripe_price_id,
    is_billing_configured,
    stripe_price_id,
} from "@/lib/billing/stripe";
import {
    ensure_org_trial_billing,
    get_org_billing_row,
    type BillingStatus,
} from "@/server/billing/queries";
import {
    AI_SCORES_METRIC,
    count_active_jobs,
    count_candidates,
    count_members,
    get_org_entitlements,
    get_usage,
} from "@/server/billing/entitlements";
import { db_count_active_api_keys } from "@/server/queries/drizzle/api-key-queries";
import { requirePermission } from "@/server/permissions";

export type BillingOverview = {
    plan: PlanKey;
    status: BillingStatus;
    effective_plan: PlanKey;
    trial_end: string | null;
    grace_until: string | null;
    current_period_end: string | null;
    cancel_at_period_end: boolean;
    has_stripe_customer: boolean;
    has_stripe_subscription: boolean;
    stripe_configured: boolean;
    current_interval: BillingInterval | null;
    usage: {
        active_jobs: { used: number; limit: number | null };
        candidates: { used: number; limit: number | null };
        members: { used: number; limit: number | null };
        ai_scores: { used: number; limit: number | null; period_end: string };
        api_keys: { used: number; limit: number | null };
    };
};

type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };
type UrlResult = { ok: true; url: string } | { ok: false; error: string };

const CheckoutInputSchema = z.object({
    plan: z.enum(["starter", "pro"]),
    interval: z.enum(["monthly", "annual"]),
});

const BILLING_NOT_CONFIGURED =
    "Billing is not configured yet (missing Stripe keys). Your trial and plan limits still apply.";

/**
 * Public app origin for Stripe return URLs. Falls back to localhost
 * for local development — NEXT_PUBLIC_APP_URL must be set in
 * production or Checkout/Portal would send users to localhost.
 */
const app_url = (): string =>
    (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(
        /\/+$/,
        "",
    );

/** "Stripe request failed: <message>" for Stripe API errors, else null. */
const stripe_failure = (orgId: string, error: unknown): UrlResult | null => {
    if (!(error instanceof Stripe.errors.StripeError)) return null;
    console.error(`[billing] Stripe request failed for org ${orgId}:`, error);
    return { ok: false, error: `Stripe request failed: ${error.message}` };
};

/** Current plan, status, and usage for Settings → Billing. */
export async function get_billing_overview_action(): Promise<
    ActionResult<BillingOverview>
> {
    try {
        const { orgId } = await requirePermission("billing:manage");
        console.log(orgId);
        
        const [ent, row, activeJobs, candidatesUsed, membersUsed, apiKeysUsed] =
            await Promise.all([
                get_org_entitlements(orgId),
                get_org_billing_row(orgId),
                count_active_jobs(orgId),
                count_candidates(orgId),
                count_members(orgId),
                // Same "active key" definition as enforcement (non-revoked,
                // unexpired) so the meter matches what the plan counts.
                db_count_active_api_keys(orgId),
            ]);
        const aiScores = await get_usage(orgId, AI_SCORES_METRIC, ent);

        return {
            ok: true,
            data: {
                plan: ent.plan,
                status: ent.status,
                effective_plan: ent.effective_plan,
                trial_end: ent.trial_end?.toISOString() ?? null,
                grace_until: ent.grace_until?.toISOString() ?? null,
                current_period_end:
                    ent.current_period_end?.toISOString() ?? null,
                cancel_at_period_end: ent.cancel_at_period_end,
                has_stripe_customer: ent.has_stripe_customer,
                has_stripe_subscription: ent.has_stripe_subscription,
                stripe_configured: is_billing_configured(),
                current_interval: interval_from_stripe_price_id(
                    row?.stripe_price_id,
                ),
                usage: {
                    active_jobs: {
                        used: activeJobs,
                        limit: ent.limits.active_jobs,
                    },
                    candidates: {
                        used: candidatesUsed,
                        limit: ent.limits.candidates,
                    },
                    members: {
                        used: membersUsed,
                        limit: ent.limits.members,
                    },
                    ai_scores: {
                        used: aiScores.used,
                        limit: aiScores.limit,
                        period_end: aiScores.period_end.toISOString(),
                    },
                    api_keys: {
                        used: apiKeysUsed,
                        limit: ent.limits.api_keys,
                    },
                },
            },
        };
    } catch (err) {
        console.error("[billing] Failed to load billing overview:", err);
        return { ok: false, error: "Could not load billing" };
    }
}

/**
 * Start a Stripe Checkout session (subscription mode) for a plan.
 * Orgs already subscribed are sent to the Customer Portal instead —
 * plan changes go through Manage billing, never a second checkout.
 */
export async function create_checkout_session_action(
    plan: PlanKey,
    interval: BillingInterval,
): Promise<UrlResult> {
    try {
        const { orgId } = await requirePermission("billing:manage");
        // Free needs no checkout and Enterprise is provisioned manually —
        // only Starter/Pro are purchasable. Guard explicitly so the
        // caller gets an honest message instead of a schema error.
        if (plan === "enterprise") {
            return {
                ok: false,
                error: "Enterprise is provisioned manually — contact sales to set it up.",
            };
        }
        if (!PURCHASABLE_PLANS.includes(plan)) {
            return {
                ok: false,
                error: "The Free plan doesn't need checkout — you're already on it when no subscription is active.",
            };
        }
        const parsed = CheckoutInputSchema.safeParse({ plan, interval });
        if (!parsed.success) {
            return {
                ok: false,
                error: parsed.error.issues[0]?.message ?? "Invalid plan",
            };
        }
        const { plan: planKey, interval: billingInterval } = parsed.data;

        if (!is_billing_configured()) {
            return { ok: false, error: BILLING_NOT_CONFIGURED };
        }
        const price = stripe_price_id(planKey, billingInterval);
        if (!price) {
            const envName =
                PLANS[planKey].stripe_price_env?.[billingInterval] ??
                "(no Stripe price env for this plan)";
            return {
                ok: false,
                error: `Stripe price is not configured for ${PLANS[planKey].name} (${billingInterval}): set ${envName}.`,
            };
        }

        let row = await get_org_billing_row(orgId);
        if (
            row?.stripe_subscription_id &&
            (row.status === "active" ||
                row.status === "trialing" ||
                row.status === "past_due")
        ) {
            return {
                ok: false,
                error: "You already have a subscription. Use Manage billing to change plans.",
            };
        }

        const stripe = get_stripe();
        try {
            // Ensure the org has a Stripe customer, persisted on the
            // billing row so the webhook can resolve org by customer.
            if (!row) {
                await ensure_org_trial_billing(orgId);
                row = await get_org_billing_row(orgId);
            }
            if (!row) {
                throw new Error(
                    `[billing] org_billing row missing for org ${orgId} after ensure_org_trial_billing`,
                );
            }
            let customerId = row.stripe_customer_id;
            if (!customerId) {
                const [org] = await db
                    .select({ name: organization.name })
                    .from(organization)
                    .where(eq(organization.clerk_id, orgId))
                    .limit(1);
                const customer = await stripe.customers.create({
                    name: org?.name,
                    metadata: { organization_id: orgId },
                });
                customerId = customer.id;
                await db
                    .update(org_billing)
                    .set({ stripe_customer_id: customerId })
                    .where(eq(org_billing.organization, orgId));
            }

            // Carry the no-card app trial into Stripe: charging starts
            // exactly when the app trial ends. Stripe rejects a
            // trial_end too close to now, so within 48h of the trial
            // ending we omit it and let checkout start billing
            // immediately rather than fail.
            const ent = await get_org_entitlements(orgId);
            const trialEndEpoch =
                ent.status === "trialing" &&
                !ent.has_stripe_subscription &&
                ent.trial_end &&
                ent.trial_end.getTime() > Date.now() + 48 * 60 * 60 * 1000
                    ? Math.floor(ent.trial_end.getTime() / 1000)
                    : undefined;

            const base = app_url();
            const session = await stripe.checkout.sessions.create({
                mode: "subscription",
                customer: customerId,
                line_items: [{ price, quantity: 1 }],
                success_url: `${base}/settings/billing?checkout=success`,
                cancel_url: `${base}/settings/billing?checkout=canceled`,
                metadata: { organization_id: orgId },
                subscription_data: {
                    metadata: { organization_id: orgId },
                    ...(trialEndEpoch ? { trial_end: trialEndEpoch } : {}),
                },
                allow_promotion_codes: true,
            });
            if (!session.url) {
                return {
                    ok: false,
                    error: "Stripe did not return a checkout URL",
                };
            }
            return { ok: true, url: session.url };
        } catch (err) {
            const failure = stripe_failure(orgId, err);
            if (failure) return failure;
            throw err;
        }
    } catch (err) {
        console.error("[billing] Failed to create checkout session:", err);
        return { ok: false, error: "Could not start checkout" };
    }
}

/** Open the Stripe Customer Portal (plan changes, payment method, cancel). */
export async function create_portal_session_action(): Promise<UrlResult> {
    try {
        const { orgId } = await requirePermission("billing:manage");
        if (!is_billing_configured()) {
            return { ok: false, error: BILLING_NOT_CONFIGURED };
        }
        const row = await get_org_billing_row(orgId);
        if (!row?.stripe_customer_id) {
            return {
                ok: false,
                error: "No billing account yet — subscribe to a plan first.",
            };
        }
        try {
            const session = await get_stripe().billingPortal.sessions.create({
                customer: row.stripe_customer_id,
                return_url: `${app_url()}/settings/billing`,
            });
            return { ok: true, url: session.url };
        } catch (err) {
            const failure = stripe_failure(orgId, err);
            if (failure) return failure;
            throw err;
        }
    } catch (err) {
        console.error("[billing] Failed to create portal session:", err);
        return { ok: false, error: "Could not open billing portal" };
    }
<<<<<<< Updated upstream
<<<<<<< Updated upstream
}
=======
}
>>>>>>> Stashed changes
=======
}
>>>>>>> Stashed changes
