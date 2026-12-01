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
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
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

const statusCopy = (overview: BillingOverview): string => {
    switch (overview.status) {
        case "trialing": {
            if (!overview.trial_end) return "Trial active.";
            const msLeft = new Date(overview.trial_end).getTime() - Date.now();
            if (Number.isNaN(msLeft) || msLeft <= 0) {
                return "Trial ended — Free limits apply";
            }
            const daysLeft = Math.ceil(msLeft / 86_400_000);
            return `Trial — ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left (ends ${formatDate(overview.trial_end)})`;
        }
        case "active": {
            if (overview.cancel_at_period_end) {
                return overview.current_period_end
                    ? `Cancels on ${formatDate(overview.current_period_end)} — Free limits apply after`
                    : "Cancels at the end of the current period — Free limits apply after";
            }
            return overview.current_period_end
                ? `Renews ${formatDate(overview.current_period_end)}`
                : "Active subscription.";
        }
        case "past_due":
            return "Payment past due.";
        case "canceled":
        case "incomplete":
            return "No active subscription — Free limits apply.";
    }
};

const statusBadge = (status: BillingOverview["status"]) => {
    switch (status) {
        case "trialing":
            return <Badge>Trial</Badge>;
        case "active":
            return (
                <Badge className="bg-emerald-600 hover:bg-emerald-600">
                    Active
                </Badge>
            );
        case "past_due":
            return <Badge variant="destructive">Past due</Badge>;
        case "canceled":
            return <Badge variant="secondary">Canceled</Badge>;
        case "incomplete":
            return <Badge variant="secondary">Incomplete</Badge>;
    }
};

const usagePercent = (used: number, limit: number): number =>
    limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

const UsageMeter = ({
    label,
    used,
    limit,
    detail,
}: {
    label: string;
    used: number;
    limit: number | null;
    detail: string;
}) => {
    const overLimit = limit !== null && used > limit;
    return (
        <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-medium">{label}</span>
                <span
                    className={
                        overLimit
                            ? "text-destructive font-medium"
                            : "text-muted-foreground"
                    }
                >
                    {limit === null
                        ? `${used.toLocaleString()} · Unlimited`
                        : `${used.toLocaleString()} / ${limit.toLocaleString()}`}
                    {overLimit && " · Over limit"}
                </span>
            </div>
            {limit !== null && limit > 0 && (
                <Progress
                    value={usagePercent(used, limit)}
                    className={overLimit ? "[&>div]:bg-destructive" : undefined}
                />
            )}
            <p className="text-xs text-muted-foreground">{detail}</p>
        </div>
    );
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
                <h1 className="text-xl font-semibold">Billing</h1>
                <p className="text-muted-foreground text-sm mt-1">
                    Your plan, usage against its limits, and plan changes.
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

            <Card>
                <CardHeader>
                    <div className="flex items-center gap-2 flex-wrap">
                        <CardTitle>{effectivePlan.name} plan</CardTitle>
                        {statusBadge(overview.status)}
                    </div>
                    <CardDescription>{statusCopy(overview)}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-1 text-sm text-muted-foreground">
                    <p>{effectivePlan.tagline}</p>
                    {overview.current_interval && (
                        <p>
                            Billing interval:{" "}
                            {overview.current_interval === "annual"
                                ? "Annual"
                                : "Monthly"}
                        </p>
                    )}
                </CardContent>
                {overview.has_stripe_customer && (
                    <CardFooter>
                        <Button
                            variant="outline"
                            disabled={billingDisabled}
                            onClick={() => goToPortal("portal")}
                        >
                            {pending === "portal"
                                ? "Opening…"
                                : "Manage billing"}
                        </Button>
                    </CardFooter>
                )}
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Usage</CardTitle>
                    <CardDescription>
                        Usage against your {effectivePlan.name} plan limits.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                    <UsageMeter
                        label="Active jobs"
                        used={overview.usage.active_jobs.used}
                        limit={overview.usage.active_jobs.limit}
                        detail={
                            overview.usage.active_jobs.limit === null
                                ? "Unlimited active job postings on your plan. Drafts never count."
                                : "Open (non-trashed) jobs. Drafts never count."
                        }
                    />
                    <UsageMeter
                        label="Candidates"
                        used={overview.usage.candidates.used}
                        limit={overview.usage.candidates.limit}
                        detail={
                            overview.usage.candidates.limit !== null &&
                            overview.usage.candidates.used >
                                overview.usage.candidates.limit
                                ? "Over your plan limit — new applications still arrive, but recruiter-added candidates are paused until you're under it or upgrade."
                                : "Non-trashed candidates. Public applications are never blocked."
                        }
                    />
                    <UsageMeter
                        label="Team members"
                        used={overview.usage.members.used}
                        limit={overview.usage.members.limit}
                        detail={
                            overview.usage.members.limit !== null &&
                            overview.usage.members.used >
                                overview.usage.members.limit
                                ? "Over your plan limit — nobody is removed, but new invitations are paused until you're under it or upgrade."
                                : "Members plus pending invitations."
                        }
                    />
                    <UsageMeter
                        label="AI scores"
                        used={overview.usage.ai_scores.used}
                        limit={overview.usage.ai_scores.limit}
                        detail={`AI scoring, resume parsing, and screening questions. Resets ${formatDate(overview.usage.ai_scores.period_end)}`}
                    />
                    <UsageMeter
                        label="API keys"
                        used={overview.usage.api_keys.used}
                        limit={overview.usage.api_keys.limit}
                        detail={
                            overview.usage.api_keys.limit === 0
                                ? "Not included on Free"
                                : "Non-revoked inbound API keys."
                        }
                    />
                </CardContent>
            </Card>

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
                    <div className="flex gap-2">
                        <Button
                            size="sm"
                            variant={interval === "monthly" ? "default" : "outline"}
                            onClick={() => setInterval("monthly")}
                        >
                            Monthly
                        </Button>
                        <Button
                            size="sm"
                            variant={interval === "annual" ? "default" : "outline"}
                            onClick={() => setInterval("annual")}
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
                            <Card
                                key={planKey}
                                className={
                                    plan.highlighted
                                        ? "border-primary shadow-md"
                                        : undefined
                                }
                            >
                                <CardHeader>
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <CardTitle>{plan.name}</CardTitle>
                                        {plan.badge && <Badge>{plan.badge}</Badge>}
                                        {isCurrent && (
                                            <Badge variant="secondary">
                                                Current plan
                                            </Badge>
                                        )}
                                        {isTrialPlan && (
                                            <Badge variant="secondary">
                                                Trial active
                                            </Badge>
                                        )}
                                    </div>
                                    <CardDescription>
                                        {plan.tagline}
                                    </CardDescription>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    <div>
                                        {plan.price_cents === null ? (
                                            <>
                                                <span className="text-3xl font-bold">
                                                    Custom
                                                </span>
                                                <p className="text-xs text-muted-foreground">
                                                    tailored to your organization
                                                </p>
                                            </>
                                        ) : (
                                            <>
                                                <div className="flex items-baseline gap-1">
                                                    <span className="text-3xl font-bold">
                                                        {format_price(
                                                            plan.price_cents[interval],
                                                        )}
                                                    </span>
                                                    <span className="text-sm text-muted-foreground">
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
                                    </div>
                                    <ul className="space-y-2 text-sm">
                                        {plan.display_features.map(
                                            (feature) => (
                                                <li
                                                    key={feature}
                                                    className="flex items-start gap-2"
                                                >
                                                    <Check className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                                                    <span>{feature}</span>
                                                </li>
                                            ),
                                        )}
                                    </ul>
                                </CardContent>
                                <CardFooter>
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
                                </CardFooter>
                            </Card>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

export default BillingClient;
