// ─────────────────────────────────────────────────────────────────────────────
// Inbound org API keys — scopes (feat/inbound-api-keys).
//
// Scopes are the ONLY permissions an API key can hold, and every scope
// here is checked by a real v1 endpoint (src/lib/api-keys/auth.ts
// rejects a key that lacks the endpoint's scope with 403 — never a
// silent downgrade). Do not add a scope here without wiring it to an
// endpoint that enforces it. There is deliberately NO write scope yet:
// the only write that would make sense (create an application) runs
// through the public apply flow (resume upload to R2, screening
// validation, Mongo candidate details) and does not fit cleanly as a
// JSON API call — that is a follow-up, not a scope to invent now.
// ─────────────────────────────────────────────────────────────────────────────

export const API_KEY_SCOPES = [
    "jobs:read",
    "candidates:read",
    "applications:read",
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/** Plain-language scope descriptions, shown in the Settings UI. */
export const API_KEY_SCOPE_META: Record<
    ApiKeyScope,
    { label: string; description: string }
> = {
    "jobs:read": {
        label: "Read jobs",
        description: "List jobs and view a single job (title, location, status, type, salary range).",
    },
    "candidates:read": {
        label: "Read candidates",
        description: "List candidates and view a single candidate (name, email, phone, location, status).",
    },
    "applications:read": {
        label: "Read applications",
        description: "List applications and view a single application (job, candidate, current stage).",
    },
};

export const is_api_key_scope = (value: unknown): value is ApiKeyScope =>
    typeof value === "string" &&
    (API_KEY_SCOPES as readonly string[]).includes(value);

/** Every scope in `scopes` must be a known scope, and at least one is required. */
export const are_valid_api_key_scopes = (
    scopes: unknown,
): scopes is ApiKeyScope[] =>
    Array.isArray(scopes) &&
    scopes.length > 0 &&
    scopes.every((scope) => is_api_key_scope(scope));
