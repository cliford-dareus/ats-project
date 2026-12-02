// ─────────────────────────────────────────────────────────────────────────────
// POST /api/webhooks/stripe — Stripe webhook receiver (public route).
//
// Security model:
//   • The signature is verified FIRST (stripe-signature header against
//     the raw body with STRIPE_WEBHOOK_SECRET). No DB write, no Stripe
//     API call, and no idempotency record happens before verification —
//     an unverified request can mutate nothing. A missing webhook
//     secret or Stripe key is a 500 (Stripe retries once configured);
//     a bad signature is a 400.
//   • The org is NEVER taken from client input. It is resolved from the
//     verified event only: the organization_id metadata WE set on the
//     checkout session / subscription at checkout time (validated
//     against the organization table), falling back to the org_billing
//     row stored for the event's Stripe customer id.
//   • Idempotency: the event id is recorded in stripe_webhook_events
//     before processing; a redelivery answers 200 {duplicate:true} and
//     does nothing. If processing then fails (500), the record is
//     removed so Stripe's retry reprocesses the event instead of being
//     swallowed as a duplicate.
//   • Retrieve-then-upsert: event payloads are never trusted for
//     ordering or state. For every subscription-bearing event the
//     subscription is re-retrieved from Stripe and org_billing is
//     upserted from that (queries.ts owns status/plan/grace mapping).
//     The one exception is customer.subscription.deleted when the
//     retrieve fails — the event object IS the subscription's final
//     state, so it is used as the fallback.
//   • An event whose org cannot be resolved answers 200 (Stripe would
//     retry an unmappable event forever); DB / Stripe API failures
//     answer 500 so Stripe retries with backoff.
// ─────────────────────────────────────────────────────────────────────────────

import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";
import { db } from "@/drizzle/db";
import { organization, stripe_webhook_events } from "@/drizzle/schema";
import { PLANS } from "@/lib/billing/plans";
import { get_stripe, is_billing_configured } from "@/lib/billing/stripe";
import { record_activity_system } from "@/server/activity/record-activity-system";
import {
    get_org_billing_row,
    get_org_id_by_stripe_customer,
    mark_org_past_due,
    try_record_stripe_event,
    upsert_org_billing_from_subscription,
} from "@/server/billing/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Stripe expandable fields arrive as an id string or the object itself. */
const expandable_id = (
    value: string | { id: string } | null | undefined,
): string | null => {
    if (!value) return null;
    return typeof value === "string" ? value : value.id;
};

/**
 * Subscription id for an invoice. In this SDK version the id lives at
 * invoice.parent.subscription_details.subscription (the old top-level
 * invoice.subscription field is gone).
 */
const invoice_subscription_id = (invoice: Stripe.Invoice): string | null =>
    expandable_id(invoice.parent?.subscription_details?.subscription);

/** True when the org id names a real organization row. */
const org_exists = async (orgId: string): Promise<boolean> => {
    const [row] = await db
        .select({ clerk_id: organization.clerk_id })
        .from(organization)
        .where(eq(organization.clerk_id, orgId))
        .limit(1);
    return Boolean(row);
};

/**
 * Resolve the org for a verified event: our own organization_id
 * metadata first (validated against the organization table so a stale
 * id for a deleted org cannot wedge the webhook on an FK failure),
 * then the org_billing row stored for the Stripe customer id.
 */
const resolve_org_id = async (
    metadataOrgId: string | null | undefined,
    customerId: string | null,
): Promise<string | null> => {
    if (metadataOrgId && (await org_exists(metadataOrgId))) {
        return metadataOrgId;
    }
    if (customerId) {
        return get_org_id_by_stripe_customer(customerId);
    }
    return null;
};

const unknown_org = (event: Stripe.Event): NextResponse => {
    console.warn(
        `[stripe-webhook] Ignoring ${event.type} (${event.id}): could not resolve an organization`,
    );
    return NextResponse.json({ ok: true, ignored: "unknown org" });
};

/**
 * Retrieve the subscription fresh from Stripe and upsert org_billing
 * from it. `fallback` (the event's own subscription object) is used
 * only for customer.subscription.deleted when the retrieve fails.
 */
const sync_subscription = async (
    subscriptionId: string,
    orgId: string,
    opts?: { payment_failed?: boolean; fallback?: Stripe.Subscription },
): Promise<void> => {
    let subscription: Stripe.Subscription;
    try {
        subscription = await get_stripe().subscriptions.retrieve(subscriptionId);
    } catch (error) {
        if (!opts?.fallback) throw error;
        console.warn(
            `[stripe-webhook] Retrieve failed for subscription ${subscriptionId} (org ${orgId}); using the deleted event's final state:`,
            error,
        );
        subscription = opts.fallback;
    }
    await upsert_org_billing_from_subscription(subscription, orgId, {
        payment_failed: opts?.payment_failed,
    });
};

// ── Event handling ───────────────────────────────────────────────────────────

const handle_event = async (event: Stripe.Event): Promise<NextResponse> => {
    switch (event.type) {
        case "checkout.session.completed": {
            const session = event.data.object;
            const subscriptionId = expandable_id(session.subscription);
            if (!subscriptionId) {
                return NextResponse.json({
                    ok: true,
                    ignored: "no subscription on checkout session",
                });
            }
            const orgId = await resolve_org_id(
                session.metadata?.organization_id ?? session.client_reference_id,
                expandable_id(session.customer),
            );
            if (!orgId) return unknown_org(event);
            await sync_subscription(subscriptionId, orgId);
            return NextResponse.json({ ok: true });
        }

        case "customer.subscription.created":
        case "customer.subscription.updated":
        case "customer.subscription.deleted": {
            const eventSubscription = event.data.object;
            const orgId = await resolve_org_id(
                eventSubscription.metadata?.organization_id,
                expandable_id(eventSubscription.customer),
            );
            if (!orgId) return unknown_org(event);
            await sync_subscription(eventSubscription.id, orgId, {
                fallback:
                    event.type === "customer.subscription.deleted"
                        ? eventSubscription
                        : undefined,
            });
            return NextResponse.json({ ok: true });
        }

        case "invoice.paid":
        case "invoice.payment_failed": {
            const invoice = event.data.object;
            const subscriptionId = invoice_subscription_id(invoice);
            if (!subscriptionId) {
                return NextResponse.json({
                    ok: true,
                    ignored: "invoice has no subscription",
                });
            }
            // subscription_details.metadata is the snapshot of the
            // subscription metadata we set at checkout.
            const orgId = await resolve_org_id(
                invoice.parent?.subscription_details?.metadata
                    ?.organization_id,
                expandable_id(invoice.customer),
            );
            if (!orgId) return unknown_org(event);

            if (event.type === "invoice.paid") {
                // Recovery: the upsert clears past_due/grace when the
                // retrieved subscription is active again.
                await sync_subscription(subscriptionId, orgId);
            } else {
                try {
                    await sync_subscription(subscriptionId, orgId, {
                        payment_failed: true,
                    });
                } catch (error) {
                    // The subscription could not be retrieved — still
                    // start the grace clock from the stored row rather
                    // than dropping the failure on the floor.
                    console.error(
                        `[stripe-webhook] Failed to sync subscription ${subscriptionId} after payment failure (org ${orgId}); marking past_due from the stored row:`,
                        error,
                    );
                    await mark_org_past_due(orgId);
                }
            }
            return NextResponse.json({ ok: true });
        }

        case "customer.subscription.trial_will_end": {
            const eventSubscription = event.data.object;
            const orgId = await resolve_org_id(
                eventSubscription.metadata?.organization_id,
                expandable_id(eventSubscription.customer),
            );
            if (!orgId) return unknown_org(event);
            const row = await get_org_billing_row(orgId);
            if (!row) {
                return NextResponse.json({
                    ok: true,
                    ignored: "no billing row",
                });
            }
            const planName = PLANS[row.plan].name;
            const summary = row.trial_end
                ? `Trial ends ${row.trial_end.toISOString().slice(0, 10)} — add a payment method to keep ${planName} features`
                : `Trial ends soon — add a payment method to keep ${planName} features`;
            await record_activity_system({
                orgId,
                action: "billing.subscription_changed",
                entity_type: "billing",
                entity_id: row.id,
                summary,
            });
            return NextResponse.json({ ok: true });
        }

        default:
            return NextResponse.json({ ok: true, ignored: event.type });
    }
};

// ── Route ────────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) {
        // Cannot verify anything — 500 so Stripe retries once the
        // secret is configured instead of dropping events silently.
        console.error(
            "[stripe-webhook] STRIPE_WEBHOOK_SECRET is unset — refusing to process unverifiable events",
        );
        return NextResponse.json(
            { error: "Webhook secret not configured" },
            { status: 500 },
        );
    }
    if (!is_billing_configured()) {
        console.error(
            "[stripe-webhook] STRIPE_SECRET_KEY is unset — cannot verify or process events",
        );
        return NextResponse.json(
            { error: "Billing not configured" },
            { status: 500 },
        );
    }

    // Verify BEFORE any mutation or DB write.
    const rawBody = await req.text();
    let event: Stripe.Event;
    try {
        event = get_stripe().webhooks.constructEvent(
            rawBody,
            req.headers.get("stripe-signature") ?? "",
            secret,
        );
    } catch (error) {
        console.error("[stripe-webhook] Signature verification failed:", error);
        return NextResponse.json(
            { error: "Invalid signature" },
            { status: 400 },
        );
    }

    try {
        const isNew = await try_record_stripe_event(event.id, event.type);
        if (!isNew) {
            return NextResponse.json({ ok: true, duplicate: true });
        }
        return await handle_event(event);
    } catch (error) {
        console.error(
            `[stripe-webhook] Failed to process ${event.type} (${event.id}):`,
            error,
        );
        // Undo the idempotency record so Stripe's retry reprocesses
        // this event instead of being answered as a duplicate.
        try {
            await db
                .delete(stripe_webhook_events)
                .where(eq(stripe_webhook_events.event_id, event.id));
        } catch (deleteError) {
            console.error(
                `[stripe-webhook] Failed to clear idempotency record for ${event.id} after a processing error (a retry may be treated as a duplicate; state re-syncs on the next subscription event):`,
                deleteError,
            );
        }
        return NextResponse.json(
            { error: "Webhook processing failed" },
            { status: 500 },
        );
    }
}
