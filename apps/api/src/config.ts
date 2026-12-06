import path from 'node:path';
import { config as loadEnv } from 'dotenv';

loadEnv({ path: path.resolve(__dirname, '../../../.env') });
loadEnv();

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'file:../../../data/app.db';
}

export const config = {
  port: Number(process.env.PORT || 4000),
  dataDir: path.resolve(process.env.DATA_DIR || path.resolve(__dirname, '../../../data')),
  maxSteps: Number(process.env.MAX_STEPS || 30),
  maxPages: Number(process.env.MAX_PAGES || 12),
  maxRunMs: Number(process.env.MAX_RUN_MS || 180000),
  /** Hard caps on model spend per run. */
  maxAiCalls: Number(process.env.MAX_AI_CALLS || 40),
  maxAiTokens: Number(process.env.MAX_AI_TOKENS || 250000),
  model: process.env.ANTHROPIC_MODEL || 'claude-opus-5-5',
  databaseUrl: process.env.DATABASE_URL || 'file:../../../data/app.db',
};
