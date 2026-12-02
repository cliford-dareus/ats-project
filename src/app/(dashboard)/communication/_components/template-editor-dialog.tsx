"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Save } from "lucide-react";
import {
    upsertEmailTemplateAction,
} from "@/server/actions/communication-actions";
import type { EmailTemplateDTO } from "@/types";

type Props = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    template?: EmailTemplateDTO | null;
    onSaved?: () => void;
};

// Variables filled in for every send (manual + automated).
const BASE_VARS = [
    { name: "candidateName", hint: "Candidate's name" },
    { name: "jobTitle", hint: "Job title" },
    { name: "companyName", hint: "Your organization name" },
] as const;

// Variables only specific automated flows fill in. Shown for system
// templates so authors know what must stay (the server rejects saves
// that drop a required one).
const SYSTEM_FLOW_VARS: Record<string, { name: string; hint: string }[]> = {
    interview_hold: [{ name: "confirmUrl", hint: "Required — link to confirm the interview time" }],
    application_submitted: [{ name: "portalUrl", hint: "Required — candidate portal link" }],
    portal_link: [{ name: "portalUrl", hint: "Candidate portal link" }],
    interview_invite: [{ name: "meetingLink", hint: "Meeting join link, when set" }],
    interview_confirmed: [{ name: "meetingLink", hint: "Meeting join link, when set" }],
    interview_rescheduled: [{ name: "meetingLink", hint: "Meeting join link, when set" }],
};

const TemplateEditorDialog = ({
    open,
    onOpenChange,
    template,
    onSaved,
}: Props) => {
    const [name, setName] = useState("");
    const [subject, setSubject] = useState("");
    const [body, setBody] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const bodyRef = useRef<HTMLTextAreaElement>(null);

    // A template with an empty _id is a copy being created, not an edit.
    const isExisting = Boolean(template?._id);

    useEffect(() => {
        if (open) {
            setName(template?.name ?? "");
            setSubject(template?.subject ?? "");
            setBody(template?.body ?? "");
            setError(null);
        }
    }, [open, template]);

    const flowVars = template?.templateId ? SYSTEM_FLOW_VARS[template.templateId] ?? [] : [];
    const insertableVars = [...BASE_VARS, ...flowVars];
    const isValid = name.trim().length > 0 && subject.trim().length > 0 && body.trim().length > 0;

    const insertVariable = (varName: string) => {
        const token = `{{${varName}}}`;
        const textarea = bodyRef.current;
        if (!textarea) {
            setBody((prev) => prev + token);
            return;
        }
        const start = textarea.selectionStart ?? body.length;
        const end = textarea.selectionEnd ?? body.length;
        const next = body.slice(0, start) + token + body.slice(end);
        setBody(next);
        requestAnimationFrame(() => {
            textarea.focus();
            textarea.setSelectionRange(start + token.length, start + token.length);
        });
    };

    const handleSave = () => {
        if (!isValid) return;
        setError(null);
        startTransition(async () => {
            try {
                await upsertEmailTemplateAction({
                    id: isExisting ? template?._id : undefined,
                    name: name.trim(),
                    subject: subject.trim(),
                    body: body.trim(),
                    templateId: template?.templateId,
                });
                onOpenChange(false);
                onSaved?.();
            } catch (e) {
                setError(e instanceof Error ? e.message : "Failed to save template");
            }
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>
                        {isExisting ? "Edit template" : "New template"}
                    </DialogTitle>
                    <DialogDescription>
                        Variables are filled in when the email is sent. Click one to insert it into the body.
                        {template?.isSystem && " Saving a system template turns it into your own copy."}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <div className="space-y-2">
                        <Label htmlFor="tpl-name">Name</Label>
                        <Input
                            id="tpl-name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="e.g. Phone screen invite"
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="tpl-subject">Subject</Label>
                        <Input
                            id="tpl-subject"
                            value={subject}
                            onChange={(e) => setSubject(e.target.value)}
                            placeholder="Subject line"
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="tpl-body">Body</Label>
                        <Textarea
                            id="tpl-body"
                            ref={bodyRef}
                            rows={12}
                            value={body}
                            onChange={(e) => setBody(e.target.value)}
                            className="resize-y min-h-[220px] font-mono text-sm"
                            placeholder="Hi {{candidateName}},…"
                        />
                        <div className="flex flex-wrap gap-1.5">
                            {insertableVars.map((v) => (
                                <button
                                    key={v.name}
                                    type="button"
                                    title={v.hint}
                                    onClick={() => insertVariable(v.name)}
                                    className="px-2 py-1 rounded-lg border border-border bg-muted text-[11px] font-mono font-medium hover:bg-muted/70 transition-colors"
                                >
                                    {`{{${v.name}}}`}
                                </button>
                            ))}
                        </div>
                        {flowVars.length > 0 && (
                            <p className="text-xs text-muted-foreground">
                                {flowVars.map((v) => `{{${v.name}}} — ${v.hint}`).join(" · ")}
                            </p>
                        )}
                    </div>
                    {error && (
                        <p className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2" role="alert">
                            {error}
                        </p>
                    )}
                </div>

                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => onOpenChange(false)}
                        disabled={pending}
                    >
                        Cancel
                    </Button>
                    <Button onClick={handleSave} disabled={pending || !isValid}>
                        {pending ? (
                            <Loader2 size={16} className="mr-2 animate-spin" />
                        ) : (
                            <Save size={16} className="mr-2" />
                        )}
                        Save template
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

export default TemplateEditorDialog;
