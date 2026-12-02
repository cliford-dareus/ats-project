'use client';

import { useState } from 'react';
import ResendConfig from './resend-config';
import GoogleConfig from './google-config';
import OpenAIConfig from './openai-config';
import IndeedConfig from './indeed-config';
import LinkedInConfig from './linkedin-config';
import CalendlyConfig from './calendly-config';
import ZoomConfig from './zoom-config';
import AnthropicConfig from './anthropic-config';
import CheckrConfig from './checkr-config';
import DocuSignConfig from './docusign-config';
import SterlingConfig from './sterling-config';
import SlackConfig from './slack-config';
import TeamsConfig from './teams-config';
import TwilioConfig from './twilio-config';
import WhatsappConfig from './whatsapp-config';
import { InstalledPlugin, OrgPluginSettings } from '@/types';
import { update_organization_plugins_action } from "@/server/actions/organization_actions";
import { AVAILABLE_PLUGINS } from "@/plugins/registry";

type Props = {
    plugin: InstalledPlugin;
    organizationId: string;
    initialSettings: OrgPluginSettings;
};

const WORKFLOW_LABELS: Record<string, { label: string; description: string; color: string }> = {
    automatic: {
        label: "Automatic",
        description: "This integration fires automatically when matching events occur (via the trigger engine).",
        color: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
    },
    manual: {
        label: "Manual / On-demand",
        description: "Actions are initiated by a recruiter from a specific screen (schedule modal, application page, etc.). Nothing runs automatically on stage changes.",
        color: "bg-amber-500/10 text-amber-400 border-amber-500/30",
    },
    feed: {
        label: "Feed-based",
        description: "Jobs are published by opting them in. An external system crawls your public feed. No push API.",
        color: "bg-blue-500/10 text-blue-400 border-blue-500/30",
    },
    hybrid: {
        label: "Hybrid",
        description: "Some parts run automatically when toggled on or when an automation rule fires them; others require a deliberate recruiter action. Nothing posts on a stage change unless an automation rule fires it.",
        color: "bg-purple-500/10 text-purple-400 border-purple-500/30",
    },
};

export default function PluginConfigClient({
    plugin,
    organizationId,
    initialSettings
}: Props) {
    const [settings, setSettings] = useState(initialSettings);
    const [, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);

    const manifest = AVAILABLE_PLUGINS.find((p) => p.id === plugin.id);
    const workflow = manifest?.workflow;
    const workflowInfo = workflow ? WORKFLOW_LABELS[workflow] : null;

    const handleSave = async (newSettings: OrgPluginSettings) => {
        setSaving(true);
        setSaveError(null);
        try {
            const result = await update_organization_plugins_action(organizationId, newSettings, plugin.id);
            if (result && typeof result === "object" && "error" in result && result.error) {
                throw new Error(String(result.error));
            }
            if (result && typeof result === "object" && "settings" in result && result.settings) {
                setSettings(result.settings as OrgPluginSettings);
            } else {
                setSettings({ ...newSettings, credentials: settings.credentials });
            }
        } catch (err) {
            setSaveError((err as Error).message || "Failed to save settings");
            throw err;
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-8">
            <div>
                <h1 className="text-3xl font-bold uppercase tracking-tight">{plugin.name} Configuration</h1>
                <p className="text-muted-foreground">{plugin.description}</p>
            </div>

            {workflowInfo && (
                <div className={`rounded-md border px-4 py-3 text-sm ${workflowInfo.color}`}>
                    <span className="font-semibold">{workflowInfo.label}</span>
                    <p className="mt-1 opacity-90">{workflowInfo.description}</p>
                </div>
            )}

            {saveError && (
                <div className="rounded-md border border-red-500/50 bg-red-500/10 px-4 py-3 text-sm text-red-400 flex items-start justify-between gap-4">
                    <span>⚠ {saveError}</span>
                    <button onClick={() => setSaveError(null)} className="text-red-400 underline shrink-0">Dismiss</button>
                </div>
            )}

            {plugin.id === 'resend' && (
                <ResendConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id === 'google' && (
                <GoogleConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id === 'openai-scoring' && (
                <OpenAIConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id === 'indeed' && (
                <IndeedConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id === 'linkedin' && (
                <LinkedInConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id === 'calendly' && (
                <CalendlyConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id === 'anthropic-screening' && (
                <AnthropicConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id === 'slack-notify' && (
                <SlackConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id === 'teams-notify' && (
                <TeamsConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id === 'zoom' && (
                <ZoomConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id === 'checkr' && (
                <CheckrConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id === 'twilio' && (
                <TwilioConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}
            {plugin.id === 'docusign' && (
                <DocuSignConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}
            {plugin.id === 'whatsapp' && (
                <WhatsappConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}
            {plugin.id === 'sterling' && (
                <SterlingConfig
                    pluginId={plugin.id}
                    settings={settings}
                    onSave={handleSave}
                />
            )}

            {plugin.id !== 'resend' && plugin.id !== 'google' && plugin.id !== 'openai-scoring' && plugin.id !== 'indeed' && plugin.id !== 'linkedin' && plugin.id !== 'calendly' && plugin.id !== 'zoom' && plugin.id !== 'anthropic-screening' && plugin.id !== 'checkr' && plugin.id !== 'docusign' && plugin.id !== 'slack-notify' && plugin.id !== 'teams-notify' && plugin.id !== 'twilio' && plugin.id !== 'whatsapp' && plugin.id !== 'sterling' && (
                <div className="rounded-md border p-6">
                    <h2 className="text-lg font-semibold">{plugin.name} is coming soon</h2>
                    <p className="text-sm text-muted-foreground mt-1">
                        This plugin has no provider or settings yet, so there is nothing to configure.
                    </p>
                </div>
            )}
        </div>
    );
};
