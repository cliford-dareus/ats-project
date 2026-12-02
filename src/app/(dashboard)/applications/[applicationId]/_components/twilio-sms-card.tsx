"use client";

// Twilio SMS card — application detail page, right column.
//
// States, in plain terms (never a false claim):
//   • Twilio not connected — link to Settings → Twilio.
//   • No consent on file — the card says so and refuses to send; a
//     recruiter can record consent (checkbox + optional note; who +
//     when is the audit trail).
//   • Consented — send form (message, {{candidate.name}} /
//     {{job.title}} tokens, 1600-char Twilio limit) + the destination
//     phone from the candidate record + the org's sender number.
//   • Opted out — the card says so and refuses to send; re-opt-in
//     records a new consent row.
// A send reports Twilio's real result (message SID + queued status)
// or Twilio's real error — a failure is never shown as sent. "Queued"
// means Twilio accepted the message; delivery itself is asynchronous.

import { useEffect, useState } from "react";
import Link from "next/link";
import { MessageSquareText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useHasPermission } from "@/lib/use-permission";
import {
    get_sms_history_action,
    get_twilio_sms_state_action,
    record_twilio_sms_consent_action,
    refresh_sms_status_action,
    send_twilio_sms_action,
    type SmsHistoryItem,
} from "@/server/actions/twilio-actions";
import type { TwilioSmsConsentState } from "@/types";

type Props = {
    applicationId: number;
    candidateName: string;
    candidatePhone: string;
    jobTitle: string;
    initialConsent: TwilioSmsConsentState | null;
    pluginEnabled: boolean;
    fromNumber: string;
    /** Application can_contact — false blocks sending (server enforces too). */
    canContact: boolean;
};

/** Client mirror of the server's E.164 normalization, for the pre-send warning. */
function normalize_e164(phone: string): string | null {
    const cleaned = phone.replace(/[\s()\-]/g, "");
    return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
}

const TERMINAL_SMS_STATUSES = new Set(["delivered", "undelivered", "failed", "canceled", "read"]);

function sms_status_badge(status: string | null): { label: string; className: string } {
    if (!status) return { label: "No status", className: "bg-muted text-muted-foreground border-border" };
    // Twilio's verbatim status — "queued" is never relabeled as sent.
    const label = status.charAt(0).toUpperCase() + status.slice(1);
    if (status === "delivered" || status === "read") {
        return { label, className: "bg-emerald-50 text-emerald-700 border-emerald-100" };
    }
    if (status === "failed" || status === "undelivered") {
        return { label, className: "bg-red-50 text-red-700 border-red-100" };
    }
    if (status === "queued" || status === "sending" || status === "sent") {
        return { label, className: "bg-blue-50 text-blue-700 border-blue-100" };
    }
    return { label, className: "bg-muted text-muted-foreground border-border" };
}

export const TWILIO_SMS_MAX_LENGTH = 1600;

function format_date_time(value: string | null | undefined): string {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return `${date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
    })} at ${date.toLocaleTimeString(undefined, {
        hour: "numeric",
        minute: "2-digit",
    })}`;
}

function consent_badge(consent: TwilioSmsConsentState | null): { label: string; className: string } {
    if (!consent) {
        return { label: "No consent on file", className: "bg-amber-50 text-amber-700 border-amber-100" };
    }
    if (consent.status === "consented") {
        return { label: "Consented", className: "bg-emerald-50 text-emerald-700 border-emerald-100" };
    }
    return { label: "Opted out", className: "bg-red-50 text-red-700 border-red-100" };
}

const TwilioSmsCard = ({
    applicationId,
    candidateName,
    candidatePhone,
    jobTitle,
    initialConsent,
    pluginEnabled,
    fromNumber,
    canContact,
}: Props) => {
    const hasPermission = useHasPermission();
    const canEdit = hasPermission("application:edit");
    const [consent, setConsent] = useState<TwilioSmsConsentState | null>(initialConsent);
    const [messageText, setMessageText] = useState("");
    const [consentConfirmed, setConsentConfirmed] = useState(false);
    const [consentNote, setConsentNote] = useState("");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
    const [history, setHistory] = useState<SmsHistoryItem[]>([]);
    const [historyError, setHistoryError] = useState<string | null>(null);
    const [refreshingId, setRefreshingId] = useState<number | null>(null);

    const badge = consent_badge(consent);
    const isConsented = consent?.status === "consented";
    const candidatePhoneE164 = candidatePhone ? normalize_e164(candidatePhone) : null;
    const phoneInvalid = !!candidatePhone && !candidatePhoneE164;
    const consentPhoneMismatch =
        isConsented && !!consent?.phoneE164 && !!candidatePhoneE164 && consent.phoneE164 !== candidatePhoneE164;
    const canSend = pluginEnabled && isConsented && canEdit && canContact && !phoneInvalid && !consentPhoneMismatch && !!candidatePhoneE164;

    const loadHistory = async () => {
        try {
            setHistory(await get_sms_history_action(applicationId));
            setHistoryError(null);
        } catch (err) {
            setHistoryError(err instanceof Error ? err.message : "Couldn't load SMS history.");
        }
    };

    useEffect(() => {
        if (pluginEnabled) void loadHistory();
        // loadHistory is stable per applicationId; re-running on plugin
        // toggle covers the connect-then-send flow.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [applicationId, pluginEnabled]);

    const handleRefreshStatus = async (smsMessageId: number) => {
        setRefreshingId(smsMessageId);
        try {
            const result = await refresh_sms_status_action(applicationId, smsMessageId);
            if (result.success && result.sms) {
                const updated = result.sms;
                setHistory((prev) => prev.map((item) => (item.id === smsMessageId ? updated : item)));
            } else {
                setMessage({ kind: "error", text: result.message ?? "Could not refresh SMS status." });
            }
        } catch (err) {
            setMessage({
                kind: "error",
                text: err instanceof Error ? err.message : "Could not refresh SMS status.",
            });
        } finally {
            setRefreshingId(null);
        }
    };

    const refreshState = async () => {
        try {
            const state = await get_twilio_sms_state_action(applicationId);
            setConsent(state.consent);
        } catch {
            // Keep the locally known state on a refresh failure.
        }
    };

    const handleRecordConsent = async () => {
        setBusy(true);
        setMessage(null);
        try {
            const result = await record_twilio_sms_consent_action(applicationId, {
                status: "consented",
                note: consentNote.trim() || undefined,
            });
            if (result.success && result.consent) {
                setConsent(result.consent);
                setConsentConfirmed(false);
                setConsentNote("");
                setMessage({ kind: "ok", text: result.message });
            } else {
                setMessage({ kind: "error", text: result.message });
            }
        } catch (err) {
            setMessage({
                kind: "error",
                text: err instanceof Error ? err.message : "Failed to record consent.",
            });
        } finally {
            setBusy(false);
        }
    };

    const handleOptOut = async () => {
        setBusy(true);
        setMessage(null);
        try {
            const result = await record_twilio_sms_consent_action(applicationId, {
                status: "opted_out",
                note: consentNote.trim() || undefined,
            });
            if (result.success && result.consent) {
                setConsent(result.consent);
                setConsentNote("");
                setMessage({ kind: "ok", text: result.message });
            } else {
                setMessage({ kind: "error", text: result.message });
            }
        } catch (err) {
            setMessage({
                kind: "error",
                text: err instanceof Error ? err.message : "Failed to record the opt-out.",
            });
        } finally {
            setBusy(false);
        }
    };

    const handleSend = async () => {
        setBusy(true);
        setMessage(null);
        try {
            const result = await send_twilio_sms_action(applicationId, {
                message: messageText,
            });
            if (result.success) {
                setMessageText("");
                setMessage({
                    kind: "ok",
                    text: result.status === "queued"
                        ? "SMS queued — Twilio accepted the message; delivery is pending."
                        : result.message,
                });
                await refreshState();
                await loadHistory();
            } else {
                setMessage({ kind: "error", text: result.message });
            }
        } catch (err) {
            setMessage({
                kind: "error",
                text: err instanceof Error ? err.message : "Failed to send SMS.",
            });
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="bg-card rounded-2xl border border-border shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
                <h3 className="font-bold text-foreground flex items-center gap-2">
                    <MessageSquareText className="w-4 h-4 text-muted-foreground" />
                    Twilio SMS
                </h3>
                <span
                    className={`px-2 py-0.5 text-[10px] font-bold rounded-full border uppercase tracking-wider ${badge.className}`}
                >
                    {badge.label}
                </span>
            </div>

            {!pluginEnabled && (
                <div className="text-center py-6 bg-muted rounded-xl border border-dashed border-border">
                    <p className="text-xs text-muted-foreground mb-3">
                        Twilio isn&apos;t connected for this organization yet.
                    </p>
                    <Link
                        href="/settings/twilio"
                        className="px-4 py-2 bg-card border border-border rounded-lg text-xs font-bold text-accent hover:bg-muted transition-all shadow-sm"
                    >
                        Connect Twilio
                    </Link>
                </div>
            )}

            {pluginEnabled && (
                <div className="space-y-4">
                    <p className="text-xs text-muted-foreground">
                        Text {candidateName} at{" "}
                        <span className="font-mono">{candidatePhone || "no phone on file"}</span>
                        {fromNumber ? (
                            <> from <span className="font-mono">{fromNumber}</span></>
                        ) : (
                            <> — no sender number configured in Settings → Twilio</>
                        )}
                        . {jobTitle ? <>Job: {jobTitle}. </> : null}
                        Sends are logged to the activity feed.
                    </p>

                    {!canContact && (
                        <p className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
                            Do not contact is set for this application — SMS sending is disabled.
                        </p>
                    )}
                    {phoneInvalid && (
                        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                            <span className="font-mono">{candidatePhone}</span> is not a valid
                            E.164 number — fix it on the candidate record before sending.
                        </p>
                    )}
                    {consentPhoneMismatch && (
                        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                            Consent on file covers <span className="font-mono">{consent?.phoneE164}</span>,
                            but the candidate&apos;s current number is <span className="font-mono">{candidatePhoneE164}</span>.
                            Record consent again for the current number before sending.
                        </p>
                    )}

                    {/* Consent state + recording */}
                    {consent ? (
                        <div className="text-xs text-muted-foreground bg-muted rounded-xl border border-border px-3 py-2 space-y-1">
                            <p>
                                {consent.status === "consented" ? "Consent recorded " : "Opt-out recorded "}
                                {format_date_time(consent.recordedAt)}
                                {consent.recordedByName ? ` by ${consent.recordedByName}` : ""}
                                {` (source: ${consent.source})`}
                            </p>
                            {consent.phoneE164 && (
                                <p>Consent covers <span className="font-mono">{consent.phoneE164}</span></p>
                            )}
                            {consent.note && <p>Note: {consent.note}</p>}
                        </div>
                    ) : (
                        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                            No SMS consent is on file for {candidateName} — no text can be
                            sent until consent is recorded below. Email opt-ins do not count.
                        </p>
                    )}

                    {!isConsented && (
                        <div className="space-y-3">
                            <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={consentConfirmed}
                                    onChange={(e) => setConsentConfirmed(e.target.checked)}
                                    disabled={!canEdit}
                                    className="mt-0.5"
                                />
                                <span>
                                    I confirm {candidateName} agreed to receive text messages
                                    about their application, and I am recording that agreement
                                    (not an email opt-in).
                                </span>
                            </label>
                            <div className="space-y-1.5">
                                <Label htmlFor="twilio-consent-note">Note (optional)</Label>
                                <input
                                    id="twilio-consent-note"
                                    value={consentNote}
                                    onChange={(e) => setConsentNote(e.target.value)}
                                    disabled={!canEdit}
                                    placeholder="e.g. Agreed by phone, 28 Nov 2026"
                                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                />
                            </div>
                            <Button
                                onClick={handleRecordConsent}
                                disabled={!canEdit || !consentConfirmed || busy}
                            >
                                {busy ? "Recording…" : "Record consent"}
                            </Button>
                        </div>
                    )}

                    {isConsented && (
                        <div className="space-y-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="twilio-message">Message</Label>
                                <textarea
                                    id="twilio-message"
                                    value={messageText}
                                    onChange={(e) => setMessageText(e.target.value)}
                                    disabled={!canSend}
                                    placeholder={`Hi {{candidate.name}}, …`}
                                    rows={3}
                                    maxLength={TWILIO_SMS_MAX_LENGTH}
                                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                                />
                                <p className="text-xs text-muted-foreground">
                                    Supports {"{{candidate.name}}"} and {"{{job.title}}"} ·{" "}
                                    {messageText.length}/{TWILIO_SMS_MAX_LENGTH} characters
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                <Button
                                    onClick={handleSend}
                                    disabled={!canSend || !messageText.trim() || busy}
                                >
                                    {busy ? "Sending…" : "Send SMS"}
                                </Button>
                                <Button
                                    variant="outline"
                                    onClick={handleOptOut}
                                    disabled={!canEdit || busy}
                                >
                                    Record opt-out
                                </Button>
                            </div>
                        </div>
                    )}

                    {message && (
                        <p
                            className={`text-xs rounded-xl px-3 py-2 border ${
                                message.kind === "ok"
                                    ? "text-emerald-700 bg-emerald-50 border-emerald-100"
                                    : "text-red-700 bg-red-50 border-red-100"
                            }`}
                        >
                            {message.text}
                        </p>
                    )}

                    {/* SMS history (ledger) */}
                    {historyError ? (
                        <p className="text-xs text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
                            {historyError}
                        </p>
                    ) : history.length > 0 ? (
                        <div className="space-y-3 pt-2">
                            <h4 className="text-sm font-semibold">Sent messages</h4>
                            {history.map((item) => {
                                const statusBadge = sms_status_badge(item.status);
                                const isTerminal = !!item.status && TERMINAL_SMS_STATUSES.has(item.status);
                                return (
                                    <div key={item.id} className="rounded-xl border border-border p-3 space-y-1">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className={`text-xs rounded-full border px-2 py-0.5 ${statusBadge.className}`}>
                                                {statusBadge.label}
                                            </span>
                                            <span className="text-xs text-muted-foreground">
                                                {format_date_time(item.createdAt ? new Date(item.createdAt).toISOString() : null)}
                                            </span>
                                        </div>
                                        <p className="text-sm text-foreground whitespace-pre-wrap break-words">{item.body}</p>
                                        <p className="text-xs text-muted-foreground">
                                            To <span className="font-mono">{item.toPhone}</span>
                                            {item.fromPhone ? <> · From <span className="font-mono">{item.fromPhone}</span></> : null}
                                            {" · "}{item.sentByName ?? "Automation"}
                                            {item.twilioSid ? <> · Twilio <span className="font-mono">{item.twilioSid}</span></> : " · never accepted by Twilio"}
                                        </p>
                                        {item.errorMessage && (
                                            <p role="alert" className="text-xs text-red-600">{item.errorMessage}</p>
                                        )}
                                        {item.twilioSid && !isTerminal && (
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => void handleRefreshStatus(item.id)}
                                                disabled={!canEdit || refreshingId === item.id}
                                            >
                                                {refreshingId === item.id ? "Refreshing…" : "Refresh status"}
                                            </Button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    ) : null}
                </div>
            )}
        </div>
    );
};

export default TwilioSmsCard;
