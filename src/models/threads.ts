import { CANDIDATE_STATUS } from "@/zod";
import mongoose from "mongoose";

interface ThreadInterface extends mongoose.Document {
    organization_id: string;
    candidate_id: number;
    candidate_name: string;
    candidate_email: string;
    candidate_avatar: string;
    candidate_role: string;
    candidate_status: typeof CANDIDATE_STATUS._type;
    last_message: string;
    last_timestamp: Date;
    unread_count: number;
    starred: boolean;
    messages: mongoose.Schema.Types.ObjectId[];
    notes: mongoose.Schema.Types.ObjectId[];
    createdAt: Date;
    updatedAt: Date;
}

const ThreadSchema = new mongoose.Schema<ThreadInterface>(
    {
        organization_id: { type: String, required: true },
        candidate_id: { type: Number, required: true },
        candidate_name: { type: String, required: true },
        candidate_email: { type: String, default: "" },
        candidate_avatar: { type: String, default: "" },
        candidate_role: { type: String, required: true },
        candidate_status: { type: String, required: true },
        last_message: { type: String, required: true },
        last_timestamp: { type: Date, required: true },
        unread_count: { type: Number, default: 0 },
        starred: { type: Boolean, default: false },
        messages: [{ type: mongoose.Schema.Types.ObjectId, ref: "CommunicationLog" }],
        notes: [{ type: mongoose.Schema.Types.ObjectId, ref: "Note" }],
    },
    { timestamps: true }
);

// No unique index on (organization_id, candidate_id): legacy duplicate
// threads may exist. Writers upsert by that pair (see
// src/server/queries/mongo/thread.ts) so new duplicates stop forming.
ThreadSchema.index({ organization_id: 1, candidate_id: 1, createdAt: -1 });

const Thread =
    mongoose.models.Thread ||
    mongoose.model("Thread", ThreadSchema);

export default Thread;
