# Billing & Plan Limits

This branch adds the foundation for organization-level plans and resource limits.

## Plans

Defined in `src/lib/billing/plans.ts`:

| Plan | Open jobs | Candidates | Members | AI scores / mo | Automation | Syndication | Background checks | Advanced reports |
|------|-----------|------------|---------|----------------|------------|-------------|-------------------|------------------|
| Free | 3 | 100 | 3 | 50 | No | No | No | No |
| Starter | 15 | 1,000 | 10 | 500 | Yes | Yes | No | Yes |
| Pro | 50 | 10,000 | 50 | 5,000 | Yes | Yes | Yes | Yes |
| Enterprise | Unlimited | Unlimited | Unlimited | Unlimited | Yes | Yes | Yes | Yes |

`null` in code means unlimited.

## Server enforcement

`src/server/billing.ts` provides:

- `getOrgPlan(orgId)` — currently returns `"free"` (placeholder)
- `checkCanCreateJob(orgId)`
- `checkCanAddCandidate(orgId)`
- `checkCanInviteMember(orgId)`
- `hasFeature(orgId, feature)` for boolean capabilities

Call these from the relevant server actions before performing the mutation.

## UI

`/settings/billing` shows the current plan and a comparison of all plans.

## Next integration steps

1. **Schema** — Add a `plan` column to the `organization` table (or a separate `organization_billing` table) and update `getOrgPlan()` to read it.
2. **Enforcement** — Import and call the check functions inside:
   - Job creation action
   - Candidate creation / CSV import
   - Member invite flow
   - AI scoring trigger (monthly quota)
3. **Clerk Billing (recommended)** — Enable Billing for Organizations in the Clerk Dashboard, create matching plans, and either:
   - Use `auth().has({ plan: "pro" })` directly, or
   - Sync the active plan into your DB via the Clerk Billing webhook so limits stay consistent even in background jobs.
4. **Upgrade flow** — Add a checkout / pricing table (Clerk’s `<PricingTable for="organization" />` is the fastest path).

Until the schema and Clerk wiring are done, every organization is treated as being on the Free plan.
