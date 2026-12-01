// ─────────────────────────────────────────────────────────────────────────────
// Inbound org API keys — route auth (feat/inbound-api-keys).
//
// Shared, reusable key-auth for API routes. Usage in a route handler:
//
//   const authResult = await authenticate_api_key(req, "jobs:read");
//   if (!authResult.ok) return authResult.response;
//   const { orgId } = authResult.context; // org from the KEY ROW, never
//   from a query/body parameter — a key can only ever act as its own org.
//
//   • 401 unknown / revoked / expired key (or missing/malformed header)
//   • 403 plan gate: API access not included in the org's effective
//     plan, or this key ranks beyond the plan's api_keys limit. On
//     downgrade the OLDEST active keys keep working — keys are ranked
//     by creation (created_at, then id) and only keys ranked at or
//     beyond the limit are rejected. Revoked/expired keys don't
//     consume slots.
//   • 403 key lacks the endpoint's scope — never a silent downgrade
//   • 429 rate limit: 300 req/min per key; auth attempts (unknown keys
//     included) are also limited to 60/min per IP, so guessing a key is
//     slow. Reuses the existing in-memory rate_limit helper
//     (src/lib/rate-limit.ts) — same per-process caveat as the public
//     trigger route: move to Redis if the app ever runs multi-instance.
//   • last_used_at is updated best-effort (awaited, but a failure is
//     swallowed — it must never fail the request).
//   • Never logs a full key or its hash: failures log only the key id
//     (when the row was found) or the fact that the key was unknown.
// ─────────────────────────────────────────────────────────────────────────────
import { NextRequest, NextResponse } from "next/server";
import { rate_limit } from "@/lib/rate-limit";
import {
    db_count_active_api_keys_before,
    db_get_api_key_by_hash,
    db_touch_api_key_last_used,
} from "@/server/queries/drizzle/api-key-queries";
import { get_org_entitlements } from "@/server/billing/entitlements";
import { hash_api_key, parse_bearer_api_key } from "./keys";
import type { ApiKeyScope } from "./scopes";

export type ApiKeyContext = {
    keyId: number;
    orgId: string;
    scopes: ApiKeyScope[];
};

export type ApiKeyAuthResult =
    | { ok: true; context: ApiKeyContext }
    | { ok: false; response: NextResponse };

const RATE_LIMIT_WINDOW_MS = 60_000;
/** Authenticated requests per key per minute. */
const KEY_RATE_LIMIT_MAX = 300;
/** Key-auth attempts (valid or not) per IP per minute — slows key guessing. */
const AUTH_ATTEMPT_RATE_LIMIT_MAX = 60;

const jsonError = (message: string, status: number) =>
    NextResponse.json({ error: message }, { status });

const clientIp = (req: NextRequest): string =>
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";

export const authenticate_api_key = async (
    req: NextRequest,
    requiredScope: ApiKeyScope,
): Promise<ApiKeyAuthResult> => {
    // ── 0. Slow down key-guessing before any DB work ─────────────────────
    const ip = clientIp(req);
    if (
        !(await rate_limit(
            `api-key-auth:${ip}`,
            AUTH_ATTEMPT_RATE_LIMIT_MAX,
            RATE_LIMIT_WINDOW_MS,
        ))
    ) {
        return {
            ok: false,
            response: jsonError("Too many requests", 429),
        };
    }

    // ── 1. Parse the Bearer token ────────────────────────────────────────
    const presentedKey = parse_bearer_api_key(
        req.headers.get("authorization"),
    );
    if (!presentedKey) {
        return {
            ok: false,
            response: jsonError(
                "Missing or malformed Authorization header. Use: Authorization: Bearer <api key>",
                401,
            ),
        };
    }

    // ── 2. Look up the key row by hash — the org comes from this row ─────
    const row = await db_get_api_key_by_hash(hash_api_key(presentedKey));
    if (!row) {
        console.warn("[api-keys] Rejected unknown API key");
        return { ok: false, response: jsonError("Invalid API key", 401) };
    }

    // ── 3. Revoked / expired ─────────────────────────────────────────────
    if (row.revoked_at) {
        console.warn("[api-keys] Rejected revoked API key", {
            keyId: row.id,
            keyPrefix: row.key_prefix,
        });
        return {
            ok: false,
            response: jsonError("API key has been revoked", 401),
        };
    }
    if (row.expires_at && row.expires_at.getTime() <= Date.now()) {
        console.warn("[api-keys] Rejected expired API key", {
            keyId: row.id,
            keyPrefix: row.key_prefix,
        });
        return {
            ok: false,
            response: jsonError("API key has expired", 401),
        };
    }

    // ── 4. Plan gate — the org comes from the key row, entitlements
    //        from the org's effective plan. A plan without API access
    //        (api_keys limit 0) rejects every key; an unlimited plan
    //        (null) admits all; otherwise the rank rule applies: keys
    //        ranked (by creation) at or beyond the limit are rejected,
    //        so on downgrade the oldest keys keep working.
    //        Revoked/expired keys consume no slots. ──────────────────
    const ent = await get_org_entitlements(row.organization);
    if (ent.limits.api_keys === 0) {
        console.warn("[api-keys] API access not in plan", {
            keyId: row.id,
            keyPrefix: row.key_prefix,
        });
        return {
            ok: false,
            response: jsonError(
                "API access is not included in your current plan",
                403,
            ),
        };
    }
    const rank = await db_count_active_api_keys_before(
        row.organization,
        row.created_at,
        row.id,
    );
    if (ent.limits.api_keys !== null && rank >= ent.limits.api_keys) {
        console.warn("[api-keys] API key beyond plan limit", {
            keyId: row.id,
            keyPrefix: row.key_prefix,
            rank,
            limit: ent.limits.api_keys,
        });
        return {
            ok: false,
            response: jsonError(
                "This API key exceeds your plan's API key limit",
                403,
            ),
        };
    }

    // ── 5. Scope — a key that lacks the endpoint's scope is a 403 ────────
    const scopes = (row.scopes ?? []) as ApiKeyScope[];
    if (!scopes.includes(requiredScope)) {
        console.warn("[api-keys] API key missing scope", {
            keyId: row.id,
            keyPrefix: row.key_prefix,
            requiredScope,
        });
        return {
            ok: false,
            response: jsonError(
                `API key does not have the required scope: ${requiredScope}`,
                403,
            ),
        };
    }

    // ── 6. Per-key rate limit ────────────────────────────────────────────
    if (
        !(await rate_limit(
            `api-key:${row.id}`,
            KEY_RATE_LIMIT_MAX,
            RATE_LIMIT_WINDOW_MS,
        ))
    ) {
        return {
            ok: false,
            response: jsonError("Too many requests", 429),
        };
    }

    // ── 7. Best-effort last-used stamp — never fails the request ─────────
    try {
        await db_touch_api_key_last_used(row.id);
    } catch (err) {
        console.warn("[api-keys] Failed to update last_used_at", {
            keyId: row.id,
            error: err instanceof Error ? err.message : String(err),
        });
    }

    return {
        ok: true,
        context: { keyId: row.id, orgId: row.organization, scopes },
    };
};
