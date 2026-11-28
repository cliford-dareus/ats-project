// ─────────────────────────────────────────────────────────────────────────────
// Inbound org API keys — shared v1 route helpers (feat/inbound-api-keys).
//
// Pagination + id parsing for the key-authenticated /api/v1 routes.
// Query/body values are never trusted for org resolution — the org always
// comes from the authenticated key (authenticate_api_key).
// ─────────────────────────────────────────────────────────────────────────────
import { NextResponse } from "next/server";

/** limit (default 50, max 100) + offset (default 0) from query params. */
export const parsePaginationParams = (
    searchParams: URLSearchParams,
): { limit: number; offset: number } => {
    const rawLimit = Number(searchParams.get("limit") ?? "50");
    const rawOffset = Number(searchParams.get("offset") ?? "0");
    return {
        limit: Number.isFinite(rawLimit)
            ? Math.min(Math.max(Math.floor(rawLimit), 1), 100)
            : 50,
        offset: Number.isFinite(rawOffset)
            ? Math.max(Math.floor(rawOffset), 0)
            : 0,
    };
};

/** Positive integer id from a path/query param, or null when invalid. */
export const parseIdParam = (value: string | null): number | null => {
    if (!value) return null;
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : null;
};

export const paginationEnvelope = (
    limit: number,
    offset: number,
    total: number,
) => ({ limit, offset, total });

export const badRequest = (message: string) =>
    NextResponse.json({ error: message }, { status: 400 });

export const notFound = (message: string) =>
    NextResponse.json({ error: message }, { status: 404 });
