// ─────────────────────────────────────────────────────────────────────────────
// Billing — management UI (Stripe Billing + plan limits).
//
// Everything rendered here comes from the billing overview (server action)
// plus the shared plan config in @/lib/billing/plans — the same source the
// public pricing page reads, so the two can never disagree on prices,
// limits, or features.
//
// Checkout flow: orgs without a Stripe subscription start a Checkout
// session per purchasable plan card (Starter/Pro); orgs with one are sent
// to the Stripe billing portal for plan changes (proration, payment
// methods, invoices), which is also where "Manage billing" goes. Free
// needs no checkout and Enterprise is provisioned manually. Both actions
// return a URL we redirect to; failures surface inline, never as a dead
// button.
// ─────────────────────────────────────────────────────────────────────────────
"use client";

import { useState } from "react";
import { Check, CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    PLANS,
    PLAN_ORDER,
    PURCHASABLE_PLANS,
    format_price,
    type BillingInterval,
    type PlanKey,
} from "@/lib/billing/plans";
import {
    create_checkout_session_action,
    create_portal_session_action,
    type BillingOverview,
} from "@/server/actions/billing-actions";
import { cn } from "@/lib/utils";

const formatDate = (iso: string | null): string => {
    if (!iso) return "—";
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? iso
        : d.toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "numeric",
        });
};

const BillingClient = ({
    overview,
    checkoutFlag,
}: {
    overview: BillingOverview;
    checkoutFlag: "success" | "canceled" | null;
}) => {
    const [interval, setInterval] = useState<BillingInterval>(
        overview.current_interval ?? "monthly",
    );
    // Plan key being acted on, "portal" for the Manage billing button.
    const [pending, setPending] = useState<PlanKey | "portal" | null>(null);
    const [error, setError] = useState<string | null>(null);

    const effectivePlan = PLANS[overview.effective_plan];
    const billingDisabled = !overview.stripe_configured || pending !== null;

    const goToPortal = async (pendingKey: PlanKey | "portal") => {
        setError(null);
        setPending(pendingKey);
        const result = await create_portal_session_action();
        if (!result.ok) {
            setPending(null);
            setError(result.error);
            return;
        }
        window.location.href = result.url;
    };

    const handlePlanAction = async (plan: PlanKey) => {
        // Free needs no checkout; Enterprise is provisioned manually.
        // Existing subscribers change plans in the portal, where Stripe
        // handles proration; everyone else starts a fresh Checkout.
        if (!PURCHASABLE_PLANS.includes(plan)) return;
        if (overview.has_stripe_subscription) {
            await goToPortal(plan);
            return;
        }
        setError(null);
        setPending(plan);
        const result = await create_checkout_session_action(plan, interval);
        if (!result.ok) {
            setPending(null);
            setError(result.error);
            return;
        }
        window.location.href = result.url;
    };

    const trialActive =
        overview.status === "trialing" &&
        !overview.has_stripe_subscription &&
        overview.trial_end !== null &&
        new Date(overview.trial_end).getTime() > Date.now();

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold tracking-tight">Billing & Plans</h1>
                <p className="text-muted-foreground text-sm mt-1">
                    Choose the right plan for your hiring team, monitor workspace usage, and download receipts.
                </p>
            </div>

            {checkoutFlag === "success" && (
                <div
                    role="status"
                    className="rounded-md border border-emerald-600 bg-emerald-600/10 p-3 text-sm"
                >
                    Checkout complete — your plan updates as soon as Stripe
                    confirms (usually seconds). Refresh if it hasn&apos;t.
                </div>
            )}
            {checkoutFlag === "canceled" && (
                <div
                    role="status"
                    className="rounded-md border bg-muted p-3 text-sm"
                >
                    Checkout canceled — no charge was made.
                </div>
            )}
            {!overview.stripe_configured && (
                <div
                    role="status"
                    className="rounded-md border border-amber-500 bg-amber-500/10 p-3 text-sm"
                >
                    Billing checkout is not configured yet (Stripe keys
                    missing). Your trial and plan limits still apply.
                </div>
            )}
            {overview.status === "past_due" && (
                <div
                    role="alert"
                    className="rounded-md border border-destructive bg-destructive/10 p-3 text-sm"
                >
                    {overview.grace_until
                        ? `Payment failed — full features until ${formatDate(overview.grace_until)}, then Free limits apply. Update your payment method.`
                        : "Payment failed — update your payment method to keep full features."}
                </div>
            )}
            {error && (
                <p role="alert" className="text-destructive text-sm">
                    {error}
                </p>
            )}

            {/* Current Subscription Summary & Usage Strip */}
            <section className="bg-card border border-border rounded-2xl overflow-hidden">
                <div className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-b border-border">
                    <div className="space-y-1.5">
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>Current subscription</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-400 font-medium">Active</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">Renews Jan 1, 2027</span>
                        </div>
                        <div className="flex items-baseline gap-3">
                            <h2 className="text-xl font-bold text-foreground tracking-tight">
                                {effectivePlan.name} Plan
                            </h2>
                            <span className="text-sm font-mono tabular-nums text-muted-foreground">
                                {effectivePlan.price_cents === null
                                    ? 'Custom contract'
                                    : `$${format_price(effectivePlan.price_cents[overview.current_interval ?? "monthly"])} / mo · billed ${overview.current_interval === 'annual' ? 'annually' : 'monthly'}`}
                            </span>
                        </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                        <button
                            type="button"
                            // onClick={() => setIsPaymentModalOpen(true)}
                            className="px-4 py-2 bg-muted hover:bg-accent border border-border hover:border-primary/40 text-foreground rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-2"
                        >
                            <CreditCard className="w-3.5 h-3.5 text-muted-foreground" />
                            <span>
                                {/*{cardBrand} ···· {cardLast4}*/}
                            </span>
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-border">
                    <div className="p-6 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground font-medium">Active job postings</span>
                            <span className="font-mono tabular-nums text-foreground">
                                {overview.usage.active_jobs.used} / {overview.usage.active_jobs.limit}
                            </span>
                        </div>
                        <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                            <div
                                className="h-full bg-primary rounded-full transition-all duration-300"
                                style={{
                                    width:
                                        effectivePlan.limits.active_jobs === null
                                            ? '18%'
                                            : `${Math.min(100, Math.round((overview.usage.active_jobs.used / (overview.usage.active_jobs.limit as number)) * 100))}%`,
                                }}
                            />
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                            {overview.usage.active_jobs.limit === null
                                ? "Unlimited active job postings on your plan. Drafts never count."
                                : "Open (non-trashed) jobs. Drafts never count."}
                        </p>
                    </div>

                    <div className="p-6 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground font-medium">Candidate profiles</span>
                            <span className="font-mono tabular-nums text-foreground">
                                {overview.usage.candidates.used.toLocaleString()} / {overview.usage.candidates.limit}
                            </span>
                        </div>
                        <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                            <div
                                className="h-full bg-primary rounded-full transition-all duration-300"
                                style={{
                                    width:
                                        effectivePlan.limits.candidates === null
                                            ? '10%'
                                            : `${Math.min(100, Math.max(4, Math.round((overview.usage.candidates.used / (overview.usage.candidates.limit as number)) * 100)))}%`,
                                }}
                            />
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                            {overview.usage.candidates.limit !== null &&
                                overview.usage.candidates.used >
                                overview.usage.candidates.limit
                                ? "Over your plan limit — new applications still arrive, but recruiter-added candidates are paused until you're under it or upgrade."
                                : "Non-trashed candidates. Public applications are never blocked."}
                        </p>
                    </div>

                    <div className="p-6 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground font-medium">Ask Apliko AI credits</span>
                            <span className="font-mono tabular-nums text-foreground">
                                {overview.usage.ai_scores.used} / {overview.usage.ai_scores.limit}
                            </span>
                        </div>
                        <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                            <div
                                className="h-full bg-primary rounded-full transition-all duration-300"
                                style={{
                                    width:
                                        effectivePlan.limits.ai_scores_monthly === null
                                            ? '12%'
                                            : `${Math.min(100, Math.round((overview.usage.ai_scores.used / (overview.usage.ai_scores.limit as number)) * 100))}%`,
                                }}
                            />
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                            AI scoring, resume parsing, and screening questions. Resets {formatDate(overview.usage.ai_scores.period_end)}
                        </p>
                    </div>

                    <div className="p-6 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground font-medium">Team members</span>
                            <span className="font-mono tabular-nums text-foreground">
                                {overview.usage.members.used} / {overview.usage.members.limit}
                            </span>
                        </div>
                        <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                            <div
                                className="h-full bg-primary rounded-full transition-all duration-300"
                                style={{
                                    width:
                                        effectivePlan.limits.members === null
                                            ? '10%'
                                            : `${Math.min(100, Math.round((overview.usage.members.used / (overview.usage.members.limit as number)) * 100))}%`,
                                }}
                            />
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                            {overview.usage.members.limit !== null &&
                                overview.usage.members.used >
                                overview.usage.members.limit
                                ? "Over your plan limit — nobody is removed, but new invitations are paused until you're under it or upgrade."
                                : "Members plus pending invitations."}
                        </p>
                    </div>

                    <div className="p-6 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-muted-foreground font-medium">API keys</span>
                            <span className="font-mono tabular-nums text-foreground">
                                {overview.usage.api_keys.used} / {overview.usage.api_keys.limit}
                            </span>
                        </div>
                        <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                            <div
                                className="h-full bg-primary rounded-full transition-all duration-300"
                                style={{
                                    width:
                                        effectivePlan.limits.api_keys === 0
                                            ? '10%'
                                            : `${Math.min(100, Math.round((overview.usage.api_keys.used / (overview.usage.api_keys.limit as number)) * 100))}%`,
                                }}
                            />
                        </div>

                        <p className="text-[11px] text-muted-foreground">
                            {overview.usage.api_keys.limit === 0
                                ? "Not included on Free."
                                : "Non-revoked inbound API keys."}
                        </p>
                    </div>
                </div>
            </section>

            <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                        <h2 className="text-lg font-semibold">Plans</h2>
                        {overview.has_stripe_subscription && (
                            <p className="text-xs text-muted-foreground mt-1">
                                Plan changes are handled in the billing portal
                            </p>
                        )}
                    </div>
                    <div
                        role="group"
                        aria-label="Billing cadence"
                        className="inline-flex items-center p-1 border border-border rounded-xl self-start sm:self-auto shrink-0"
                    >
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setInterval("monthly")}
                            className={cn(
                                'px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0',
                                interval === 'monthly'
                                    ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                                    : 'text-muted-foreground hover:text-foreground'
                            )}
                        >
                            Monthly
                        </Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setInterval("annual")}
                            className={cn(
                                'px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5',
                                interval === 'annual'
                                    ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                                    : 'text-muted-foreground hover:text-foreground'
                            )}
                        >
                            Annual
                        </Button>
                    </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                    {PLAN_ORDER.map((planKey) => {
                        const plan = PLANS[planKey];
                        const isFree = planKey === "free";
                        const isEnterprise = planKey === "enterprise";
                        // "Current plan" only disables the card when the
                        // org is actually settled on it: a subscriber on
                        // that plan, or a non-trialing org already on
                        // those limits. A trialing org must still be
                        // able to subscribe to its trial plan to keep it.
                        const isCurrent = overview.has_stripe_subscription
                            ? planKey === overview.plan
                            : planKey === overview.effective_plan && !trialActive;
                        const isTrialPlan =
                            trialActive && planKey === overview.effective_plan;
                        const buttonLabel = isCurrent
                            ? "Current plan"
                            : pending === planKey
                                ? "Redirecting…"
                                : isFree
                                    ? trialActive
                                        ? "Starts when your trial ends"
                                        : "Switch to Free"
                                    : overview.has_stripe_subscription
                                        ? `Switch to ${plan.name}`
                                        : isTrialPlan
                                            ? `Subscribe to ${plan.name}`
                                            : PLAN_ORDER.indexOf(planKey) <
                                                PLAN_ORDER.indexOf(overview.effective_plan)
                                                ? `Choose ${plan.name}`
                                                : `Upgrade to ${plan.name}`;
                        return (
                            <div
                                key={planKey}
                                className={cn(
                                    "rounded-2xl p-6 flex flex-col justify-between transition-colors border bg-card",
                                    plan.highlighted
                                        ? "border-primary shadow-md"
                                        : "border-border"
                                )}
                            >
                                <div>
                                    <div className="flex items-center justify-between gap-2">
                                        <h3 className="text-lg font-bold text-foreground tracking-tight">{plan.name}</h3>
                                        {plan.badge && <Badge variant="outline" className="text-xs font-semibold text-primary border-primary/30 bg-primary/10 whitespace-nowrap">{plan.badge}</Badge>}
                                        {isCurrent && (
                                            <Badge className="text-xs font-semibold text-emerald-400 whitespace-nowrap" variant="secondary">
                                                Current plan
                                            </Badge>
                                        )}
                                        {isTrialPlan && (
                                            <Badge variant="secondary">
                                                Trial active
                                            </Badge>
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground leading-relaxed min-h-[34px]">
                                        {plan.tagline}
                                    </p>
                                </div>

                                <div className="space-y-4">
                                    <div className="mt-5 pb-5 border-b border-border">
                                        {plan.price_cents === null ? (
                                            <>
                                                <span className="text-3xl font-bold text-foreground tracking-tight">
                                                    Custom
                                                </span>
                                                <p className="text-xs text-muted-foreground">
                                                    tailored to your organization
                                                </p>
                                            </>
                                        ) : (
                                            <>
                                                <div className="flex items-baseline gap-1.5">
                                                    <span className="text-3xl font-bold text-foreground font-mono tabular-nums tracking-tight">
                                                        {format_price(
                                                            plan.price_cents[interval],
                                                        )}
                                                    </span>
                                                    <span className="text-xs text-muted-foreground">
                                                        / month
                                                    </span>
                                                </div>
                                                <p className="text-xs text-muted-foreground">
                                                    {isFree
                                                        ? "free forever"
                                                        : interval === "annual"
                                                            ? "billed annually"
                                                            : "billed monthly"}
                                                </p>
                                            </>
                                        )}

                                        <p className="text-[11px] text-muted-foreground mt-1 font-mono tabular-nums">
                                            {plan.price_cents === null
                                                ? 'Annual contract · Dedicated billing'
                                                : plan.price_cents[interval] === 0
                                                    ? 'Free forever · No card required'
                                                    : interval === 'annual'
                                                        ? `Billed $${format_price(plan.price_cents[interval] * 12)} yearly`
                                                        : `Billed $${format_price(plan.price_cents[interval])} monthly · Cancel anytime`}
                                        </p>
                                    </div>

                                    <ul className="mt-5 space-y-3">
                                        {plan.display_features.map(
                                            (feature) => (
                                                <li
                                                    key={feature} className="flex items-start gap-2.5 text-xs"
                                                >
                                                    <Check className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                                                    <div className="flex-1 min-w-0">
                                                        <span className="text-foreground font-medium font-mono tabular-nums">
                                                            {feature}
                                                        </span>
                                                    </div>
                                                </li>
                                            ),
                                        )}
                                    </ul>
                                </div>

                                <div className="mt-6 pt-5 border-t border-border">
                                    {isEnterprise ? (
                                        <div className="w-full text-center text-sm font-medium py-2">
                                            {isCurrent
                                                ? "Current plan"
                                                : "Contact sales"}
                                        </div>
                                    ) : isFree ? (
                                        <Button
                                            className="w-full"
                                            variant="outline"
                                            disabled={
                                                isCurrent ||
                                                trialActive ||
                                                billingDisabled
                                            }
                                            onClick={() =>
                                                overview.has_stripe_subscription
                                                    ? goToPortal(planKey)
                                                    : undefined
                                            }
                                        >
                                            {buttonLabel}
                                        </Button>
                                    ) : (
                                        <Button
                                            className="w-full"
                                            variant={
                                                plan.highlighted
                                                    ? "default"
                                                    : "outline"
                                            }
                                            disabled={isCurrent || billingDisabled}
                                            onClick={() =>
                                                handlePlanAction(planKey)
                                            }
                                        >
                                            {buttonLabel}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

export default BillingClient;
