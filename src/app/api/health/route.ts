import { sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { jsonError, jsonOk } from '@/lib/api/http';
import { resolveStorageProvider } from '@/lib/storage/adapter';

export async function GET() {
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
    return jsonOk({
      status: 'ok',
      service: 'pulsereel-api',
      storageProvider: resolveStorageProvider(),
      timestamp: new Date().toISOString(),
    });
  } catch {
    return jsonError('Database unreachable', 'DB_UNAVAILABLE', 503);
  }
}
