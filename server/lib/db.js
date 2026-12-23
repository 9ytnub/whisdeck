import { attachDatabasePool } from "@vercel/functions";
import pg from "pg";
import { Refused } from "./api.js";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 10_000 });
attachDatabasePool(pool);
// A connection that breaks while idle is replaced by the pool. Without a listener it would end the process.
pool.on("error", (e) => console.error("Lost an idle database connection", e.message));

let made;
/** One statement, so it runs as one transaction. The lock keeps two starting servers from making the same table at once. */
const make = () => (made ??= pool.query(`
  select pg_advisory_xact_lock(74202);
  create table if not exists people (id text primary key, rev bigint not null, body jsonb);
  create index if not exists people_rev on people (rev);
  create sequence if not exists people_rev_seq;
  create table if not exists devices (id uuid primary key default gen_random_uuid(), name text not null, token text not null unique, made timestamptz not null default now(), seen timestamptz);
  create table if not exists agents (id uuid primary key default gen_random_uuid(), name text not null, token text not null unique, made timestamptz not null default now(), seen timestamptz);
  create table if not exists pairings (code text primary key, until timestamptz not null);
  create table if not exists settings (key text primary key, value text not null);
  create table if not exists tries (who text not null, at timestamptz not null default now());
  create index if not exists tries_who on tries (who, at);
  create index if not exists tries_at on tries (at);
  insert into settings values ('server-id', gen_random_uuid()::text) on conflict do nothing`)
  .catch((e) => { made = undefined; console.error("The database cannot be used", e); throw new Refused(503, "database"); }));

export const query = async (text, values) => { await make(); return pool.query(text, values); };

/** Runs steps that must all happen or not at all. */
export async function together(steps) {
  await make();
  const db = await pool.connect();
  try { await db.query("begin"); const out = await steps(db); await db.query("commit"); return out; }
  catch (e) { await db.query("rollback").catch(() => {}); throw e; }
  finally { db.release(); }
}

export const setting = async (key) => (await query("select value from settings where key = $1", [key])).rows[0]?.value ?? null;
export const keepSetting = (key, value) => query("insert into settings values ($1, $2) on conflict (key) do update set value = excluded.value", [key, value]);
