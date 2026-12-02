"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import { Check, ChevronsUpDown, Loader2, Send, X } from "lucide-react";
import { applyPlaceholders } from "@/lib/utils";
import { sendManualEmailAction } from "@/server/actions/communication-actions";
import type { CommunicationCandidateDTO } from "@/server/actions/communication-actions";
import { EmailTemplateDTO, ThreadItem } from "@/types";

type Props = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    templates: EmailTemplateDTO[];
    systemTemplates: Array<{
        templateId: string;
        name: string;
        subject: string;
        body: string;
    }>;
    onSent?: (thread: ThreadItem | undefined) => void;
    candidates: CommunicationCandidateDTO[];
    companyName: string | null;
    preselectCandidateId: number | null;
};

const ComposeEmailDialog = ({
    open,
    onOpenChange,
    templates,
    systemTemplates,
    onSent,
    candidates,
    companyName,
    preselectCandidateId,
}: Props) => {
    const [selectedCandidate, setSelectedCandidate] = useState<CommunicationCandidateDTO | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    // Raw (unsubstituted) subject/body plus the template they came
    // from; the rendered fields substitute variables for the
    // currently selected candidate, so switching candidates
    // re-renders the template text.
    const [templateKey, setTemplateKey] = useState<string>("none");
    const [rawSubject, setRawSubject] = useState("");
    const [rawBody, setRawBody] = useState("");
    // Once the user edits a field, stop re-rendering it from the template.
    const [subjectEdited, setSubjectEdited] = useState(false);
    const [bodyEdited, setBodyEdited] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();

    const allTemplates = useMemo(() => {
        const dbSystemIds = new Set(
            templates.filter((t) => t.isSystem).map((t) => t.templateId),
        );
        const fromDb = templates.map((t) => ({
            key: `db:${t._id}`,
            label: t.isSystem ? `${t.name} (system)` : t.name,
            subject: t.subject,
            body: t.body,
            templateId: t.templateId,
        }));
        const fromConstants = systemTemplates
            .filter((t) => !dbSystemIds.has(t.templateId))
            .map((t) => ({
                key: `system:${t.templateId}`,
                label: `${t.name} (system)`,
                subject: t.subject,
                body: t.body,
                templateId: t.templateId,
            }));
        return [...fromDb, ...fromConstants];
    }, [templates, systemTemplates]);

    const activeTemplate = allTemplates.find((t) => t.key === templateKey) ?? null;

    const substitutionVars = useMemo(
        () => ({
            candidateName: selectedCandidate?.name,
            jobTitle: undefined,
            companyName: companyName ?? undefined,
        }),
        [selectedCandidate, companyName],
    );

    const subject = subjectEdited || !activeTemplate
        ? rawSubject
        : applyPlaceholders(activeTemplate.subject, substitutionVars);
    const body = bodyEdited || !activeTemplate
        ? rawBody
        : applyPlaceholders(activeTemplate.body, substitutionVars);

    const reset = () => {
        setSelectedCandidate(null);
        setPickerOpen(false);
        setTemplateKey("none");
        setRawSubject("");
        setRawBody("");
        setSubjectEdited(false);
        setBodyEdited(false);
        setError(null);
    };

    // Deep-link preselect: open with the requested candidate selected.
    useEffect(() => {
        if (open && preselectCandidateId != null) {
            const match = candidates.find((c) => c.id === preselectCandidateId);
            if (match) setSelectedCandidate(match);
        }
    }, [open, preselectCandidateId, candidates]);

    const applyTemplate = (key: string) => {
        setTemplateKey(key);
        setSubjectEdited(false);
        setBodyEdited(false);
        if (key === "none") {
            setRawSubject("");
            setRawBody("");
        }
    };

    const isValid = selectedCandidate != null && subject.trim().length > 0 && body.trim().length > 0;

    const handleSend = () => {
        if (!isValid || !selectedCandidate) return;
        setError(null);
        startTransition(async () => {
            try {
                const result = await sendManualEmailAction({
                    body: body.trim(),
                    subject: subject.trim(),
                    candidateId: selectedCandidate.id,
                    templateId: activeTemplate?.templateId,
                });
                reset();
                onOpenChange(false);
                onSent?.(result.thread);
            } catch (e) {
                setError(e instanceof Error ? e.message : "Failed to send");
            }
        });
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(v) => {
                if (!v) reset();
                onOpenChange(v);
            }}
        >
            <DialogContent className="sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle className="text-xl">Compose email</DialogTitle>
                    <DialogDescription>
                        Send a one-off message to a candidate. Start from a template or write
                        from scratch. Variables like {"{{candidateName}}"} are filled in when sent.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <div className="space-y-2">
                        <Label htmlFor="compose-candidate">Candidate</Label>
                        {selectedCandidate ? (
                            <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/50 px-3 py-2">
                                <span className="flex-1 min-w-0">
                                    <span className="block text-sm font-medium truncate">{selectedCandidate.name}</span>
                                    <span className="block text-xs text-muted-foreground truncate">{selectedCandidate.email}</span>
                                </span>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 shrink-0"
                                    aria-label="Clear selected candidate"
                                    onClick={() => setSelectedCandidate(null)}
                                >
                                    <X size={14} />
                                </Button>
                            </div>
                        ) : (
                            <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                                <PopoverTrigger asChild>
                                    <Button
                                        id="compose-candidate"
                                        type="button"
                                        variant="outline"
                                        role="combobox"
                                        aria-expanded={pickerOpen}
                                        className="w-full justify-between font-normal"
                                    >
                                        Search by name or email…
                                        <ChevronsUpDown size={16} className="opacity-50" />
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                                    <Command
                                        filter={(value, search) => {
                                            const candidate = candidates.find((c) => String(c.id) === value);
                                            if (!candidate) return 0;
                                            const haystack = `${candidate.name} ${candidate.email}`.toLowerCase();
                                            return haystack.includes(search.toLowerCase()) ? 1 : 0;
                                        }}
                                    >
                                        <CommandInput placeholder="Search by name or email…" />
                                        <CommandList>
                                            <CommandEmpty>No candidates match.</CommandEmpty>
                                            <CommandGroup>
                                                {candidates.map((candidate) => (
                                                    <CommandItem
                                                        key={candidate.id}
                                                        value={String(candidate.id)}
                                                        onSelect={() => {
                                                            setSelectedCandidate(candidate);
                                                            setPickerOpen(false);
                                                        }}
                                                    >
                                                        <Check
                                                            size={14}
                                                            className="mr-2 opacity-0"
                                                        />
                                                        <span className="min-w-0">
                                                            <span className="block truncate">{candidate.name}</span>
                                                            <span className="block truncate text-xs text-muted-foreground">{candidate.email}</span>
                                                        </span>
                                                    </CommandItem>
                                                ))}
                                            </CommandGroup>
                                        </CommandList>
                                    </Command>
                                </PopoverContent>
                            </Popover>
                        )}
                        {!selectedCandidate && (
                            <p className="text-xs text-muted-foreground">
                                The email goes to the candidate&apos;s address on file.
                            </p>
                        )}
                    </div>

                    <div className="space-y-2">
                        <Label>Start from template</Label>
                        <Select value={templateKey} onValueChange={applyTemplate}>
                            <SelectTrigger>
                                <SelectValue placeholder="None" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="none">Blank email</SelectItem>
                                {allTemplates.map((t) => (
                                    <SelectItem key={t.key} value={t.key}>
                                        {t.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="subject">Subject</Label>
                        <Input
                            id="subject"
                            placeholder="Subject line"
                            value={subject}
                            onChange={(e) => {
                                setRawSubject(e.target.value);
                                setSubjectEdited(true);
                            }}
                        />
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="body">Body</Label>
                        <Textarea
                            id="body"
                            rows={10}
                            placeholder="Write your message…"
                            value={body}
                            onChange={(e) => {
                                setRawBody(e.target.value);
                                setBodyEdited(true);
                            }}
                            className="resize-y min-h-[180px]"
                        />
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
                    <Button onClick={handleSend} disabled={pending || !isValid}>
                        {pending ? (
                            <Loader2 size={16} className="mr-2 animate-spin" />
                        ) : (
                            <Send size={16} className="mr-2" />
                        )}
                        Send
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

export default ComposeEmailDialog;
