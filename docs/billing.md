# Billing & Plan Limits

Applico bills organizations on flat subscription tiers through **Stripe
Billing** (direct integration — Checkout, Billing Portal, and webhooks).
Members are never capped ("no per-seat penalties"); limits apply to active
jobs, metered AI credits, API keys, and feature gates.

## Plans

Defined in `src/lib/billing/plans.ts` — the single source of truth read by
both the pricing page and every enforcement check.

| Plan | Price (monthly / annual) | Active jobs | AI credits / mo | API keys | Gated features |
|------|--------------------------|-------------|-----------------|----------|----------------|
| Starter | $99 / $79 | 3 | 150 | 0 | — |
| Growth | $249 / $199 | Unlimited | 1,000 | 3 | AI scoring & screening, job syndication, Slack/Teams notifications |
| Scale | $499 / $399 | Unlimited | 5,000 | 10 | Everything in Growth + outbound webhooks, background checks, DocuSign, SSO |

Every organization starts on a **14-day Growth trial, no card required**
(existing orgs were backfilled with a trial at migration time; new orgs get
the trial row at creation). Subscribing during the trial carries the
remaining trial into Stripe, so charging starts when the trial ends.

Trial expiry, cancellation, or a failed payment past the **7-day grace
period** drops the org to Starter limits. Data is never deleted: jobs
already open stay open, only new publishes are blocked until the org is
under its limit.

AI credits meter platform-key AI operations (resume parsing/summarizing).
When credits run out, applications are still accepted — AI processing is
skipped and the skip is recorded. AI scoring runs on the org's own
provider keys and is gated by plan (Growth+), not metered.

## How it works

- **Schema** (migration `0025`): `org_billing` (plan, status, Stripe ids,
  periods, trial/grace dates), `org_usage` (monthly counters), and
  `stripe_webhook_events` (webhook idempotency).
- **Entitlements** (`src/server/billing/entitlements.ts`): resolves the
  effective plan from the stored billing row — worker-safe, no Clerk
  session needed, so BullMQ jobs enforce the same limits as server actions.
- **Stripe sync** (`src/app/api/webhooks/stripe/route.ts`): signature
  verified before any write, events deduplicated, subscription state
  re-retrieved from Stripe and upserted (event payloads are never trusted
  for state). `invoice.payment_failed` starts the grace clock.
- **Checkout & portal** (`src/server/actions/billing-actions.ts`):
  `billing:manage`-gated; plan changes and payment methods go through the
  Stripe Billing Portal.
- **Enforcement**: active-job limit on every path into OPEN; plugin gates
  at toggle time and again at worker dispatch (a downgrade stops gated
  integrations from firing); AI credits consumed before platform AI calls;
  API-key limits enforced in key creation and in v1 API auth; syndication,
  outbound webhooks, background checks, and DocuSign gated at their
  initiation points.
- **UI**: Settings → Billing shows the current plan, trial/grace status,
  usage meters, and upgrade/portal actions. The public pricing page renders
  from the same plan config, so it cannot promise what the code does not
  enforce.

`src/server/billing.ts` is a compatibility shim over the entitlements
module for the helper names from this branch's original foundation.

## Stripe setup

1. Create three products (Starter, Growth, Scale), each with a monthly and
   an annual recurring price.
2. Set the environment variables documented in `.env.example`:
   `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and the six
   `STRIPE_PRICE_*` ids.
3. Register the webhook endpoint `https://app.<domain>/api/webhooks/stripe`
   for: `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `customer.subscription.trial_will_end`, `invoice.paid`,
   `invoice.payment_failed`.
4. Configure the Customer Portal (plan switching, payment methods,
   cancellation) in the Stripe dashboard.

Without Stripe env vars the app still enforces trials and Starter limits;
checkout and portal actions report that billing is not configured.
