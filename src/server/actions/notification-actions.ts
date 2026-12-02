"use server";

import { getAuthOrThrow } from "@/server/permissions";
import { get_notifications_db, mark_notifications_read_db } from "@/server/queries/mongo/notifications";

/**
 * Notifications for the signed-in user within the active org only.
 * Paginated: { limit, offset } → { items, unread, total }.
 */
export const get_my_notifications_action = async (options?: { limit?: number; offset?: number }) => {
    const { userId, orgId } = await getAuthOrThrow();
    return get_notifications_db(orgId, userId, options);
};

export const mark_notifications_read_action = async (ids?: string[]) => {
    const { userId, orgId } = await getAuthOrThrow();
    const safeIds = (ids ?? []).filter((id) => /^[a-f0-9]{24}$/.test(id));
    await mark_notifications_read_db(orgId, userId, safeIds);
    return { success: true };
};
