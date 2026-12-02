"use client";

import { useEffect, useMemo, useState } from "react";
import {
    FileText,
    Plus,
    Pencil,
    Trash2,
    Sparkles,
    Copy,
    Loader2,
    AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
    deleteEmailTemplateAction,
    seedSystemTemplatesAction,
} from "@/server/actions/communication-actions";
import type { EmailTemplateDTO } from "@/types";
import TemplateEditorDialog from "./template-editor-dialog";
import { useHasPermission } from "@/lib/use-permission";

type SystemTemplate = {
    templateId: string;
    name: string;
    subject: string;
    body: string;
    isSystem?: boolean;
};

type Props = {
    templates: EmailTemplateDTO[];
    systemTemplates: SystemTemplate[];
    onRefresh?: () => void;
};

type PreviewSelection =
    | { kind: "db"; id: string }
    | { kind: "constant"; templateId: string }
    | null;

const CommunicationTemplates = ({
    templates,
    systemTemplates,
    onRefresh,
}: Props) => {
    const hasPermission = useHasPermission();
    const canManage = hasPermission("communication:manage");
    const [editorOpen, setEditorOpen] = useState(false);
    const [editing, setEditing] = useState<EmailTemplateDTO | null>(null);
    const [selection, setSelection] = useState<PreviewSelection>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [seeding, setSeeding] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // DB rows are the source of truth: seeded system templates live
    // in `templates` with isSystem. The constants list only shows
    // before seeding has run.
    const systemRows = useMemo(() => templates.filter((t) => t.isSystem), [templates]);
    const customRows = useMemo(() => templates.filter((t) => !t.isSystem), [templates]);
    const showConstants = systemRows.length === 0;

    // Preview derives from the selected id, so a deleted template can
    // never linger as a stale preview.
    const preview = useMemo(() => {
        if (selection?.kind === "db") {
            return templates.find((t) => t._id === selection.id) ?? null;
        }
        if (selection?.kind === "constant") {
            return systemTemplates.find((t) => t.templateId === selection.templateId) ?? null;
        }
        return customRows[0] ?? systemRows[0] ?? (showConstants ? systemTemplates[0] ?? null : null);
    }, [selection, templates, systemTemplates, customRows, systemRows, showConstants]);

    // If the selected template disappears (deleted), move to the next.
    useEffect(() => {
        if (selection?.kind === "db" && !templates.some((t) => t._id === selection.id)) {
            const next = customRows[0] ?? systemRows[0];
            setSelection(next ? { kind: "db", id: next._id } : null);
        }
    }, [selection, templates, customRows, systemRows]);

    const openCreate = () => {
        setEditing(null);
        setEditorOpen(true);
    };

    const openEdit = (tpl: EmailTemplateDTO) => {
        setEditing(tpl);
        setEditorOpen(true);
    };

    const handleDelete = async (id: string) => {
        if (!confirm("Delete this template?")) return;
        setError(null);
        setDeletingId(id);
        try {
            await deleteEmailTemplateAction(id);
            onRefresh?.();
        } catch (e) {
            setError(e instanceof Error ? e.message : "Failed to delete template");
        } finally {
            setDeletingId(null);
        }
    };

    const handleSeed = async () => {
        setError(null);
        setSeeding(true);
        try {
            await seedSystemTemplatesAction();
            onRefresh?.();
        } catch (e) {
            setError(e instanceof Error ? e.message : "Failed to seed system templates");
        } finally {
            setSeeding(false);
        }
    };

    const copyAsCustom = (tpl: { templateId: string; name: string; subject: string; body: string }) => {
        // Unique templateId: suffix until unused among existing rows.
        const used = new Set(templates.map((t) => t.templateId));
        let candidateId = `${tpl.templateId}_custom`;
        let counter = 2;
        while (used.has(candidateId)) {
            candidateId = `${tpl.templateId}_custom_${counter}`;
            counter += 1;
        }
        setEditing({
            _id: "",
            organizationId: "",
            templateId: candidateId,
            name: `${tpl.name} (copy)`,
            subject: tpl.subject,
            body: tpl.body,
        });
        setEditorOpen(true);
    };

    const isSelectedDb = (id: string) =>
        selection?.kind === "db" ? selection.id === id : preview != null && "_id" in preview && preview._id === id;
    const isSelectedConstant = (templateId: string) =>
        selection?.kind === "constant"
            ? selection.templateId === templateId
            : preview != null && !("_id" in preview) && preview.templateId === templateId;

    const renderDbCard = (tpl: EmailTemplateDTO) => (
        <Card
            key={tpl._id}
            className={`cursor-pointer transition-colors ${isSelectedDb(tpl._id)
                ? "border-primary/40 bg-primary/5"
                : "hover:bg-muted/40"
                }`}
            onClick={() => setSelection({ kind: "db", id: tpl._id })}
        >
            <CardContent className="p-4">
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <FileText size={14} className="text-muted-foreground" />
                            <p className="font-medium text-sm truncate">{tpl.name}</p>
                            {tpl.isSystem && (
                                <Badge variant="secondary" className="text-[10px]">
                                    System
                                </Badge>
                            )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1 truncate">
                            {tpl.subject}
                        </p>
                    </div>
                    {canManage && (
                        <div className="flex gap-1 shrink-0">
                            <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                title={tpl.isSystem ? "Edit (saving turns this into your own copy)" : "Edit template"}
                                aria-label={`Edit ${tpl.name}`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    openEdit(tpl);
                                }}
                            >
                                <Pencil size={14} />
                            </Button>
                            <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                title="Copy as custom template"
                                aria-label={`Copy ${tpl.name} as custom template`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    copyAsCustom(tpl);
                                }}
                            >
                                <Copy size={14} />
                            </Button>
                            <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-destructive"
                                aria-label={`Delete ${tpl.name}`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDelete(tpl._id);
                                }}
                                disabled={deletingId === tpl._id}
                            >
                                {deletingId === tpl._id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                            </Button>
                        </div>
                    )}
                </div>
            </CardContent>
        </Card>
    );

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-lg font-semibold">Email templates</h2>
                    <p className="text-sm text-muted-foreground">
                        Manage reusable messages for invites, rejections, and follow-ups.
                    </p>
                </div>
                {canManage && (
                    <div className="flex gap-2">
                        {showConstants && (
                            <Button variant="outline" onClick={() => void handleSeed()} disabled={seeding}>
                                {seeding ? <Loader2 size={16} className="mr-2 animate-spin" /> : <Sparkles size={16} className="mr-2" />}
                                Seed system templates
                            </Button>
                        )}
                        <Button onClick={openCreate}>
                            <Plus size={16} className="mr-2" />
                            New template
                        </Button>
                    </div>
                )}
            </div>

            {error && (
                <p className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2 flex items-center gap-2" role="alert">
                    <AlertCircle size={16} />
                    {error}
                </p>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-4">
                <div className="space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
                        Your templates ({customRows.length})
                    </p>
                    {customRows.length === 0 && (
                        <Card className="border-dashed">
                            <CardContent className="py-8 text-center text-sm text-muted-foreground">
                                No custom templates yet. Create one or copy a system template.
                            </CardContent>
                        </Card>
                    )}
                    {customRows.map(renderDbCard)}

                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1 pt-2">
                        System templates
                    </p>
                    {showConstants ? (
                        <>
                            <p className="text-xs text-muted-foreground px-1">
                                Not seeded yet — these built-ins are read-only until seeded.
                                {canManage ? " Use “Seed system templates” to add editable copies." : ""}
                            </p>
                            {systemTemplates.map((tpl) => (
                                <Card
                                    key={tpl.templateId}
                                    className={`cursor-pointer transition-colors ${isSelectedConstant(tpl.templateId)
                                        ? "border-primary/40 bg-primary/5"
                                        : "hover:bg-muted/40"
                                        }`}
                                    onClick={() => setSelection({ kind: "constant", templateId: tpl.templateId })}
                                >
                                    <CardContent className="p-4">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <p className="font-medium text-sm truncate">{tpl.name}</p>
                                                    <Badge variant="secondary" className="text-[10px]">
                                                        System
                                                    </Badge>
                                                </div>
                                                <p className="text-xs text-muted-foreground mt-1 truncate">
                                                    {tpl.subject}
                                                </p>
                                            </div>
                                            {canManage && (
                                                <Button
                                                    size="icon"
                                                    variant="ghost"
                                                    className="h-8 w-8"
                                                    title="Copy as custom template"
                                                    aria-label={`Copy ${tpl.name} as custom template`}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        copyAsCustom(tpl);
                                                    }}
                                                >
                                                    <Copy size={14} />
                                                </Button>
                                            )}
                                        </div>
                                    </CardContent>
                                </Card>
                            ))}
                        </>
                    ) : (
                        systemRows.map(renderDbCard)
                    )}
                </div>

                <Card>
                    <CardHeader className="border-b">
                        <CardTitle className="text-base">
                            {preview?.name ?? "Preview"}
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="p-6 space-y-4">
                        {preview ? (
                            <>
                                <div>
                                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                                        Subject
                                    </p>
                                    <p className="text-sm font-medium">{preview.subject}</p>
                                </div>
                                <div>
                                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                                        Body
                                    </p>
                                    <div className="rounded-xl border bg-muted/30 p-4 whitespace-pre-wrap text-sm leading-relaxed">
                                        {preview.body}
                                    </div>
                                </div>
                                {"isSystem" in preview && preview.isSystem && (
                                    <p className="text-xs text-muted-foreground">
                                        System template — editing and saving turns it into your own copy, so future system updates won&apos;t overwrite your changes.
                                    </p>
                                )}
                            </>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                Select a template to preview.
                            </p>
                        )}
                    </CardContent>
                </Card>
            </div>

            <TemplateEditorDialog
                open={editorOpen}
                onOpenChange={setEditorOpen}
                template={editing}
                onSaved={onRefresh}
            />
        </div>
    );
};

export default CommunicationTemplates;
