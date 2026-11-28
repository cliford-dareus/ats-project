// ─────────────────────────────────────────────────────────────────────────────
// Inbound org API keys — management UI (feat/inbound-api-keys).
//
// Keys: name + scopes + optional expiry. Create returns the full key
// ONCE — it is shown in a highlighted box with a copy button and a
// warning, and never sent to the browser again afterwards (the list
// only ever carries the display form, apk_live_…last4).
//
// Revoke is two-click (Revoke → Confirm revoke) and takes effect on the
// next request; the row stays visible for audit.
//
// The "Using your API key" card is the in-app integrator docs: real
// endpoints only, base URL taken from the page's own origin so it is
// correct on every deploy.
// ─────────────────────────────────────────────────────────────────────────────
"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    create_org_api_key_action,
    list_org_api_keys_action,
    revoke_org_api_key_action,
    type ApiKeyView,
} from "@/server/actions/api-key-actions";
import {
    API_KEY_SCOPES,
    API_KEY_SCOPE_META,
    type ApiKeyScope,
} from "@/lib/api-keys/scopes";

type KeyView = Omit<
    ApiKeyView,
    "created_at" | "updated_at" | "last_used_at" | "expires_at" | "revoked_at"
> & {
    created_at: string;
    updated_at: string;
    last_used_at: string | null;
    expires_at: string | null;
    revoked_at: string | null;
};

const formatTime = (iso: string | null) => {
    if (!iso) return "—";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
};

type ExpiryOption = "never" | "30" | "90" | "365";

const EXPIRY_LABELS: Record<ExpiryOption, string> = {
    never: "Never expires",
    "30": "Expires in 30 days",
    "90": "Expires in 90 days",
    "365": "Expires in 1 year",
};

/** The v1 endpoints a key can call — kept in one place so the docs card
 *  and the scope list can never drift apart from the routes. */
const V1_ENDPOINTS: {
    method: "GET";
    path: string;
    scope: ApiKeyScope;
    description: string;
}[] = [
    {
        method: "GET",
        path: "/api/v1/jobs",
        scope: "jobs:read",
        description: "List jobs (limit, offset, status filter)",
    },
    {
        method: "GET",
        path: "/api/v1/jobs/{id}",
        scope: "jobs:read",
        description: "Get one job",
    },
    {
        method: "GET",
        path: "/api/v1/candidates",
        scope: "candidates:read",
        description: "List candidates (limit, offset, status filter)",
    },
    {
        method: "GET",
        path: "/api/v1/candidates/{id}",
        scope: "candidates:read",
        description: "Get one candidate",
    },
    {
        method: "GET",
        path: "/api/v1/applications",
        scope: "applications:read",
        description: "List applications (limit, offset, job_id filter)",
    },
    {
        method: "GET",
        path: "/api/v1/applications/{id}",
        scope: "applications:read",
        description: "Get one application",
    },
];

const statusBadge = (key: KeyView) => {
    if (key.revoked_at) {
        return <Badge variant="destructive">Revoked</Badge>;
    }
    if (key.is_expired) {
        return <Badge variant="secondary">Expired</Badge>;
    }
    return <Badge className="bg-emerald-600 hover:bg-emerald-600">Active</Badge>;
};

const ApiKeysClient = ({ initialKeys }: { initialKeys: KeyView[] }) => {
    const [keys, setKeys] = useState(initialKeys);
    const [name, setName] = useState("");
    const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>([
        "jobs:read",
        "candidates:read",
        "applications:read",
    ]);
    const [expiry, setExpiry] = useState<ExpiryOption>("never");
    const [creating, setCreating] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);
    // The one-time key: set only by the create response, cleared by the
    // user dismissing it. It is never fetched again afterwards.
    const [oneTimeKey, setOneTimeKey] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [revokingId, setRevokingId] = useState<number | null>(null);
    const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);
    const [refreshing, setRefreshing] = useState(false);

    const baseUrl =
        typeof window !== "undefined" ? window.location.origin : "";

    const refresh = async () => {
        setRefreshing(true);
        const result = await list_org_api_keys_action();
        setRefreshing(false);
        if (result.ok) {
            setKeys(
                result.data.keys.map((k) => ({
                    ...k,
                    created_at: k.created_at.toISOString(),
                    updated_at: k.updated_at.toISOString(),
                    last_used_at: k.last_used_at?.toISOString() ?? null,
                    expires_at: k.expires_at?.toISOString() ?? null,
                    revoked_at: k.revoked_at?.toISOString() ?? null,
                })),
            );
        }
    };

    const toggleScope = (scope: ApiKeyScope, checked: boolean) => {
        setSelectedScopes((prev) =>
            checked ? [...prev, scope] : prev.filter((s) => s !== scope),
        );
    };

    const handleCreate = async () => {
        setFormError(null);
        setOneTimeKey(null);
        setCopied(false);
        if (!name.trim()) {
            setFormError("Enter a name for the key.");
            return;
        }
        if (selectedScopes.length === 0) {
            setFormError("Select at least one scope.");
            return;
        }
        setCreating(true);
        const result = await create_org_api_key_action({
            name: name.trim(),
            scopes: selectedScopes,
            expiresInDays: expiry === "never" ? null : Number(expiry),
        });
        setCreating(false);
        if (!result.ok) {
            setFormError(result.error);
            return;
        }
        setOneTimeKey(result.data.api_key);
        setName("");
        await refresh();
    };

    const handleRevoke = async (keyId: number) => {
        setRevokingId(keyId);
        const result = await revoke_org_api_key_action(keyId);
        setRevokingId(null);
        setConfirmRevokeId(null);
        if (!result.ok) {
            setFormError(result.error);
            return;
        }
        await refresh();
    };

    const copyKey = async () => {
        if (!oneTimeKey) return;
        try {
            await navigator.clipboard.writeText(oneTimeKey);
            setCopied(true);
        } catch {
            setCopied(false);
        }
    };

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-xl font-semibold">API Keys</h1>
                <p className="text-muted-foreground text-sm mt-1">
                    Let an external system (Zapier, Make, or your own server)
                    read your jobs, candidates, and applications over the API.
                    A key can only ever act as this organization, and only
                    with the scopes you grant it.
                </p>
            </div>

            {oneTimeKey && (
                <Card className="border-amber-500">
                    <CardHeader>
                        <CardTitle>Copy your API key now</CardTitle>
                        <CardDescription>
                            This key is shown exactly once. It will never be
                            displayed again — store it where your integration
                            can use it. If you lose it, revoke this key and
                            create a new one.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <code className="block break-all rounded-md bg-muted p-3 text-sm">
                            {oneTimeKey}
                        </code>
                        <div className="flex gap-2">
                            <Button variant="outline" size="sm" onClick={copyKey}>
                                {copied ? "Copied" : "Copy key"}
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setOneTimeKey(null)}
                            >
                                I&apos;ve saved it
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            )}

            <Card>
                <CardHeader>
                    <CardTitle>New API key</CardTitle>
                    <CardDescription>
                        Keys are shown once at creation. Revoking a key takes
                        effect immediately on the next request.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="api-key-name">Name</Label>
                        <Input
                            id="api-key-name"
                            placeholder="e.g. Zapier sync"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                        />
                    </div>
                    <div className="space-y-2">
                        <Label>Scopes</Label>
                        <div className="grid gap-2 sm:grid-cols-3">
                            {API_KEY_SCOPES.map((scope) => (
                                <label
                                    key={scope}
                                    className="flex items-start gap-2 rounded-md border p-3 text-sm cursor-pointer"
                                >
                                    <Checkbox
                                        checked={selectedScopes.includes(scope)}
                                        onCheckedChange={(checked) =>
                                            toggleScope(scope, checked === true)
                                        }
                                    />
                                    <span>
                                        <span className="block font-medium">
                                            {API_KEY_SCOPE_META[scope].label}
                                        </span>
                                        <span className="block text-xs text-muted-foreground">
                                            {API_KEY_SCOPE_META[scope].description}
                                        </span>
                                        <code className="text-xs text-muted-foreground">
                                            {scope}
                                        </code>
                                    </span>
                                </label>
                            ))}
                        </div>
                        <p className="text-xs text-muted-foreground">
                            A key can only call endpoints its scopes allow —
                            anything else is rejected with a 403.
                        </p>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="api-key-expiry">Expiry</Label>
                        <Select
                            value={expiry}
                            onValueChange={(value) =>
                                setExpiry(value as ExpiryOption)
                            }
                        >
                            <SelectTrigger id="api-key-expiry">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {(Object.keys(EXPIRY_LABELS) as ExpiryOption[]).map(
                                    (option) => (
                                        <SelectItem key={option} value={option}>
                                            {EXPIRY_LABELS[option]}
                                        </SelectItem>
                                    ),
                                )}
                            </SelectContent>
                        </Select>
                    </div>
                    {formError && (
                        <p className="text-destructive text-sm">{formError}</p>
                    )}
                    <Button onClick={handleCreate} disabled={creating}>
                        {creating ? "Creating…" : "Create API key"}
                    </Button>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Your keys</CardTitle>
                    <CardDescription>
                        Only the key prefix and last 4 characters are shown —
                        the full key is never stored or displayed again.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="flex justify-end">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={refresh}
                            disabled={refreshing}
                        >
                            {refreshing ? "Refreshing…" : "Refresh"}
                        </Button>
                    </div>
                    {keys.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                            No API keys yet. Create one above to let an
                            external system read your data.
                        </p>
                    ) : (
                        <div className="space-y-3">
                            {keys.map((key) => (
                                <div
                                    key={key.id}
                                    className="rounded-md border p-3 space-y-2"
                                >
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <span className="font-medium text-sm">
                                            {key.name}
                                        </span>
                                        {statusBadge(key)}
                                    </div>
                                    <code className="block text-sm text-muted-foreground">
                                        {key.key_display}
                                    </code>
                                    <div className="flex gap-1 flex-wrap">
                                        {(key.scopes as ApiKeyScope[]).map(
                                            (scope) => (
                                                <Badge
                                                    key={scope}
                                                    variant="secondary"
                                                >
                                                    {scope}
                                                </Badge>
                                            ),
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        Created {formatTime(key.created_at)}
                                        {" · "}Last used{" "}
                                        {formatTime(key.last_used_at)}
                                        {" · "}
                                        {key.expires_at
                                            ? `Expires ${formatTime(key.expires_at)}`
                                            : "Never expires"}
                                    </p>
                                    {!key.revoked_at && (
                                        <div>
                                            {confirmRevokeId === key.id ? (
                                                <div className="flex gap-2">
                                                    <Button
                                                        variant="destructive"
                                                        size="sm"
                                                        disabled={
                                                            revokingId === key.id
                                                        }
                                                        onClick={() =>
                                                            handleRevoke(key.id)
                                                        }
                                                    >
                                                        Confirm revoke
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() =>
                                                            setConfirmRevokeId(
                                                                null,
                                                            )
                                                        }
                                                    >
                                                        Cancel
                                                    </Button>
                                                </div>
                                            ) : (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() =>
                                                        setConfirmRevokeId(key.id)
                                                    }
                                                >
                                                    Revoke
                                                </Button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Using your API key</CardTitle>
                    <CardDescription>
                        Send the key as a Bearer token. Every request is
                        limited to 300 per minute per key.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="space-y-2">
                        <Label>Example</Label>
                        <code className="block break-all rounded-md bg-muted p-3 text-sm">
                            curl {baseUrl}/api/v1/jobs -H
                            &quot;Authorization: Bearer apk_live_…&quot;
                        </code>
                    </div>
                    <div className="space-y-2">
                        <Label>Endpoints</Label>
                        <div className="space-y-2">
                            {V1_ENDPOINTS.map((endpoint) => (
                                <div
                                    key={endpoint.path}
                                    className="rounded-md border p-3 text-sm space-y-1"
                                >
                                    <div className="flex gap-2 items-center flex-wrap">
                                        <Badge>{endpoint.method}</Badge>
                                        <code className="break-all">
                                            {endpoint.path}
                                        </code>
                                        <Badge variant="secondary">
                                            {endpoint.scope}
                                        </Badge>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {endpoint.description}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Keys are read-only and can only see this
                        organization&apos;s data — trashed jobs, candidates,
                        and applications are never returned. A key without the
                        required scope gets a 403; an unknown, revoked, or
                        expired key gets a 401. There is no write access yet:
                        keys cannot create or change anything.
                    </p>
                </CardContent>
            </Card>
        </div>
    );
};

export default ApiKeysClient;
