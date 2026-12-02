// Provider: Resend  ·  email delivery configuration (no integrations)
//
// Resend is Applico's email transport, not an automation integration:
// every product email is sent by send_org_email
// (src/server/email/org-mailer.ts), which reads this plugin's stored
// config (API key, From address, company name, recruiter / hiring
// manager contact emails) server-side. The former plugin
// application-confirmation integration was removed: the apply
// flow sends the single application confirmation directly (with the
// portal link), and a plugin confirmation on candidate_applied would
// double-send now that trigger contexts carry DB-resolved candidate
// data. This provider therefore exposes no integrations — it owns
// config + authentication (key verification) + domain listing only.

import { ATSIntegration, ATSPluginProvider } from "@/lib/plugin-interfaces";
import { pluginRegistry } from "@/lib/plugin-registry";
import { verifyResend } from "@/server/actions/stage_actions";
import { InstalledPlugin, PluginAuthState, PluginCapability } from "@/types";

export class ResendProvider implements ATSPluginProvider {
    readonly id = "resend";
    readonly name = "Resend";
    readonly description = "Email delivery: sending domain, From identity, and staff contact emails for Applico mail.";
    readonly capabilities: PluginCapability[] = ["communication"];
    readonly providerColor = "#000000";

    private authState: PluginAuthState;
    private apiKey: string;
    private fromAddress: string;
    private companyName: string;
    private hiringManagerEmail: string;
    private recruiterEmail: string;
    private offerSigningUrl: string | undefined;

    constructor(installed: InstalledPlugin) {
        const storedKey = installed.settings.credentials?.apiKey ?? "";
        this.fromAddress = installed.settings.config?.fromAddress as string ?? "";
        this.companyName = installed.settings.config?.companyName as string ?? "Company";
        this.hiringManagerEmail = installed.settings.config?.hiringManagerEmail as string ?? "";
        this.recruiterEmail = installed.settings.config?.recruiterEmail as string ?? "";
        this.offerSigningUrl = installed.settings.config?.offerSigningUrl as string | undefined;

        // A stored key arrives MASKED (•••• + last 4) on the client and
        // must never count as verified: a masked value is truthy, so the
        // old `apiKey ? authenticated` check showed "Connected · API
        // verified" on every page load without any verification this
        // session — including after a rotation broke decryption (generic
        // mask, still truthy). Only a real, unmasked key authenticates,
        // which only ever happens server-side (decrypted at point of
        // use); dispatch() skips providers unless status is
        // "authenticated", so server dispatch is unaffected.
        this.apiKey = is_masked_api_key(storedKey) ? "" : storedKey;

        this.authState = this.apiKey
            ? { status: "authenticated", credentials: installed.settings.credentials }
            : { status: "unauthenticated" };
    }

    getAuthState(): PluginAuthState {
        return this.authState;
    }

    async authenticate(credentials: Record<string, string>): Promise<void> {
        this.authState = { status: "authenticating" };
        pluginRegistry.stateManager.setState(this.id, this.authState);
        try {
            // Validate: GET https://api.resend.com/domains  (returns 200 if key is valid)
            const result = await verifyResend(credentials.apiKey);
            if (!result.success) throw new Error(result.message);

            // Verified — but the browser must not retain a usable key:
            // keep only the MASKED form in registry state (readable via
            // useProviderAuthState()/getAllStates()) and don't store the
            // full key on the instance either. The caller persists it via
            // onSave right after; the encrypted server copy is the only
            // copy. Client-side integrations never execute (display only).
            this.apiKey = "";
            this.authState = { status: "authenticated", credentials: mask_credentials(credentials) };
            pluginRegistry.stateManager.setState(this.id, this.authState);
        } catch (e) {
            this.authState = { status: "error", error: (e as Error).message };
            pluginRegistry.stateManager.setState(this.id, this.authState);
            throw e;
        }
    }

    async deauthenticate(): Promise<void> {
        this.apiKey = "";
        this.authState = { status: "unauthenticated" };
        pluginRegistry.stateManager.setState(this.id, this.authState);
    }

    getIntegrations(): ATSIntegration[] {
        // No integrations: Resend is the transport behind send_org_email
        // (see file header). Application confirmations are sent by the
        // apply flow directly, exactly once.
        return [];
    }
};

// ── Factory ───────────────────────────────────────────────────────────────────
export const createResendProvider = (installed: InstalledPlugin) =>
    new ResendProvider(installed);

// ── Mask helpers (client-safe) ────────────────────────────────────────────────
// src/lib/plugin-encryption.ts is server-only (node:crypto), so the masked
// check/mask is duplicated here in a few lines: a masked display value
// (`••••` + last 4, or the generic `••••••••` shown when decryption
// failed) is NEVER a usable key.
const is_masked_api_key = (value: string): boolean =>
    value.startsWith("••••");

const mask_api_key = (value: string): string =>
    !value || value.length <= 4 ? "••••••••" : `••••${value.slice(-4)}`;

/** Copy of a credentials map with every value masked (`••••` + last 4). */
const mask_credentials = (
    credentials: Record<string, string>,
): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [name, value] of Object.entries(credentials)) {
        out[name] = typeof value === "string" ? mask_api_key(value) : value;
    }
    return out;
};
