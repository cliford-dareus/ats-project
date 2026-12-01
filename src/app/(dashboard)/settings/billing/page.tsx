import { auth } from "@clerk/nextjs/server";
import { PLANS, getPlan, formatLimit } from "@/lib/billing/plans";
import { getOrgPlan } from "@/server/billing";
import { hasPermission } from "@/server/permissions";

export default async function BillingPage() {
    const { orgId } = await auth();
    if (!orgId) return <div>No organization</div>;

    if (!(await hasPermission("plugin:manage"))) {
        return (
            <div className="p-6">
                <h1 className="text-2xl font-bold">Billing</h1>
                <p className="text-muted-foreground mt-2">
                    You don't have permission to view billing. Ask an organization admin.
                </p>
            </div>
        );
    }

    const currentPlanId = await getOrgPlan(orgId);
    const current = getPlan(currentPlanId);

    return (
        <div className="max-w-5xl mx-auto py-10 px-6 space-y-10">
            <div>
                <h1 className="text-3xl font-bold">Billing & Plan</h1>
                <p className="text-muted-foreground mt-1">
                    Your organization is on the <strong>{current.name}</strong> plan.
                </p>
            </div>

            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
                {Object.values(PLANS).map((plan) => {
                    const isCurrent = plan.id === currentPlanId;
                    return (
                        <div
                            key={plan.id}
                            className={`rounded-lg border p-5 space-y-3 ${
                                isCurrent ? "border-primary ring-1 ring-primary" : ""
                            }`}
                        >
                            <div className="flex items-center justify-between">
                                <h2 className="font-semibold">{plan.name}</h2>
                                {isCurrent && (
                                    <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded">
                                        Current
                                    </span>
                                )}
                            </div>
                            <p className="text-sm text-muted-foreground">{plan.description}</p>
                            <p className="text-2xl font-bold">
                                {plan.price_cents_monthly === null
                                    ? "Custom"
                                    : plan.price_cents_monthly === 0
                                      ? "Free"
                                      : `$${(plan.price_cents_monthly / 100).toFixed(0)}/mo`}
                            </p>
                            <ul className="text-sm space-y-1 text-muted-foreground">
                                <li>{formatLimit(plan.limits.max_open_jobs)} open jobs</li>
                                <li>{formatLimit(plan.limits.max_candidates)} candidates</li>
                                <li>{formatLimit(plan.limits.max_members)} members</li>
                                <li>
                                    {formatLimit(plan.limits.max_ai_scores_per_month)} AI scores / mo
                                </li>
                                <li>{plan.limits.automation_rules ? "✓" : "✗"} Automation rules</li>
                                <li>{plan.limits.job_syndication ? "✓" : "✗"} Job syndication</li>
                                <li>{plan.limits.background_checks ? "✓" : "✗"} Background checks</li>
                                <li>{plan.limits.advanced_reports ? "✓" : "✗"} Advanced reports</li>
                            </ul>
                        </div>
                    );
                })}
            </div>

            <div className="rounded-md border bg-muted/30 p-4 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">Next steps</p>
                <ul className="mt-2 list-disc pl-5 space-y-1">
                    <li>
                        Add a <code>plan</code> column (or billing table) to the organization schema and
                        wire <code>getOrgPlan()</code> to it.
                    </li>
                    <li>
                        Call the limit checks from job creation, candidate import, and member invite
                        server actions.
                    </li>
                    <li>
                        Connect Clerk Billing (Plans for Organizations) and sync the active plan via
                        webhook so upgrades take effect automatically.
                    </li>
                </ul>
            </div>
        </div>
    );
}
