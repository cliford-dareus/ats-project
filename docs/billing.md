# Billing & Plan Limits

Applico bills organizations on subscription tiers through **Stripe
Billing** (direct integration — Checkout, Billing Portal, and webhooks).
Plans cap open jobs, candidates, members, and monthly AI scores, and gate
features by tier. Limits only ever block *new* usage — data is never
deleted on downgrade.

## Plans

Defined in `src/lib/billing/plans.ts` — the single source of truth read by
both the pricing page and every enforcement check. `null` means unlimited.

| Plan | Price (monthly / annual*) | Open jobs | Candidates | Members | AI scores / mo | API keys | Gated features |
|------|---------------------------|-----------|------------|---------|----------------|----------|----------------|
| Free | $0 | 3 | 100 | 3 | 50 | 0 | — |
| Starter | $49 / $41 | 15 | 1,000 | 10 | 500 | 3 | Automation rules, job syndication, Slack/Teams notifications, advanced reports & exports |
| Pro | $149 / $124 | 50 | 10,000 | 50 | 5,000 | 10 | Everything in Starter + background checks, DocuSign, outbound webhooks |
| Enterprise | Custom | Unlimited | Unlimited | Unlimited | Unlimited | Unlimited | Everything in Pro + SSO |

\* Annual prices are 10× the monthly price (two months free); the table
shows the per-month equivalent.

Every organization starts on a **14-day Pro trial, no card required**
(existing orgs were backfilled with a trial at migration time; new orgs get
the trial row at creation). Subscribing during the trial carries the
remaining trial into Stripe, so charging starts when the trial ends.

Trial expiry, cancellation, or a failed payment past the **7-day grace
period** drops the org to Free limits. Jobs already open stay open (only
new publishes are blocked), members are never removed (invites pause
until the org is under its cap), and candidates are never deleted.

## How limits enforce

- **Open jobs** — checked on every path into OPEN (create-as-open,
  publish draft, status change, trash restore). Drafts never count.
- **Candidates** — recruiter-side creation (quick-add, CSV import) is
  hard-blocked at the cap; CSV imports take as many rows as the remaining
  allowance covers and fail the rest with per-row errors. **Public
  applications are soft-capped**: they are always accepted, even over
  the cap — the over-limit state surfaces in Settings → Billing, and AI
  processing is skipped if the AI allowance is also exhausted.
- **Members** — counted as Clerk memberships **plus pending invitations**
  (a pending invite already holds a seat), the same source the settings
  members UI shows. Invites are blocked at the cap.
- **AI scores** — one monthly allowance shared by AI scoring (1 per
  application scored; dual-scorer Google+OpenAI still counts once),
  platform resume parsing/summarizing (1 per operation), and Claude
  screening-question generation (1 per generation). Scoring is available
  on every tier and metered, not gated. When the allowance is exhausted
  the AI step is skipped with a recorded reason — applications are still
  accepted. Usage periods are monthly windows anchored to the billing
  cycle (subscription period start, trial start, else calendar month).
- **API keys** — Free 0, Starter 3, Pro 10, Enterprise unlimited. On
  downgrade the oldest keys keep working and keys beyond the limit are
  rejected (rank rule); revoked/expired keys consume no slots.
- **Feature gates** — automation rules (Starter+; Free cannot create or
  enable rules, and the worker skips rule execution for Free orgs),
  job syndication (Starter+), advanced reports & CSV exports (Starter+;
  the basic reports overview stays on Free), Slack/Teams notifications
  (Starter+), background checks (Pro+), DocuSign (Pro+), outbound
  webhooks (Pro+), SSO (Enterprise). Plugin gates apply at toggle time
  and again at worker dispatch, so a downgrade stops gated integrations
  from firing. Screening questions are unlimited on every tier.

## Enterprise provisioning

Enterprise has no self-serve checkout and no Stripe prices. Provision it
manually by setting the org's billing row:

```sql
UPDATE org_billing
SET plan = 'enterprise', status = 'active'
WHERE organization = '<clerk_org_id>';
```

Entitlements resolve immediately (unlimited + all features, including
the SSO flag — SSO itself is configured in the Clerk dashboard).

## How it works

- **Schema** (migration `0025`): `org_billing` (plan, status, Stripe ids,
  periods, trial/grace dates), `org_usage` (monthly counters), and
  `stripe_webhook_events` (webhook idempotency).
- **Entitlements** (`src/server/billing/entitlements.ts`): resolves the
  effective plan from the stored billing row — worker-safe, no Clerk
  session needed, so BullMQ jobs enforce the same limits as server
  actions. (Member counting dynamic-imports Clerk's Backend API; the
  worker never calls it.)
- **Stripe sync** (`src/app/api/webhooks/stripe/route.ts`): signature
  verified before any write, events deduplicated, subscription state
  re-retrieved from Stripe and upserted (event payloads are never trusted
  for state). `invoice.payment_failed` starts the grace clock.
- **Checkout & portal** (`src/server/actions/billing-actions.ts`):
  `billing:manage`-gated; Starter/Pro subscribe via Checkout, plan
  changes and payment methods go through the Stripe Billing Portal.
- **UI**: Settings → Billing shows the current plan, trial/grace status,
  usage meters (jobs, candidates, members, AI scores, API keys), and
  upgrade/portal actions. The public pricing page renders from the same
  plan config, so it cannot promise what the code does not enforce.

`src/server/billing.ts` is a compatibility shim over the entitlements
module for the helper names from this branch's original foundation
(`getOrgPlan`, `checkCanCreateJob`, `checkCanAddCandidate`,
`checkCanInviteMember`, `hasFeature`).

## Stripe setup

1. Create two products (Starter, Pro), each with a monthly and an annual
   recurring price. Annual prices are 10× monthly: Starter $490/year,
   Pro $1,490/year.
2. Set the environment variables documented in `.env.example`:
   `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and the four
   `STRIPE_PRICE_*` ids.
3. Register the webhook endpoint `https://app.<domain>/api/webhooks/stripe`
   for: `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `customer.subscription.trial_will_end`, `invoice.paid`,
   `invoice.payment_failed`.
4. Configure the Customer Portal (plan switching, payment methods,
   cancellation) in the Stripe dashboard.

Without Stripe env vars the app still enforces trials and plan limits;
checkout and portal actions report that billing is not configured.
