import { config as loadEnv } from 'dotenv';

loadEnv({ path: '.env.local' });
loadEnv();

process.env.STORAGE_PROVIDER = 'local';
process.env.AUTH_SECRET =
  process.env.AUTH_SECRET ||
  'vitest-pulsereel-test-secret-key-minimum-32-characters-long';
process.env.NEXT_PUBLIC_APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
