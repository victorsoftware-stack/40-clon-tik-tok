import { attachDatabasePool } from '@vercel/functions';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type AppDatabase = NodePgDatabase<typeof schema>;

let _pool: Pool | null = null;
let _db: AppDatabase | null = null;

function resolveConnectionString(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'DATABASE_URL is not configured. Copy .env.example to .env.local or connect Neon Postgres.',
    );
  }
  return url;
}

/**
 * Lazy-initialized pooled PostgreSQL connection for Vercel Fluid Compute (Neon pooled)
 * and local/CI PostgreSQL service containers. Avoids Proxy wrappers and build-time evaluation errors.
 */
export function getPool(): Pool {
  if (!_pool) {
    const connectionString = resolveConnectionString();
    const isLocal =
      connectionString.includes('localhost') || connectionString.includes('127.0.0.1');

    _pool = new Pool({
      connectionString,
      max: isLocal ? 10 : 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 15_000,
      ssl: isLocal ? undefined : { rejectUnauthorized: true },
    });

    try {
      attachDatabasePool(_pool);
    } catch {
      // Safe no-op outside Vercel Fluid Compute runtime
    }
  }
  return _pool;
}

export function getDb(): AppDatabase {
  if (!_db) {
    _db = drizzle(getPool(), { schema });
  }
  return _db;
}

export async function closeDb(): Promise<void> {
  if (_pool) {
    await _pool.end();
    _pool = null;
    _db = null;
  }
}
