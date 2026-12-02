"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { useAuthenticateProvider, useProviderAuthState } from "@/hooks/use-plugin-registry";
import type { OrgPluginSettings, PluginAuthState } from "@/types";
import { pluginRegistry } from "@/lib/plugin-registry";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConfigProps, mask_key_for_display } from "./shared/types";
import ApiKeySection from "./shared/api-key-section";
import { verifyResend } from "@/server/actions/stage_actions";
import { listResendDomains, sendResendTestEmail } from "@/server/actions/plugin-actions";


const ResendConfig = ({ pluginId, onSave, settings }: ConfigProps) => {
    const authenticate = useAuthenticateProvider();
    const auth = useProviderAuthState("resend");
    const isConnected = auth.status === "authenticated";

    // apiKey holds ONLY a key the user typed this session (pending save).
    // The stored key is never sent to the browser — settings carries a
    // masked value (•••• + last 4), shown for display only.
    const [apiKey, setApiKey] = useState("");
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    // Connect/disconnect failures surface inline (via the error auth
    // below) with the server's real message — never a generic alert.
    const [connectError, setConnectError] = useState<string | null>(null);
    // A stored (masked) key means the plugin is configured even though
    // nothing was verified this session — config can still be saved.
    const maskedKey = mask_key_for_display(settings?.credentials?.apiKey);
    const hasSavedKey = Boolean(maskedKey);
    const displayAuth = connectError ? { status: "error" as const, error: connectError } : auth;
    const [domains, setDomains] = useState<{ name: string; status: string }[]>([]);
    const [domainsLoading, setDomainsLoading] = useState(false);
    const [domainsError, setDomainsError] = useState<string | null>(null);
    // Validation error for the From-domain text input (shown under it).
    const [domainError, setDomainError] = useState<string | null>(null);
    // Per-field validation errors from handleSave (U7).
    const [fieldErrors, setFieldErrors] = useState<{
        hiringManagerEmail?: string;
        recruiterEmail?: string;
        fromAlias?: string;
    }>({});
    // Save failures render inline in this section (with the server's real
    // message), not only in the page-level banner.
    const [saveError, setSaveError] = useState<string | null>(null);
    // Test-send result for the STORED configuration (separate from save errors).
    const [testState, setTestState] = useState<{ ok: boolean; message: string } | null>(null);
    const [testing, setTesting] = useState(false);

    const [config, setConfig] = useState({
        companyName: "",
        fromAlias: "recruiting",
        fromDomain: "",
        hiringManagerEmail: "",
        recruiterEmail: "",
    });

    useEffect(() => {
        // NOTE: the stored API key is intentionally NOT hydrated into
        // apiKey state — settings carries only a masked value, and a masked
        // value must never be treated as (or re-saved as) a key.
        // Hydrate the sender config from stored settings so saving doesn't
        // wipe values the user didn't touch this session.
        const stored = settings?.config;
        if (stored) {
            const fromAddress = typeof stored.fromAddress === "string" ? stored.fromAddress : "";
            const [alias, domain] = fromAddress.includes("@") ? fromAddress.split("@") : ["", ""];
            setConfig((prev) => ({
                ...prev,
                companyName: typeof stored.companyName === "string" ? stored.companyName : prev.companyName,
                fromAlias: alias || prev.fromAlias,
                fromDomain: domain || prev.fromDomain,
                hiringManagerEmail: typeof stored.hiringManagerEmail === "string" ? stored.hiringManagerEmail : prev.hiringManagerEmail,
                recruiterEmail: typeof stored.recruiterEmail === "string" ? stored.recruiterEmail : prev.recruiterEmail,
            }));
        }
    }, [settings]);

    // ── Dirty tracking (U8) ────────────────────────────────────────────────
    // Snapshot of the last-saved values, derived the same way the
    // hydration effect above derives them. Save is enabled whenever
    // there are unsaved edits — not only once connected/saved — and a
    // beforeunload guard warns before navigating away with edits.
    const initialConfig = useMemo(() => {
        const stored = settings?.config;
        const fromAddress = typeof stored?.fromAddress === "string" ? stored.fromAddress : "";
        const [alias, domain] = fromAddress.includes("@") ? fromAddress.split("@") : ["", ""];
        return {
            companyName: typeof stored?.companyName === "string" ? stored.companyName : "",
            fromAlias: alias || "recruiting",
            fromDomain: domain || "",
            hiringManagerEmail: typeof stored?.hiringManagerEmail === "string" ? stored.hiringManagerEmail : "",
            recruiterEmail: typeof stored?.recruiterEmail === "string" ? stored.recruiterEmail : "",
        };
    }, [settings]);
    const isDirty =
        JSON.stringify(config) !== JSON.stringify(initialConfig) ||
        apiKey.trim() !== "";

    useEffect(() => {
        if (!isDirty) return;
        const guard = (e: BeforeUnloadEvent) => {
            e.preventDefault();
        };
        window.addEventListener("beforeunload", guard);
        return () => window.removeEventListener("beforeunload", guard);
    }, [isDirty]);

    const handleConnect = async (key?: string) => {
        // The key comes from ApiKeySection — the parent's apiKey state is
        // still stale at click time (setState hasn't re-rendered yet).
        const apiKeyToUse = (key ?? apiKey).trim();
        if (!apiKeyToUse) return;
        setConnectError(null);
        try {
            // 1. Verify ONLY — no badge change yet.
            const check = await verifyResend(apiKeyToUse);
            if (!check.success) throw new Error(check.message);
            // 2. Persist FIRST (encrypted server-side). If this throws —
            // e.g. missing PLUGIN_ENCRYPTION_KEY — the badge never
            // claimed "Connected" for a key that isn't stored.
            await onSave({ ...settings, active: true, credentials: { apiKey: apiKeyToUse } });
            // 3. Only now mark the session authenticated. authenticate()
            // re-verifies and keeps only the masked key client-side.
            await authenticate("resend", { apiKey: apiKeyToUse });
            setApiKey("");
        } catch (e) {
            setConnectError((e as Error).message || "Failed to connect Resend");
        }
    };

    const handleDisconnect = async () => {
        if (!confirm("Disconnect Resend? The stored API key will be removed and candidate email will fall back to Applico's platform address until you reconnect.")) return;
        setConnectError(null);
        try {
            // Clear server-side FIRST; only drop the local auth state on
            // success, so a failed clear doesn't leave the UI claiming
            // "Not connected" while the server still holds the key.
            await onSave({ ...settings, active: false, credentials: {} });
            setDomains([]);
            setDomainsError(null);
            setApiKey("");
            await pluginRegistry.getProvider("resend")?.deauthenticate();
        } catch (e) {
            setConnectError((e as Error).message || "Failed to disconnect Resend");
        }
    };

    // ── Verified domains (H14) ───────────────────────────────────────────────
    // Real list from the server action (GET /domains with the org's stored
    // key, decrypted server-side). Loads once a key is connected or saved;
    // a sending-only key can't list domains, so that failure leaves the
    // domain field as a text input instead of a dead select.
    const loadDomains = useCallback(async () => {
        setDomainsLoading(true);
        setDomainsError(null);
        try {
            const result = await listResendDomains();
            if (!result.success) throw new Error(result.message);
            setDomains(result.domains ?? []);
        } catch (e) {
            setDomains([]);
            setDomainsError((e as Error).message || "Failed to load verified domains");
        } finally {
            setDomainsLoading(false);
        }
    }, []);

    const domainsLoadedFor = useRef<string | null>(null);
    useEffect(() => {
        const key = maskedKey ?? "";
        if ((isConnected || key) && domainsLoadedFor.current !== key) {
            domainsLoadedFor.current = key;
            void loadDomains();
        }
        if (!isConnected && !key) {
            domainsLoadedFor.current = null;
            setDomains([]);
            setDomainsError(null);
        }
    }, [isConnected, maskedKey, loadDomains]);

    // Send a REAL test email through the stored configuration to the
    // current user's own inbox; the server reports Resend's real result.
    const handleTestSend = async () => {
        setTesting(true);
        setTestState(null);
        try {
            const result = await sendResendTestEmail();
            setTestState({ ok: result.success, message: result.message });
        } catch (e) {
            setTestState({ ok: false, message: (e as Error).message || "Failed to send test email" });
        } finally {
            setTesting(false);
        }
    };

    // ── Save ───────────────────────────────────────────────────────────────────
    const handleSave = async () => {
        setSaving(true);
        setDomainError(null);
        setSaveError(null);
        // U7: validate everything the form collects, like the existing
        // domain check — malformed contact emails used to save silently,
        // and a typed domain with an empty alias silently discarded the
        // alias (falling back to the stored From address).
        const errors: {
            hiringManagerEmail?: string;
            recruiterEmail?: string;
            fromAlias?: string;
        } = {};
        const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (config.hiringManagerEmail.trim() && !emailRe.test(config.hiringManagerEmail.trim())) {
            errors.hiringManagerEmail = "Enter a valid email address.";
        }
        if (config.recruiterEmail.trim() && !emailRe.test(config.recruiterEmail.trim())) {
            errors.recruiterEmail = "Enter a valid email address.";
        }
        const domain = config.fromDomain.trim();
        let domainInvalid = false;
        if (domain && !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(domain)) {
            domainInvalid = true;
        }
        const alias = config.fromAlias.trim();
        if (domain && !alias) {
            errors.fromAlias = "Enter a sender name — the From address needs both parts (e.g. recruiting@yourdomain.com).";
        } else if (alias && !/^[a-z0-9._-]+$/i.test(alias)) {
            errors.fromAlias = "Use only letters, numbers, dots, underscores and hyphens.";
        }
        if (domainInvalid) {
            setDomainError("Enter a valid domain, e.g. mail.acme.com");
        }
        if (domainInvalid || Object.keys(errors).length > 0) {
            setFieldErrors(errors);
            setSaving(false);
            return;
        }
        setFieldErrors({});
        try {
            // A typed domain must look like a domain; the select only ever
            // offers verified ones, but the text fallback (sending-only
            // keys, load failures, no verified domains) is user-typed.
            // Preserve the stored From address when the form doesn't
            // supply a complete one.
            const storedFromAddress = typeof settings?.config?.fromAddress === "string"
                ? settings.config.fromAddress
                : "";
            const fromAddress = config.fromAlias.trim() && domain
                ? `${config.fromAlias.trim()}@${domain}`
                : storedFromAddress || undefined;
            // Send ONLY the server-allowlisted config keys. The form's
            // fromAlias/fromDomain are editing state — the server stores
            // the derived fromAddress and rejects unknown keys, so
            // spreading the form state here used to fail every save.
            const nextConfig: Record<string, unknown> = {
                companyName: config.companyName.trim(),
                hiringManagerEmail: config.hiringManagerEmail.trim(),
                recruiterEmail: config.recruiterEmail.trim(),
                ...(fromAddress ? { fromAddress } : {}),
            };
            const typedKey = apiKey.trim();
            if (typedKey) {
                // A typed key is verified exactly like Connect before
                // anything persists: an unverified key must never be
                // saved or activated. On failure the typed key stays in
                // the form and nothing is stored.
                const check = await verifyResend(typedKey);
                if (!check.success) throw new Error(check.message);
                await onSave({
                    ...settings,
                    active: true,
                    credentials: { apiKey: typedKey },
                    config: nextConfig,
                });
                await authenticate("resend", { apiKey: typedKey });
            } else {
                // Config-only save: keep the current active state and
                // omit credentials so the server preserves the stored
                // (encrypted) key.
                const next_settings: OrgPluginSettings = {
                    ...settings,
                    active: settings.active,
                    config: nextConfig,
                };
                delete next_settings.credentials;
                await onSave(next_settings);
            }
            setApiKey("");
            setSaved(true);
            setTimeout(() => setSaved(false), 2500);
        } catch (e) {
            setSaveError((e as Error).message || "Failed to save Resend settings");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="relative">
            {/* Top bar */}
            <div
                className="border px-4 flex items-center h-14 gap-3 sticky top-0 z-10 bg-foreground rounded-md">
                {/* Resend wordmark */}
                <div className="flex items-center gap-3">
                    <div
                        className="flex items-center justify-center w-8 h-8 rounded-full bg-card">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                            <path d="M3 5.5L12 12L21 5.5" stroke="#000" strokeWidth="2" strokeLinecap="round" />
                            <rect x="3" y="5" width="18" height="14" rx="2" stroke="#000" strokeWidth="2" />
                        </svg>
                    </div>
                    <div>
                        <div className="text-sm font-semibold text-background/80">Resend</div>
                        <div className="text-xs text-background/20">
                            Candidate email
                        </div>
                    </div>
                </div>

                <div style={{ flex: 1 }} />

                {/* Status pill */}
                <div
                    className="flex items-center gap-6 py-1 px-3 rounded-md text-sm"
                    style={{
                        background: isConnected ? "#0d1a14" : hasSavedKey ? "#171207" : "#111",
                        border: `1px solid ${isConnected ? "#10b981" : hasSavedKey ? "#f59e0b" : "#1f1f1f"}`,
                        color: isConnected ? "#10b981" : hasSavedKey ? "#f59e0b" : "#4b5563",
                        // fontFamily: "'Geist Mono', monospace",
                    }}>
                    <div className="w-5 h-5 rounded-full  bg-card shadow-[0_0_4px_#10b981] dark:bg-card dark:shadow-[0_0_4px_#374151]">
                        <div className="w-5 h-5 rounded-full" style={{ background: isConnected ? "#10b981" : hasSavedKey ? "#f59e0b" : "#374151" }} />
                    </div>
                    {isConnected ? "Connected" : hasSavedKey ? "Saved" : "Not connected"}
                </div>

                {/* Unsaved-changes indicator (U8) */}
                {isDirty && !saving && (
                    <span className="text-xs font-semibold whitespace-nowrap" style={{ color: "#f59e0b" }}>
                        ● Unsaved changes
                    </span>
                )}

                {/* Save — enabled whenever there are unsaved edits (U8), not
                    only once connected/saved. A user who typed a new key but
                    hasn't clicked Connect can now save; a no-op save stays
                    disabled. */}
                <Button
                    onClick={handleSave}
                    disabled={!isDirty || saving}
                    className="rounded-md"
                    style={{
                        padding: "7px 18px", borderRadius: 6,
                        background: saved ? "#0d1a14" : (isDirty ? "#fff" : "#111"),
                        border: saved ? "1px solid #10b981" : "none",
                        color: saved ? "#10b981" : (isDirty ? "#000" : "#374151"),
                        fontSize: 12, fontWeight: 600,
                        cursor: isDirty ? "pointer" : "not-allowed",
                        fontFamily: "'Geist Mono', monospace",
                        transition: "all 0.2s",
                    }}
                >
                    {saving ? "Saving…" : saved ? "✓ Saved" : "Save changes"}
                </Button>
            </div>

            <div className="space-y-6 border rounded-md p-4">
                <div>
                    {/* Page header */}
                    <div className="mb-6">
                        <h1 className="text-[20px] font-semibold tracking-tight">
                            Resend Settings
                        </h1>
                        <p className="mt-1 text-[13px] text-muted-foreground leading-tight">
                            Sending identity for candidate email (confirmations, interviews, automation). When Resend is active, candidate email is sent from the From address below through your Resend account; otherwise Applico&apos;s platform address is used.
                        </p>
                    </div>

                    {/* Save failures surface here, in the Resend section —
                        not only in the page-level banner. */}
                    {saveError && (
                        <div role="alert" className="rounded-md border border-red-500/50 bg-red-500/10 px-4 py-3 text-sm text-red-400 mb-6">
                            ⚠ {saveError}
                        </div>
                    )}

                    {/* Sections */}
                    <ApiKeySection
                        apiKey={apiKey}
                        maskedKey={maskedKey}
                        onApiKeyChange={setApiKey}
                        auth={displayAuth}
                        onConnect={handleConnect}
                        onDisconnect={handleDisconnect}
                        pluginId={pluginId}
                    />

                    <SenderSection
                        config={config}
                        onChange={setConfig}
                        domains={domains}
                        auth={displayAuth}
                        domainsLoading={domainsLoading}
                        domainsError={domainsError}
                        hasSavedKey={hasSavedKey}
                        domainError={domainError}
                        fieldErrors={fieldErrors}
                    />

                    {/* Test-send through the STORED configuration — sends a
                        real email to your own inbox and reports Resend's
                        real result. Disabled until a key is stored. */}
                    <section className="bg-card overflow-hidden rounded-md mb-3 border">
                        <div className="p-4 border-b bg-transparent">
                            <div className="text-[13px] uppercase tracking-wide font-bold">
                                Test Email
                            </div>
                            <div className="text-[11px] mt-0.5">
                                Sends a real email through your stored Resend key and From address to your account email, and reports Resend&apos;s result.
                            </div>
                        </div>
                        <div className="my-5 px-4">
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <Button
                                    variant="outline"
                                    onClick={handleTestSend}
                                    disabled={!hasSavedKey || testing}
                                >
                                    {testing ? "Sending…" : "Send test email"}
                                </Button>
                                {testState && (
                                    <span style={{
                                        fontSize: 11, fontFamily: "monospace",
                                        color: testState.ok ? "#10b981" : "#f87171",
                                    }}>
                                        {testState.ok ? "✓ " : "⚠ "}{testState.message}
                                    </span>
                                )}
                            </div>
                            {!hasSavedKey && (
                                <p style={{ margin: "5px 0 0", fontSize: 11, color: "#374151", fontFamily: "monospace" }}>
                                    Connect a Resend API key first — the test email sends through your stored key.
                                </p>
                            )}
                        </div>
                    </section>

                </div>
            </div>
        </div>
    )
};

export default ResendConfig;



// ─────────────────────────────────────────────────────────────────────────────
// Sender config
// ─────────────────────────────────────────────────────────────────────────────
type SenderConfig = {
    companyName: string;
    fromAlias: string;
    fromDomain: string;
    hiringManagerEmail: string;
    recruiterEmail: string;
};

type SenderSectionProps = {
    config: SenderConfig;
    onChange: (config: SenderConfig) => void;
    domains: { name: string; status: string }[];
    domainsLoading: boolean;
    domainsError: string | null;
    hasSavedKey: boolean;
    domainError: string | null;
    auth: PluginAuthState;
    fieldErrors: {
        hiringManagerEmail?: string;
        recruiterEmail?: string;
        fromAlias?: string;
    };
};

const SenderSection = ({ config, onChange, domains, domainsLoading, domainsError, hasSavedKey, domainError, auth, fieldErrors }: SenderSectionProps) => {
    const isConnected = auth.status === "authenticated";
    const hasKey = isConnected || hasSavedKey;
    // Only verified domains may send. Keep a stored domain selectable even
    // if it no longer appears in the verified list, so a save can't strand it.
    const verifiedDomains = domains.filter(d => d.status === "verified");
    const domainOptions = config.fromDomain && !verifiedDomains.some(d => d.name === config.fromDomain)
        ? [...verifiedDomains, { name: config.fromDomain, status: "stored" }]
        : verifiedDomains;
    // No verified domains to pick from (sending-only key, load failure, or
    // none verified): fall back to a validated text input instead of a
    // permanently disabled select.
    const useDomainInput = domainOptions.length === 0 && !domainsLoading;

    return (
        <section className="bg-card overflow-hidden rounded-md mb-3 border">
            <div className="p-4 border-b bg-transparent">
                <div className="text-[13px] uppercase tracking-wide font-bold">
                    Sender Configuration
                </div>

                <div className="text-[11px] mt-0.5" >
                    Sets the From address and sender name on candidate email sent through your Resend account
                </div>
            </div>

            <div className="p-4" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 0 }}>
                <div className="mt-5">
                    <label style={{
                        display: "block", fontSize: 11, fontWeight: 600,
                        color: auth.status === "error" ? "#f87171" : "#6b7280",
                        fontFamily: "'Geist Mono', monospace",
                        letterSpacing: "0.08em", textTransform: "uppercase",
                        marginBottom: 6,
                    }}>
                        Sender display name
                    </label>
                    <Input
                        value={config.companyName}
                        onChange={e => onChange({ ...config, companyName: e.target.value })}
                        placeholder="Acme Corp"
                    />
                    <p style={{ margin: "5px 0 0", fontSize: 11, color: "#374151", fontFamily: "monospace" }}>
                        Sender display name for candidate email (defaults to your organization name)
                    </p>
                </div>

                <div className="mt-5">
                    <label style={{
                        display: "block", fontSize: 11, fontWeight: 600,
                        color: auth.status === "error" ? "#f87171" : "#6b7280",
                        fontFamily: "'Geist Mono', monospace",
                        letterSpacing: "0.08em", textTransform: "uppercase",
                        marginBottom: 6,
                    }}>
                        From Address
                    </label>
                    <div style={{ display: "flex", gap: 0, borderRadius: 6, overflow: "hidden", border: "1px solid #1f1f1f" }}>
                        <input
                            value={config.fromAlias}
                            onChange={e => onChange({ ...config, fromAlias: e.target.value })}
                            placeholder="recruiting"
                            style={{
                                flex: 1, background: "#111", border: "none",
                                padding: "9px 12px", color: "#e5e7eb", fontSize: 13,
                                fontFamily: "'Geist Mono', monospace", outline: "none",
                            }}
                        />
                        <div style={{
                            padding: "9px 10px", background: "#0d0d0d",
                            color: "#374151", fontSize: 13,
                            fontFamily: "'Geist Mono', monospace",
                            borderLeft: "1px solid #1f1f1f",
                            display: "flex", alignItems: "center",
                        }}>@</div>
                        {useDomainInput ? (
                            <input
                                value={config.fromDomain}
                                onChange={e => onChange({ ...config, fromDomain: e.target.value })}
                                placeholder="yourdomain.com"
                                disabled={!hasKey}
                                style={{
                                    flex: 1, background: "#0d0d0d", border: "none",
                                    borderLeft: "1px solid #1f1f1f",
                                    color: "#e5e7eb", padding: "9px 12px", fontSize: 13,
                                    fontFamily: "'Geist Mono', monospace",
                                    outline: "none", minWidth: 160,
                                }}
                            />
                        ) : (
                            <select
                                value={config.fromDomain}
                                onChange={e => onChange({ ...config, fromDomain: e.target.value })}
                                disabled={domainsLoading || domainOptions.length === 0}
                                style={{
                                    background: "#0d0d0d", border: "none",
                                    borderLeft: "1px solid #1f1f1f",
                                    color: domainOptions.length > 0 ? "#e5e7eb" : "#374151",
                                    padding: "9px 12px", fontSize: 13,
                                    fontFamily: "'Geist Mono', monospace",
                                    outline: "none", cursor: domainOptions.length > 0 ? "pointer" : "not-allowed",
                                    minWidth: 160,
                                }}
                            >
                                {domainsLoading && <option>Loading…</option>}
                                {!domainsLoading && domainOptions.length === 0 && <option value="">No verified domains</option>}
                                {domainOptions.map(d => (
                                    <option key={d.name} value={d.name}>{d.name}{d.status === "stored" ? " (unverified)" : ""}</option>
                                ))}
                            </select>
                        )}
                    </div>
                    <p style={{ margin: "5px 0 0", fontSize: 11, color: "#374151", fontFamily: "monospace" }}>
                        The address candidate email is sent from — it must be on a domain verified in your Resend account.
                    </p>
                    {config.fromAlias && config.fromDomain && (
                        <p style={{ margin: "5px 0 0", fontSize: 11, color: "#10b981", fontFamily: "monospace" }}>
                            → {config.companyName || "(your organization name)"} &lt;{config.fromAlias}@{config.fromDomain}&gt;
                        </p>
                    )}

                    {domainError && (
                        <p style={{ margin: "5px 0 0", fontSize: 11, color: "#f87171", fontFamily: "monospace" }}>
                            ⚠ {domainError}
                        </p>
                    )}
                    {fieldErrors.fromAlias && (
                        <p style={{ margin: "5px 0 0", fontSize: 11, color: "#f87171", fontFamily: "monospace" }}>
                            ⚠ {fieldErrors.fromAlias}
                        </p>
                    )}
                    {!hasKey && auth.status !== "error" && (
                        <p style={{ margin: "5px 0 0", fontSize: 11, color: "#374151", fontFamily: "monospace" }}>
                            Connect an API key to load verified domains
                        </p>
                    )}
                    {hasKey && domainsLoading && (
                        <p style={{ margin: "5px 0 0", fontSize: 11, color: "#374151", fontFamily: "monospace" }}>
                            Loading verified domains…
                        </p>
                    )}
                    {hasKey && !domainsLoading && domainsError && (
                        <p style={{ margin: "5px 0 0", fontSize: 11, color: "#f59e0b", fontFamily: "monospace" }}>
                            ⚠ {domainsError}
                        </p>
                    )}
                    {hasKey && !domainsLoading && !domainsError && domainOptions.length === 0 && (
                        <p style={{ margin: "5px 0 0", fontSize: 11, color: "#374151", fontFamily: "monospace" }}>
                            No verified domains in this Resend account — add one in Resend, or type the domain
                        </p>
                    )}
                    {hasKey && !domainsLoading && !domainsError && domainOptions.length > 0 && (
                        <p style={{ margin: "5px 0 0", fontSize: 11, color: "#374151", fontFamily: "monospace" }}>
                            Must use a verified Resend domain
                        </p>
                    )}
                    {auth.status === "error" && (
                        <p style={{ margin: "5px 0 0", fontSize: 11, color: "#f87171", fontFamily: "monospace" }}>
                            ⚠ {auth.error}
                        </p>
                    )}
                </div>
            </div>

            <Separator />

            <div className="p-4" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div className="mt-5">
                    <label style={{
                        display: "block", fontSize: 11, fontWeight: 600,
                        color: auth.status === "error" ? "#f87171" : "#6b7280",
                        fontFamily: "'Geist Mono', monospace",
                        letterSpacing: "0.08em", textTransform: "uppercase",
                        marginBottom: 6,
                    }}>
                        Hiring Manager Email
                    </label>
                    <Input
                        value={config.hiringManagerEmail}
                        onChange={e => onChange({ ...config, hiringManagerEmail: e.target.value })}
                        placeholder="manager@acme.com"
                        type="email"

                    />
                    {fieldErrors.hiringManagerEmail && (
                        <p style={{ margin: "5px 0 0", fontSize: 11, color: "#f87171", fontFamily: "monospace" }}>
                            ⚠ {fieldErrors.hiringManagerEmail}
                        </p>
                    )}
                    <p style={{ margin: "5px 0 0", fontSize: 11, color: "#374151", fontFamily: "monospace" }}>
                        Used by automation rules that email the recruiter / hiring manager.
                    </p>
                </div>

                <div className="mt-5">
                    <label style={{
                        display: "block", fontSize: 11, fontWeight: 600,
                        color: auth.status === "error" ? "#f87171" : "#6b7280",
                        fontFamily: "'Geist Mono', monospace",
                        letterSpacing: "0.08em", textTransform: "uppercase",
                        marginBottom: 6,
                    }}>
                        Recruiter Email
                    </label>
                    <Input
                        value={config.recruiterEmail}
                        onChange={e => onChange({ ...config, recruiterEmail: e.target.value })}
                        placeholder="recruiter@acme.com"
                        type="email"

                    />
                    {fieldErrors.recruiterEmail && (
                        <p style={{ margin: "5px 0 0", fontSize: 11, color: "#f87171", fontFamily: "monospace" }}>
                            ⚠ {fieldErrors.recruiterEmail}
                        </p>
                    )}
                    <p style={{ margin: "5px 0 0", fontSize: 11, color: "#374151", fontFamily: "monospace" }}>
                        Used by automation rules that email the recruiter / hiring manager.
                    </p>
                </div>
            </div>
        </section>
    );
};
