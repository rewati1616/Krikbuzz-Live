import mongoose from 'mongoose';
import { wrapWithLocalFallback } from '../localModel.js';

const chatMessageSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    userRole: { type: String, enum: ['fan', 'admin'], default: 'fan' },
    text: { type: String, required: true, trim: true, maxlength: 280 },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

chatMessageSchema.index({ matchId: 1, createdAt: -1 });

const MongooseChatMessage = mongoose.model('ChatMessage', chatMessageSchema);

export const ChatMessage = wrapWithLocalFallback(MongooseChatMessage, {
  name: 'chatmessages',
  defaults: { userRole: 'fan' },
});
