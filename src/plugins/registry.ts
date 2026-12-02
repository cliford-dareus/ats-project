// Static manifest of every plugin the platform supports.
// This is the source of truth for what can be enabled per org.
// Safe to import on the SERVER — no class instances, no EventEmitter.
// ───────────────────────────────────────────────────────────────────────────────

import type { PluginManifestEntry } from "@/lib/plugin-interfaces";

export const AVAILABLE_PLUGINS: PluginManifestEntry[] = [
    // NOTE: every plugin in this manifest now has a real provider
    // (factory + config UI) — see hasProvider. No "Coming soon"
    // entries remain. Do not set hasProvider here until the provider +
    // config UI actually exist.
    {
        id: "openai-scoring",
        name: "OpenAI Resume Scoring",
        description: "Automatically scores resumes 0–100 on fit, skills, and experience when a candidate applies or uploads a resume.",
        capabilities: ["llm_scoring", "analytics"],
        providerColor: "#10a37f",
        icon: "Zap",
        hasProvider: true,
        workflow: "automatic",
    },
    {
        id: "anthropic-screening",
        name: "Claude Candidate Screening",
        description: "Uses Claude to generate structured interview questions and stage-aware insights. Some features run automatically; others are available on demand.",
        capabilities: ["llm_scoring", "communication"],
        providerColor: "#c96442",
        icon: "Zap",
        hasProvider: true,
        workflow: "hybrid",
    },
    {
        id: "calendly",
        name: "Calendly",
        description: "Manual scheduling: pick one of your real event types in the interview schedule modal and Applico books the candidate into that slot. No automatic stage-triggered invites.",
        capabilities: ["calendar_integration"],
        providerColor: "#006bff",
        icon: "Zap",
        hasProvider: true,
        workflow: "manual",
    },
    {
        id: "zoom",
        name: "Zoom",
        description: "Manual: create a real Zoom meeting when scheduling a video interview. The join link is stored on the interview. No automatic meetings are created.",
        capabilities: ["calendar_integration"],
        providerColor: "#2d8cff",
        icon: "Zap",
        hasProvider: true,
        workflow: "manual",
    },
    {
        id: "twilio",
        name: "Twilio SMS",
        description: "Send SMS to candidates from automation rules or the application page. Requires the candidate's recorded consent. Not fully automatic on every stage change.",
        capabilities: ["communication"],
        providerColor: "#f22f46",
        icon: "Zap",
        hasProvider: true,
        workflow: "hybrid",
    },
    {
        id: "docusign",
        name: "DocuSign Offer Letters",
        description: "Send offer letters for e-signature when a candidate reaches the Offer stage. Status updates can be tracked back into the application.",
        capabilities: ["e_signature"],
        providerColor: "#003a5d",
        icon: "Zap",
        hasProvider: true,
        workflow: "hybrid",
    },
    {
        id: "checkr",
        name: "Checkr Background Check",
        description: "Manual initiation: start a background check from the application page after confirming FCRA consent. Status is refreshed on demand (webhooks planned). Not automatic on Offer stage.",
        capabilities: ["background_check", "compliance"],
        providerColor: "#7c3aed",
        icon: "Zap",
        hasProvider: true,
        workflow: "manual",
    },
    {
        id: "sterling",
        name: "Sterling Background Check",
        description: "Manual initiation of background checks via Sterling when a candidate receives an offer. Recruiter-driven, not automatic.",
        capabilities: ["background_check", "compliance"],
        providerColor: "#003057",
        icon: "Zap",
        hasProvider: true,
        workflow: "manual",
    },
    {
        id: "slack-notify",
        name: "Slack Notifications",
        description: "Post to Slack when a candidate applies (toggle below) or when an automation rule fires the integration on stage change.",
        capabilities: ["communication"],
        providerColor: "#4a154b",
        icon: "Zap",
        hasProvider: true,
        workflow: "hybrid",
    },
    {
        id: "teams-notify",
        name: "Microsoft Teams Notifications",
        description: "Post to Teams when a candidate applies (toggle below) or when an automation rule fires the integration on stage change.",
        capabilities: ["communication"],
        providerColor: "#6264a7",
        icon: "Zap",
        hasProvider: true,
        workflow: "hybrid",
    },
    {
        id: "resend",
        name: "Resend",
        description: "Sending identity for candidate email (confirmations, interviews, automation).",
        capabilities: ["communication"],
        providerColor: "#000000",
        icon: "Zap",
        hasProvider: true,
        // No workflow banner: Resend is not an event integration — it is
        // the sending identity other flows send through.
    },
    {
        id: "google",
        name: "Google",
        description: "Automatically scores resumes 0–100 on fit, skills, and experience using Gemini when a candidate applies or uploads a resume.",
        capabilities: ["llm_scoring"],
        providerColor: "#4285F4",
        icon: "Zap",
        hasProvider: true,
        workflow: "automatic",
    },
    {
        id: "indeed",
        name: "Indeed",
        description: "Feed-based: publish a job and it appears in your public XML feed that Indeed crawls. No API key and no push. Opt-in per job.",
        capabilities: ["syndication"],
        providerColor: "#2557a7",
        icon: "Zap",
        hasProvider: true,
        workflow: "feed",
    },
    {
        id: "linkedin",
        name: "LinkedIn",
        description: "Manual workflow: prepare a post for an open role, publish it by hand on LinkedIn, then paste the real post URL back. No automatic posting (LinkedIn has no free job API).",
        capabilities: ["syndication"],
        providerColor: "#0A66C2",
        icon: "Zap",
        hasProvider: true,
        workflow: "manual",
    },
    {
        id: "whatsapp",
        name: "WhatsApp Business",
        description: "Send messages to candidates on WhatsApp via Twilio using pre-approved templates. Consent-gated and one deliberate send at a time. Not free-form.",
        capabilities: ["communication"],
        providerColor: "#25d366",
        icon: "Zap",
        hasProvider: true,
        workflow: "manual",
    }
];

export const PLUGIN_MAP = new Map(
    AVAILABLE_PLUGINS.map((p) => [p.id, p])
);
