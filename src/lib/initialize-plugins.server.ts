import { ATSPluginRegistry } from "./plugin-registry";
import { initializePluginSystem } from "./initialize-plugins";
import type { ATSContext } from "@/types";

const resolveActorName = async (context: ATSContext): Promise<string | undefined> => {
    if (!context.user_id) return undefined;
    try {
        const { db_get_org_members } = await import(
            "@/server/queries/drizzle/organization"
        );
        const members = await db_get_org_members(context.organization_id);
        return members.find((member) => String(member.id) === String(context.user_id))?.name ?? undefined;
    } catch {
        return undefined;
    }
};

// ── Server/worker plugin init ─────────────────────────────────────────────────
// Every call builds a FRESH registry bound to exactly one org and returns it.
// There is deliberately no caching and no `isInitializedForOrg` early return:
// the previous singleton + early-return design let one org's jobs dispatch
// with another org's providers/keys (worker concurrency 5 interleaves jobs
// for different orgs in one long-lived process). Callers must use the
// returned registry for dispatch/fire_integration — never the shared
// client-side `pluginRegistry` singleton.
//
// Plan gate (billing): providers are only created for plugins the org's
// EFFECTIVE plan allows (plan_allows_plugin). A downgrade therefore stops
// gated integrations (Slack/Teams, syndication boards, background
// checks, ...) firing at dispatch time even though their stored settings
// still say active — the toggle gate blocks re-enabling, this filter
// blocks firing. AI plugins are deliberately NOT plan-gated here: AI
// work is metered by the monthly AI allowance at the call sites.
// The client-side registry is deliberately NOT filtered: the settings UI
// still shows installed plugins, and enforcement lives here + at the
// enable seams. With no scoring provider registered, the worker's score
// step finds no fired score and simply skips saving one (verified: the
// fired-score lookup is optional-chained, so zero fired scores is safe).
async function buildOrgRegistry(orgId: string): Promise<ATSPluginRegistry> {
    // Dynamic imports keep Drizzle out of any bundle that imports this file
    const { db_get_org_plugin_state } = await import(
        "@/server/queries/drizzle/plugin-queries"
        );
    const { get_org_entitlements } = await import(
        "@/server/billing/entitlements"
        );
    const { plan_allows_plugin } = await import("@/lib/billing/plans");

    const { installed } = await db_get_org_plugin_state(orgId);
    const entitlements = await get_org_entitlements(orgId);

    const allowed = installed.filter((plugin) => {
        if (plan_allows_plugin(entitlements.effective_plan, plugin.id)) {
            return true;
        }
        console.log(
            `[PluginSystem] Skipping plugin "${plugin.id}" for org ${orgId}: not included in the ${entitlements.effective_plan} plan`,
        );
        return false;
    });

    const registry = new ATSPluginRegistry();
    await initializePluginSystem(allowed, orgId, registry, resolveActorName);
    return registry;
}

// Called from API routes / server actions (Next.js request context)
export async function initializePluginSystemServer(orgId: string): Promise<ATSPluginRegistry> {
    return buildOrgRegistry(orgId);
}

// ── Worker version — no Next.js, no server actions ────────────────────────────
export async function initializePluginSystemForWorker(orgId: string): Promise<ATSPluginRegistry> {
    return buildOrgRegistry(orgId);
}
