"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { set_can_contact_action } from "@/server/actions/application_actions";
import { useHasPermission } from "@/lib/use-permission";
import { cn } from "@/lib/utils";

type Props = {
    applicationId: number;
    initialCanContact: boolean;
    candidateName?: string;
    /** Notified after a successful change (e.g. preview local state). */
    onChange?: (canContact: boolean) => void;
};

/**
 * Real can_contact state with a working toggle (application:edit).
 * Setting do-not-contact asks for confirmation first — it blocks
 * outreach email, SMS, and WhatsApp server-side. Without the edit
 * permission the state is shown read-only.
 */
export default function CanContactToggle({
    applicationId,
    initialCanContact,
    candidateName,
    onChange,
}: Props) {
    const router = useRouter();
    const hasPermission = useHasPermission();
    const canEdit = hasPermission("application:edit");
    const [canContact, setCanContact] = useState(initialCanContact);
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const applyChange = async (next: boolean) => {
        setBusy(true);
        setError(null);
        try {
            const result = await set_can_contact_action(applicationId, next);
            if (result && typeof result === "object" && "error" in result && result.error) {
                setError(
                    (result as { message?: string }).message ??
                        "Failed to update contact preferences",
                );
                return;
            }
            setCanContact(next);
            setConfirming(false);
            onChange?.(next);
            router.refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to update contact preferences");
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="space-y-2">
            <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
                    {canContact ? (
                        <CheckCircle2 size={16} className="text-emerald-600" />
                    ) : (
                        <Ban size={16} className="text-red-600" />
                    )}
                </div>
                <div className="flex-1 min-w-0">
                    <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
                        Candidate contact
                    </p>
                    <p
                        className={cn(
                            "text-xs font-bold mt-0.5",
                            canContact ? "text-foreground" : "text-red-600",
                        )}
                    >
                        {canContact ? "Contact allowed" : "Do not contact"}
                    </p>
                </div>
                {canEdit && !confirming && (
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => (canContact ? setConfirming(true) : void applyChange(true))}
                    >
                        {canContact ? "Mark do not contact" : "Allow contact"}
                    </Button>
                )}
            </div>
            {!canContact && (
                <p className="text-xs text-muted-foreground">
                    Outreach email, SMS, and WhatsApp are blocked for this
                    application while do-not-contact is set.
                </p>
            )}
            {confirming && (
                <div className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 space-y-2">
                    <p className="text-xs text-red-700">
                        Stop contacting {candidateName ?? "this candidate"} about this
                        application? Outreach email, SMS, and WhatsApp will be blocked
                        until contact is allowed again.
                    </p>
                    <div className="flex gap-2">
                        <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => void applyChange(false)}
                        >
                            {busy ? "Saving…" : "Yes, do not contact"}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => setConfirming(false)}
                        >
                            Cancel
                        </Button>
                    </div>
                </div>
            )}
            {error && (
                <p role="alert" className="text-xs text-red-600">
                    {error}
                </p>
            )}
        </div>
    );
}
