// ─────────────────────────────────────────────────────────────────────────────
// Inbound org API keys — generation + hashing (feat/inbound-api-keys).
//
// Key format: `apk_live_<48 hex chars>` (24 random bytes). The `apk_`
// prefix lets support identify the secret at a glance and guarantees an
// API key is never mistaken for another secret (e.g. the
// INTERNAL_TRIGGER_SECRET or a webhook signing secret).
//
// Storage: ONLY the sha256 hex hash of the full key is stored — same
// pattern as candidate portal tokens (src/server/portal/portal-service.ts).
// The full key is shown exactly once, in the create response, and is
// never persisted, logged, or returned again. `key_prefix` + `key_last4`
// are stored for display/support identification only and cannot be used
// to reconstruct the key.
// ─────────────────────────────────────────────────────────────────────────────
import { createHash, randomBytes } from "node:crypto";

/** Recognizable prefix for every org API key. */
export const API_KEY_PREFIX = "apk_live_";

/** sha256 hex of a full key — the only form ever stored or compared. */
export const hash_api_key = (key: string): string =>
    createHash("sha256").update(key, "utf8").digest("hex");

export type GeneratedApiKey = {
    /** Full key — return to the caller ONCE at creation, then forget it. */
    key: string;
    keyHash: string;
    keyPrefix: string;
    keyLast4: string;
};

/** Generate a fresh key server-side. The secret part is 24 random bytes. */
export const generate_api_key = (): GeneratedApiKey => {
    const secret = randomBytes(24).toString("hex");
    const key = `${API_KEY_PREFIX}${secret}`;
    return {
        key,
        keyHash: hash_api_key(key),
        keyPrefix: API_KEY_PREFIX,
        keyLast4: secret.slice(-4),
    };
};

/** Display form of a stored key: `apk_live_…a1b2`. Never a usable secret. */
export const display_api_key = (keyPrefix: string, keyLast4: string): string =>
    `${keyPrefix}…${keyLast4}`;

/**
 * Extract the Bearer token from an Authorization header. Returns null
 * for a missing header, a non-Bearer scheme, or a token that does not
 * carry the API-key prefix (so a trigger secret or random token is
 * rejected before it ever reaches the database).
 */
export const parse_bearer_api_key = (
    authorizationHeader: string | null,
): string | null => {
    if (!authorizationHeader) return null;
    const match = /^Bearer\s+(\S+)$/.exec(authorizationHeader.trim());
    if (!match?.[1]) return null;
    const token = match[1];
    if (!token.startsWith(API_KEY_PREFIX)) return null;
    return token;
};
