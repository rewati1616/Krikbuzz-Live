import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { clearLocalDb, enableLocalDb } from './localModel.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const devDataFile = path.resolve(__dirname, '../../.data/krikbuzz.json');

export async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (config.useMemoryDb || !config.mongoUri) {
    const filePath = config.nodeEnv === 'test' || config.useMemoryDb ? null : devDataFile;
    enableLocalDb(filePath);
    console.log('[db] Connected to local Mongoose-compatible store (set MONGO_URI for external MongoDB)');
    return null;
  }

  try {
    await mongoose.connect(config.mongoUri, {
      serverSelectionTimeoutMS: 2500,
    });
    console.log(`[db] Connected to MongoDB at ${redactUri(config.mongoUri)}`);
    return mongoose.connection;
  } catch (err) {
    if (config.nodeEnv !== 'production') {
      console.warn(`[db] MongoDB unreachable (${err.message}); using local persisted store at ${devDataFile}`);
      enableLocalDb(devDataFile);
      return null;
    }
    throw err;
  }
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  clearLocalDb();
}

function redactUri(uri) {
  return uri.replace(/\/\/([^:@]+):([^@]+)@/, '//$1:***@');
}
