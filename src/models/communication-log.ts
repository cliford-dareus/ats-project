import mongoose from "mongoose";

export type CommunicationStatus = "sent" | "failed" | "pending" | "draft";
export type CommunicationType =
    | "manual"
    | "automation"
    | "application_confirmation"
    | "interview_invite"
    | "interview_hold"
    | "interview_confirmed"
    | "interview_reminder"
    | "interview_rescheduled"
    | "interview_cancelled"
    | "interview_declined"
    | "interview_expired"
    | "rejection"
    | "information_request"
    | "offer"
    | "other";

interface CommunicationLogInterface extends mongoose.Document {
    organizationId: string;
    sender: 'candidate' | 'recruiter' | 'team' | 'system';
    authorName: string;
    authorAvatar?: string;
    text: string;
    channel: 'Email' | 'SMS' | 'Internal Note';
    read?: boolean;
    // Delivery outcome for outbound email replies (unset for internal notes).
    status?: "sent" | "failed" | "pending";
    resend_id?: string;
    error?: string;
    // Email metadata (all optional — legacy docs predate these fields).
    subject?: string;
    to?: string;
    type?: CommunicationType;
    candidateId?: number;
    applicationId?: number;
    templateId?: string;
    sentBy?: string;
    mentions: {
        userId: string,      // Clerk id
        name: string,        // snapshot at write time
        start: number,       // optional: index in text
        end: number,
    }[],
    mentionedUserIds: string[],
    createdAt: Date;
    updatedAt: Date;
}

const CommunicationLogSchema = new mongoose.Schema<CommunicationLogInterface>(
    {
        organizationId: { type: String, required: true, index: true },
        sender: { type: String, required: true },
        authorName: { type: String, required: true },
        authorAvatar: { type: String },
        text: { type: String, required: true },
        channel: { type: String, required: true },
        read: { type: Boolean, default: false },
        status: { type: String, enum: ["sent", "failed", "pending"] },
        resend_id: { type: String },
        error: { type: String },
        subject: { type: String },
        to: { type: String },
        type: { type: String },
        candidateId: { type: Number },
        applicationId: { type: Number },
        templateId: { type: String },
        sentBy: { type: String },
        mentions: { type: [] },
        mentionedUserIds: { type: [] },
    },
    { timestamps: true }
);

CommunicationLogSchema.index({ organizationId: 1, createdAt: -1 });
CommunicationLogSchema.index({ organizationId: 1, candidateId: 1, createdAt: -1 });

const CommunicationLog =
    mongoose.models.CommunicationLog ||
    mongoose.model("CommunicationLog", CommunicationLogSchema);

export default CommunicationLog;
