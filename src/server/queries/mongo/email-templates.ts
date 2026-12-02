'use server';

import mongodb from "@/lib/mongodb";
import EmailTemplate from '@/models/email-templates';
import { SYSTEM_TEMPLATES, SYSTEM_TEMPLATE_VERSION } from "@/lib/constant";
import { auth } from "@clerk/nextjs/server";

/**
 * Seed + refresh the default system templates for an org.
 * Missing templates are inserted at the current SYSTEM_TEMPLATE_VERSION;
 * rows still owned by the system (isSystem) and behind the current
 * version are updated to the new subject/body. Rows the org edited
 * (isSystem flipped to false on edit) are never touched.
 */
export async function ensure_default_templates(orgId: string) {
    await mongodb();

    for (const tpl of SYSTEM_TEMPLATES) {
        await EmailTemplate.updateOne(
            { organizationId: orgId, templateId: tpl.templateId },
            {
                $setOnInsert: {
                    organizationId: orgId,
                    templateId: tpl.templateId,
                    name: tpl.name,
                    subject: tpl.subject,
                    body: tpl.body,
                    isDefault: true,
                    isSystem: true,
                    systemVersion: SYSTEM_TEMPLATE_VERSION,
                },
            },
            { upsert: true },
        );
        await EmailTemplate.updateOne(
            {
                organizationId: orgId,
                templateId: tpl.templateId,
                isSystem: true,
                $or: [
                    { systemVersion: { $lt: SYSTEM_TEMPLATE_VERSION } },
                    { systemVersion: { $exists: false } },
                ],
            },
            {
                $set: {
                    name: tpl.name,
                    subject: tpl.subject,
                    body: tpl.body,
                    systemVersion: SYSTEM_TEMPLATE_VERSION,
                },
            },
        );
    }
}

export async function getEmailTemplates() {
    await mongodb();

    const { orgId } = await auth();
    if (!orgId) return JSON.stringify([]);

    // Seed missing system templates and refresh system-owned rows that
    // are behind SYSTEM_TEMPLATE_VERSION (edited rows are untouched).
    await ensure_default_templates(orgId);
    const templates = await EmailTemplate.find({
        organizationId: orgId,
    }).sort({ createdAt: -1 });

    return JSON.stringify(templates);
};

export async function getEmailTemplateByTemplateId(templateId: string) {
    await mongodb();

    const { orgId } = await auth();
    if (!orgId) return JSON.stringify([]);

    const template = await EmailTemplate.findOne({
        templateId: templateId,
        organizationId: orgId,
    });

    if (!template) return null;

    return JSON.stringify(template);
};

export async function getEmailTemplateById(templateId: string) {
    await mongodb();

    const { orgId } = await auth();
    if (!orgId) return JSON.stringify([]);

    const template = await EmailTemplate.findOne({
        _id: templateId,
        organizationId: orgId,
    });

    if (!template) return null;

    return JSON.stringify(template);
};

/**
 * Fetch one of the org's templates by key (e.g. "interview_invite").
 * Intended for future use by interview emails — returns null when the org
 * has no template with that key. Session org only.
 */
export async function get_org_template(orgId: string, key: string) {
    await mongodb();

    const template = await EmailTemplate.findOne({
        organizationId: orgId,
        templateId: key,
    }).lean();

    if (!template) return null;

    return JSON.parse(JSON.stringify(template));
}

export async function saveEmailTemplate(data: {
    id?: string;
    name: string;
    subject: string;
    body: string;
    templateId?: string;
}) {
    await mongodb();

    const { orgId } = await auth();
    if (!orgId) throw new Error("Unauthorized");

    if (data.id) {
        // Update — scoped to the session org so one org cannot overwrite another's template.
        // Editing a system template makes it the org's own: isSystem
        // flips to false so SYSTEM_TEMPLATE_VERSION refreshes stop
        // overwriting the org's wording.
        await EmailTemplate.updateOne(
            { _id: data.id, organizationId: orgId },
            {
                name: data.name,
                subject: data.subject,
                body: data.body,
                isSystem: false,
                updatedAt: new Date(),
            }
        );
    } else {
        // Create
        await EmailTemplate.create({
            organizationId: orgId,
            // organizationName: subdomain,
            name: data.name,
            subject: data.subject,
            body: data.body,
            templateId: data.templateId,
        });
    }
    return JSON.stringify({ success: true });
}

export async function deleteEmailTemplate(id: string) {
    const { orgId } = await auth();
    if (!orgId) throw new Error("Unauthorized");

    await EmailTemplate.deleteOne({
        _id: id,
        organizationId: orgId,
    });

    return JSON.stringify({ success: true });
}
