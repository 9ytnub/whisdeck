import { Refused, api, json, reply } from "../lib/api.js";
import { claudeKey, device } from "../lib/auth.js";
import { query, together } from "../lib/db.js";

/** Vercel refuses replies over 4.5 MB, so long lists go out in pages. */
const PAGE_BYTES = 3_000_000, MOST = 4_400_000;

/** Devices keep notes of their own under names that begin with # or clip: (src/lib/sync.ts), so no person may have one. */
const isChange = (c) => typeof c?.id === "string" && c.id && c.id.length <= 200 && !/^(#|clip:)/.test(c.id) && Number.isSafeInteger(c.base) && (c.body === null || (typeof c.body === "object" && c.body.id === c.id));

export default api({
  /**
   * Takes { since, changes: [{ id, base, body }] }. body is null for someone deleted.
   * A change is stored only if the sender had seen the latest version (base). Otherwise the sender merges and tries again.
   */
  async POST(request) {
    await device(request);
    const { since, changes } = await json(request, MOST);
    if (!Number.isSafeInteger(since) || !Array.isArray(changes) || !changes.every(isChange)) throw new Refused(400, "bad request");
    const taken = changes.length ? await store([...new Map(changes.map((c) => [c.id, c])).values()]) : [];
    const { rows } = await query(`
      select id, rev::int8 as rev, body from (select *, sum(coalesce(length(body::text), 0) + 100) over (order by rev) as size, row_number() over (order by rev) as n from (select * from people where rev > $1 order by rev limit 2000) p) q
      where size < $2 or n = 1 order by rev`, [since, PAGE_BYTES]);
    const list = rows.map((r) => ({ ...r, rev: Number(r.rev) })), cursor = list.at(-1)?.rev ?? since;
    const { rows: [{ latest }] } = await query("select coalesce(max(rev), 0)::int8 as latest from people");
    return reply({ taken, rows: list, cursor, more: Number(latest) > cursor, latest: Number(latest), claude: (await claudeKey()).state === "ready" });
  },
});

const store = (changes) => together(async (db) => {
  // One writer at a time, so revisions become visible in order and no reader can skip one.
  await db.query("select pg_advisory_xact_lock(74201)");
  const { rows } = await db.query(`
    with sent as (select * from jsonb_to_recordset($1::jsonb) as x(id text, base bigint, body jsonb)),
    current as (select s.id, s.body from sent s left join people p using (id) where coalesce(p.rev, 0) = s.base)
    insert into people (id, rev, body) select id, nextval('people_rev_seq'), body from current
    on conflict (id) do update set rev = excluded.rev, body = excluded.body returning id, rev`, [JSON.stringify(changes)]);
  return rows.map((r) => ({ id: r.id, rev: Number(r.rev) }));
});
