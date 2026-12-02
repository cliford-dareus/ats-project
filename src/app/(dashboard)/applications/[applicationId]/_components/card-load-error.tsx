import React from "react";
import { AlertTriangle } from "lucide-react";

type Props = {
    /** Section name shown to the user, e.g. "Twilio SMS". */
    title: string;
};

/**
 * Visible stand-in for a plugin card whose state failed to load.
 * The section is named so the failure is honest and diagnosable
 * instead of the card silently disappearing from the page.
 */
export default function CardLoadError({ title }: Props) {
    return (
        <div className="bg-card rounded-2xl border border-amber-200 shadow-sm p-6 space-y-2">
            <h3 className="font-bold text-foreground flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                {title}
            </h3>
            <p className="text-xs text-muted-foreground">
                This section couldn&apos;t be loaded. Refresh the page to try
                again; if it keeps failing, the {title} integration may need
                attention in Settings.
            </p>
        </div>
    );
}
