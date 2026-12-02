// ─────────────────────────────────────────────────────────────────────────────
// Single source of truth. Routes TriggerEvents → ATSIntegrations.
// ─────────────────────────────────────────────────────────────────────────────
import { EventEmitter } from "events";
import { ProviderStateManager } from "./provider-state-manager";
import type { ATSPluginProvider, ATSIntegration } from "./plugin-interfaces";
import type {
    ATSContext,
    // ATSIntegrationResult,
    FiredTrigger,
    // InstalledPlugin,
    PluginCapability,
    TriggerEvent,
    TriggerEventType,
} from "../types";

export class ATSPluginRegistry extends EventEmitter {
    private providers = new Map<string, ATSPluginProvider>();
    // eventType → Set<"providerId:integrationId">
    private triggerIndex = new Map<TriggerEventType, Set<string>>();
    private initializedOrgs = new Set<string>(); // orgId
    public stateManager = new ProviderStateManager();
    private enabledIntegrations = new Map<string, boolean>();
    /**
     * Org this registry instance is bound to, or null when unbound.
     * Server/worker registries are created fresh per org (see
     * initialize-plugins.server.ts) and bound here; the client-side
     * singleton stays unbound (masked credentials only). dispatch()
     * refuses to run with another org's providers when bound.
     */
    private boundOrgId: string | null = null;

    /** Bind this registry to one org. Throws if already bound to another org. */
    bindOrg(orgId: string): void {
        if (this.boundOrgId !== null && this.boundOrgId !== orgId) {
            throw new Error(
                `[Registry] Refusing to rebind registry from org ${this.boundOrgId} to ${orgId} — create a fresh registry per org instead`,
            );
        }
        this.boundOrgId = orgId;
        this.markInitialized(orgId);
    }

    getBoundOrgId(): string | null {
        return this.boundOrgId;
    }

    // ── Registration ──────────────────────────────────────────────────────────
    register(provider: ATSPluginProvider): void {
        if (this.providers.has(provider.id)) {
            // Overwrite — useful when org re-authenticates a provider
            this._removeFromIndex(provider.id);
        }
        this.providers.set(provider.id, provider);
        this._indexProvider(provider);
        this.stateManager.setState(provider.id, provider.getAuthState());
        this.emit("provider:registered", provider.id);
    }

    unregister(providerId: string): void {
        this._removeFromIndex(providerId);
        this.providers.delete(providerId);
        // Drop the provider's auth state too — otherwise a re-registered
        // provider could inherit a stale "authenticated" state.
        this.stateManager.clearState(providerId);
        this.emit("provider:unregistered", providerId);
    }

    private _indexProvider(provider: ATSPluginProvider): void {
        for (const integration of provider.getIntegrations()) {
            for (const trigger of integration.getSupportedTriggers()) {
                for (const eventType of trigger.on) {
                    if (!this.triggerIndex.has(eventType)) {
                        this.triggerIndex.set(eventType, new Set());
                    }
                    console.log(`[Registry] Indexing ${eventType} for ${provider.id}:${integration.id}`);
                    this.triggerIndex
                        .get(eventType)!
                        .add(`${provider.id}:${integration.id}`);
                }
            }
        }
    }

    private _removeFromIndex(providerId: string): void {
        for (const [eventType, keys] of this.triggerIndex.entries()) {
            for (const key of keys) {
                if (key.startsWith(`${providerId}:`)) keys.delete(key);
            }
            if (keys.size === 0) this.triggerIndex.delete(eventType);
        }
    }

    // ── Queries ───────────────────────────────────────────────────────────────
    getProvider(id: string): ATSPluginProvider | undefined {
        return this.providers.get(id);
    }

    getAllProviders(): ATSPluginProvider[] {
        return Array.from(this.providers.values());
    }

    getProvidersByCapability(cap: PluginCapability): ATSPluginProvider[] {
        return this.getAllProviders().filter((p) => p.capabilities.includes(cap));
    }

    getIntegration(
        providerId: string,
        integrationId: string
    ): ATSIntegration | undefined {
        return this.providers
            .get(providerId)
            ?.getIntegrations()
            .find((i) => i.id === integrationId);
    }

    setEnabledIntegrations(map: Record<string, boolean>): void {
        this.enabledIntegrations = new Map(Object.entries(map));
    }

    /**
     * True only when the org explicitly enabled the integration.
     * Missing toggle = disabled: candidate_applied dispatch carries
     * real candidate data, so integrations must be opted into, never
     * on by default (mirrors dispatch()).
     
     * Disable specific integrations for this registry instance without
     * touching the org's stored toggles (e.g. AI scorers when the
     * org's monthly AI allowance is exhausted). Merges into the
     * existing map so other toggles keep their state.
     */
    disableIntegrations(integrationIds: string[]): void {
        for (const id of integrationIds) {
            this.enabledIntegrations.set(id, false);
        }
    }

    /** True when the integration is enabled — defaults to true when no explicit toggle exists (mirrors dispatch()). */
    isIntegrationEnabled(integrationId: string): boolean {
        return this.enabledIntegrations.get(integrationId) ?? false;
    }

    getInstalledIntegrations(): ATSIntegration[] {
        return this.getAllProviders().flatMap((p) => p.getIntegrations());
    }

    // ── Server Initialization ────────────────────────────────────────────────
    isInitialized(): boolean {
        return this.providers.size > 0;
    }

    isInitializedForOrg(orgId: string): boolean {
        return this.initializedOrgs.has(orgId);
    }

    markInitialized(orgId: string): void {
        this.initializedOrgs.add(orgId);
    }

    // ── Smart Trigger Dispatch ────────────────────────────────────────────────
    // Returns rich FiredTrigger[] so the UI can render toasts + activity log.
    async dispatch(
        event: TriggerEvent,
        context: ATSContext
    ): Promise<FiredTrigger[]> {
        // Cross-tenant guard: a registry bound to one org must never dispatch
        // another org's events with this org's providers/keys.
        if (this.boundOrgId !== null && context.organization_id !== this.boundOrgId) {
            throw new Error(
                `[Registry] Dispatch refused: registry is bound to org ${this.boundOrgId} but event is for org ${context.organization_id}`,
            );
        }
        const keys = this.triggerIndex.get(event.type) ?? new Set<string>();
        const fired: FiredTrigger[] = [];
        console.log(`[Registry] Dispatching ${event.type} to ${keys.size} integrations`);

        const tasks = Array.from(keys).map(async (key) => {
            const [providerId, integrationId] = key.split(":");
            console.log(`[Registry] Processing ${key}`);

            const provider = this.providers.get(providerId);
            const integration = provider
                ?.getIntegrations()
                .find((i) => i.id === integrationId);

            if (!provider || !integration) return;

            // Skip if provider not authenticated
            const auth = this.stateManager.getState(providerId);
            if (auth.status !== "authenticated") {
                console.warn(`[Registry] Skipping ${key}: not authenticated`);
                return;
            }

            // ── Enabled check ───────────────────────────────────────
            const integrationEnabled = this.enabledIntegrations.get(integrationId) ?? false;
            if (!integrationEnabled) return;

            // Evaluate trigger conditions
            for (const trigger of integration.getSupportedTriggers()) {
                if (!trigger.on.includes(event.type)) continue;
                if (trigger.condition) {
                    // B3: the condition call used to sit outside the try
                    // below — a throwing condition was swallowed by
                    // Promise.allSettled with no log and no event. Treat
                    // it like an execution failure: log + emit, skip this
                    // trigger.
                    let pass: boolean;
                    try {
                        pass = await trigger.condition(event, context);
                    } catch (err) {
                        const error = err instanceof Error ? err.message : String(err);
                        console.error(`[Registry] Condition failed for ${key}:`, error);
                        this.emit("integration:error", { key, event, error });
                        continue;
                    }
                    if (!pass) continue;
                }

                try {
                    const result = await integration.execute(event, context);
                    console.log(`[Registry] Integration ${integration.id} completed for ${event.type}`);
                    const entry: FiredTrigger = {
                        integrationId: integration.id,
                        integrationName: integration.name,
                        icon: integration.icon,
                        provider: provider.name,
                        providerColor: provider.providerColor ?? "#6b7280",
                        candidateName: context.candidate?.name ?? "Unknown",
                        result,
                        at: new Date(),
                    };
                    fired.push(entry);
                    this.emit("integration:executed", entry);
                } catch (err) {
                    const error = err instanceof Error ? err.message : String(err);
                    this.emit("integration:error", { key, event, error });
                }
            }
        });

        await Promise.allSettled(tasks);
        return fired;
    }
};

// ── Singleton ─────────────────────────────────────────────────────────────────
// Module-level — shared across the entire client bundle automatically.
export const pluginRegistry = new ATSPluginRegistry();
