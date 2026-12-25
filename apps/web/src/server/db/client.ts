import path from "node:path";
import fs from "node:fs";
import { runMigrations } from "./migrate";

/**
 * Adaptador de base de datos. Dos motores con la misma interfaz:
 *  - PGlite (PostgreSQL compilado a WASM, embebido): desarrollo en equipos sin Docker.
 *  - PostgreSQL real (o Supabase) vía DATABASE_URL: self-hosted / producción.
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const g = globalThis as unknown as { __viziumDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!g.__viziumDb) g.__viziumDb = createDb().then(async (db) => { await runMigrations(db); return db; });
  return g.__viziumDb;
}

export async function createDb(opts: { url?: string; dataDir?: string; memory?: boolean } = {}): Promise<Db> {
  const url = opts.url ?? process.env.DATABASE_URL;
  if (url) return createPgDb(url);
  return createPgliteDb(opts.memory ? undefined : opts.dataDir ?? defaultDataDir());
}

export function defaultDataDir() {
  return process.env.PGLITE_DATA_DIR || path.resolve(process.cwd(), "../../data/pglite");
}

async function createPgliteDb(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { btree_gist } = await import("@electric-sql/pglite/contrib/btree_gist");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
  const pg = await PGlite.create({ dataDir, extensions: { btree_gist, vector } });
  const wrap = (q: { query: typeof pg.query; exec: typeof pg.exec }): Db => ({
    query: async (sql, params) => ({ rows: (await q.query(sql, params)).rows as never[] }),
    exec: async (sql) => { await q.exec(sql); },
    transaction: (fn) => pg.transaction((tx) => fn(wrap(tx as never))),
    close: () => pg.close(),
  });
  return wrap(pg);
}

async function createPgDb(url: string): Promise<Db> {
  const { Pool } = (await import("pg")).default;
  const pool = new Pool({ connectionString: url, max: 10 });
  const db: Db = {
    query: async (sql, params) => ({ rows: (await pool.query(sql, params as unknown[])).rows }),
    exec: async (sql) => { await pool.query(sql); },
    transaction: async (fn) => {
      const client = await pool.connect();
      const tx: Db = {
        query: async (sql, params) => ({ rows: (await client.query(sql, params as unknown[])).rows }),
        exec: async (sql) => { await client.query(sql); },
        transaction: (inner) => inner(tx),
        close: async () => {},
      };
      try {
        await client.query("BEGIN");
        const r = await fn(tx);
        await client.query("COMMIT");
        return r;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
  return db;
}
