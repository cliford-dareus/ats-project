// ─────────────────────────────────────────────────────────────────────────────
// Stripe client + price mapping (Stripe Billing direct).
//
// Server-only by usage: this module reads STRIPE_SECRET_KEY and must
// never be imported from client components. It is imported by the
// webhook route, billing server actions, and the org-deletion path
// (all server-side). The BullMQ worker does NOT import it — worker
// entitlements come from the org_billing mirror, never from Stripe.
//
// When STRIPE_SECRET_KEY is unset, billing is "not configured":
// checkout/portal actions return an honest error and the Settings →
// Billing page says so, while trials and plan limits keep working from
// org_billing alone.
// ─────────────────────────────────────────────────────────────────────────────
import Stripe from "stripe";
import { PLANS, type BillingInterval, type PlanKey } from "./plans";

let client: Stripe | null = null;

/** True when a Stripe secret key is present in the environment. */
export const is_billing_configured = (): boolean =>
    Boolean(process.env.STRIPE_SECRET_KEY);

/**
 * Lazy Stripe client. Throws a clear error when unconfigured — callers
 * that must degrade gracefully check is_billing_configured() first.
 */
export const get_stripe = (): Stripe => {
    if (!client) {
        const key = process.env.STRIPE_SECRET_KEY;
        if (!key) {
            throw new Error(
                "Stripe is not configured (STRIPE_SECRET_KEY is unset)",
            );
        }
        client = new Stripe(key);
    }
    return client;
};

/** Stripe price id for a plan + interval, from env. Null when the plan has no Stripe price (Free/Enterprise) or the env var is unset. */
export const stripe_price_id = (
    plan: PlanKey,
    interval: BillingInterval,
): string | null => {
    const envName = PLANS[plan].stripe_price_env?.[interval];
    if (!envName) return null;
    const value = process.env[envName];
    return value && value.trim() !== "" ? value : null;
};

/**
 * Reverse map: Stripe price id → plan. Built from env on every call
 * (cheap, and correct after an env change + restart). Unknown price
 * ids return null — the webhook logs and ignores them rather than
 * crashing or guessing a plan.
 */
export const plan_from_stripe_price_id = (
    priceId: string | null | undefined,
): PlanKey | null => {
    if (!priceId) return null;
    for (const plan of Object.values(PLANS)) {
        for (const interval of ["monthly", "annual"] as BillingInterval[]) {
            if (stripe_price_id(plan.key, interval) === priceId) {
                return plan.key;
            }
        }
    }
    return null;
};

/** Interval for a Stripe price id, when it maps to a known plan price. */
export const interval_from_stripe_price_id = (
    priceId: string | null | undefined,
): BillingInterval | null => {
    if (!priceId) return null;
    for (const plan of Object.values(PLANS)) {
        for (const interval of ["monthly", "annual"] as BillingInterval[]) {
            if (stripe_price_id(plan.key, interval) === priceId) {
                return interval;
            }
        }
    }
    return null;
};

/**
 * Cancel a subscription immediately, best-effort. Used by org deletion:
 * a Stripe failure must never block removing the org's data, so errors
 * are logged and swallowed. No-op when billing is unconfigured or the
 * org has no subscription.
 */
export const cancel_stripe_subscription_best_effort = async (
    subscriptionId: string | null | undefined,
    organizationId: string,
): Promise<void> => {
    if (!subscriptionId || !is_billing_configured()) return;
    try {
        await get_stripe().subscriptions.cancel(subscriptionId);
        console.log(
            `[billing] Cancelled Stripe subscription ${subscriptionId} for deleted org ${organizationId}`,
        );
    } catch (error) {
        console.error(
            `[billing] Failed to cancel Stripe subscription ${subscriptionId} for org ${organizationId} (org deletion continues):`,
            error,
        );
    }
<<<<<<< Updated upstream
<<<<<<< Updated upstream
};
=======
};
>>>>>>> Stashed changes
=======
};
>>>>>>> Stashed changes
