import mongoose from 'mongoose';
import { wrapWithLocalFallback } from '../localModel.js';

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 60,
    },
    role: {
      type: String,
      enum: ['fan', 'admin'],
      default: 'fan',
    },
  },
  { timestamps: true }
);

function toSafeJSON() {
  return {
    id: String(this._id),
    email: this.email,
    name: this.name,
    role: this.role,
  };
}

userSchema.methods.toSafeJSON = toSafeJSON;

const MongooseUser = mongoose.model('User', userSchema);

export const User = wrapWithLocalFallback(MongooseUser, {
  name: 'users',
  uniqueKeys: [['email']],
  defaults: { role: 'fan' },
  methods: { toSafeJSON },
});
