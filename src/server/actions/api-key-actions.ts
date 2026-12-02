// ─────────────────────────────────────────────────────────────────────────────
// Inbound org API keys — server actions (feat/inbound-api-keys).
//
// Org-level infrastructure, NOT a plugin-manifest provider — like the
// outbound webhooks surface next to it. Every action:
//   • takes the org from the Clerk session (requirePermission returns it)
//     — a client-supplied orgId is never accepted;
//   • requires `plugin:manage` (only org:admin holds it today), so key
//     creation is admin-only, never a plain member;
//   • never returns a key hash or a full key except once, in the create
//     response. List responses carry `key_display` (apk_live_…last4).
// ─────────────────────────────────────────────────────────────────────────────
"use server";

import { z } from "zod";
import { requirePermission } from "@/server/permissions";
import { generate_api_key } from "@/lib/api-keys/keys";
import {
    are_valid_api_key_scopes,
    type ApiKeyScope,
} from "@/lib/api-keys/scopes";
import {
    db_count_active_api_keys,
    db_create_org_api_key,
    db_list_org_api_keys,
    db_revoke_org_api_key,
    type OrgApiKeyRow,
} from "@/server/queries/drizzle/api-key-queries";
import { get_org_entitlements } from "@/server/billing/entitlements";

const CreateApiKeySchema = z.object({
    name: z
        .string()
        .trim()
        .min(1, "A name is required")
        .max(100, "Name is too long"),
    scopes: z
        .array(z.string())
        .min(1, "Select at least one scope")
        .refine(
            (scopes): scopes is ApiKeyScope[] =>
                are_valid_api_key_scopes(scopes),
            { message: "Unknown scope" },
        ),
    /** Optional lifetime in days — null means the key never expires. */
    expiresInDays: z.union([z.literal(30), z.literal(90), z.literal(365), z.null()]),
});

export type ApiKeyView = Omit<OrgApiKeyRow, "key_hash"> & {
    /** Display form (apk_live_…last4). Never a usable secret. */
    key_display: string;
    /** True when expires_at is set and in the past. */
    is_expired: boolean;
};

const toApiKeyView = (row: OrgApiKeyRow): ApiKeyView => {
    const { key_hash: _hash, ...rest } = row;
    void _hash;
    return {
        ...rest,
        key_display: `${row.key_prefix}…${row.key_last4}`,
        is_expired:
            row.expires_at !== null &&
            row.expires_at.getTime() <= Date.now(),
    };
};

type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** List the org's keys (hashes stripped, display form only). */
export async function list_org_api_keys_action(): Promise<
    ActionResult<{ keys: ApiKeyView[] }>
> {
    try {
        const { orgId } = await requirePermission("plugin:manage");
        const rows = await db_list_org_api_keys(orgId);
        return { ok: true, data: { keys: rows.map(toApiKeyView) } };
    } catch (err) {
        console.error("[api-keys] Failed to list keys:", err);
        return { ok: false, error: "Could not load API keys" };
    }
}

/**
 * Create a key. The full key is generated server-side, only its sha256
 * hash is stored, and the plaintext is returned EXACTLY ONCE — the UI
 * shows it once and tells the org to copy it now; it is never returned
 * or logged again. (No rotation endpoint yet: rotate by revoking the
 * old key and creating a new one.)
 */
export async function create_org_api_key_action(
    unsafeInput: unknown,
): Promise<
    ActionResult<{
        key: ApiKeyView;
        /** Plaintext key — shown once, never stored or logged. */
        api_key: string;
    }>
> {
    try {
        const { orgId, userId } = await requirePermission("plugin:manage");

        // Plan limit: api_keys is a numeric limit, not a feature flag —
        // 0 means API access is not included at all; null means
        // unlimited; otherwise the org may hold at most that many
        // active (non-revoked, unexpired) keys. Revoking a key frees
        // its slot.
        const ent = await get_org_entitlements(orgId);
        if (ent.limits.api_keys === 0) {
            return {
                ok: false,
                error: "API access is available on the Starter plan. Upgrade in Settings → Billing.",
            };
        }
        const activeCount = await db_count_active_api_keys(orgId);
        if (ent.limits.api_keys !== null && activeCount >= ent.limits.api_keys) {
            return {
                ok: false,
                error: `Your plan allows ${ent.limits.api_keys} API keys and you have ${activeCount} active. Revoke a key or upgrade in Settings → Billing.`,
            };
        }

        const parsed = CreateApiKeySchema.safeParse(unsafeInput);
        if (!parsed.success) {
            return {
                ok: false,
                error: parsed.error.issues[0]?.message ?? "Invalid API key",
            };
        }
        const { name, scopes, expiresInDays } = parsed.data;

        const generated = generate_api_key();
        const expiresAt =
            expiresInDays === null
                ? null
                : new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);

        const row = await db_create_org_api_key({
            orgId,
            name,
            keyPrefix: generated.keyPrefix,
            keyHash: generated.keyHash,
            keyLast4: generated.keyLast4,
            scopes,
            expiresAt,
            createdBy: userId,
        });

        return {
            ok: true,
            data: { key: toApiKeyView(row), api_key: generated.key },
        };
    } catch (err) {
        console.error("[api-keys] Failed to create key:", err);
        return { ok: false, error: "Could not create API key" };
    }
}

/** Revoke a key. Takes effect on the next request; the row is kept for audit. */
export async function revoke_org_api_key_action(
    keyId: number,
): Promise<ActionResult<{ revoked: boolean }>> {
    try {
        const { orgId } = await requirePermission("plugin:manage");
        if (!Number.isInteger(keyId) || keyId <= 0) {
            return { ok: false, error: "Invalid API key" };
        }
        const revoked = await db_revoke_org_api_key(orgId, keyId);
        if (!revoked) {
            return { ok: false, error: "API key not found" };
        }
        return { ok: true, data: { revoked: true } };
    } catch (err) {
        console.error("[api-keys] Failed to revoke key:", err);
        return { ok: false, error: "Could not revoke API key" };
    }
}
