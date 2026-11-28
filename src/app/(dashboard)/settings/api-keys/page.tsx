// ─────────────────────────────────────────────────────────────────────────────
// Inbound org API keys — Settings page (feat/inbound-api-keys).
//
// Own Settings surface, NOT a [pluginId] config page: API keys are org
// infrastructure, not a third-party provider. plugin:manage-gated, like
// the webhooks page next to it (only org:admin holds it today).
// ─────────────────────────────────────────────────────────────────────────────
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { hasPermission } from "@/server/permissions";
import {
    list_org_api_keys_action,
    type ApiKeyView,
} from "@/server/actions/api-key-actions";
import ApiKeysClient from "./_components/api-keys-client";

// Server→client props must be plain JSON: normalize Dates to ISO strings
// here so the client never has to guess what a Date became in flight.
const toClientProps = (keys: ApiKeyView[]) => ({
    keys: keys.map((k) => ({
        ...k,
        created_at: k.created_at.toISOString(),
        updated_at: k.updated_at.toISOString(),
        last_used_at: k.last_used_at?.toISOString() ?? null,
        expires_at: k.expires_at?.toISOString() ?? null,
        revoked_at: k.revoked_at?.toISOString() ?? null,
    })),
});

const ApiKeysPage = async () => {
    const { userId, orgId } = await auth();
    if (!userId) redirect("/sign-in");
    if (!orgId) redirect("/onboarding");

    if (!(await hasPermission("plugin:manage"))) {
        return (
            <div className="p-6 space-y-2">
                <h1 className="text-xl font-semibold">API Keys</h1>
                <p className="text-muted-foreground text-sm">
                    You don&apos;t have permission to manage API keys. Ask an
                    organization admin.
                </p>
            </div>
        );
    }

    const result = await list_org_api_keys_action();
    if (!result.ok) {
        return (
            <div className="p-6 space-y-2">
                <h1 className="text-xl font-semibold">API Keys</h1>
                <p className="text-destructive text-sm">{result.error}</p>
            </div>
        );
    }

    const props = toClientProps(result.data.keys);

    return (
        <div className="p-6 space-y-6">
            <ApiKeysClient initialKeys={props.keys} />
        </div>
    );
};

export default ApiKeysPage;
