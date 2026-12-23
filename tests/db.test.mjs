// Runs the real Supabase migrations inside PGlite (Postgres compiled to WASM).
// Covers the generic vote engine: ballot types, scoring, presets, locks, migration.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const MIG_DIR = new URL('../supabase/migrations/', import.meta.url);
const migrationFiles = readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql')).sort();
const readMig = (f) => readFileSync(new URL(f, MIG_DIR), 'utf8');

const ADMIN = '11111111-1111-4111-8111-111111111111';
const STRANGER = '22222222-2222-4222-8222-222222222222';

const SUPABASE_SHIM = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`;

async function freshDb(upTo = null) {
  const db = new PGlite();
  await db.exec(SUPABASE_SHIM);
  for (const f of migrationFiles) {
    if (upTo && f > upTo) break;
    await db.exec(readMig(f));
  }
  await db.query('insert into admins(user_id) values ($1)', [ADMIN]);
  return db;
}

async function as(db, role, sub, fn) {
  await db.exec(`set request.jwt.claim.sub = '${sub ?? ''}'; set role ${role};`);
  try { return await fn(); } finally { await db.exec('reset role; reset request.jwt.claim.sub;'); }
}
const asAdmin = (db, fn) => as(db, 'authenticated', ADMIN, fn);
const asAnon = (db, fn) => as(db, 'anon', null, fn);
const rpc = async (db, sql, params = []) => (await db.query(sql, params)).rows;

async function seedEmployees(db, departments) {
  const ids = {};
  for (const [dept, n] of Object.entries(departments)) {
    ids[dept] = [];
    for (let i = 1; i <= n; i++) {
      const r = await db.query(
        `insert into employees(emp_code, first_name, last_name, department)
         values ($1, $2, $3, $4) returning id`,
        [`${dept}-${String(i).padStart(3, '0')}`, `ชื่อ${dept}${i}`, `นามสกุล${i}`, dept]);
      ids[dept].push(r.rows[0].id);
    }
  }
  return ids;
}

async function saveTopic(db, payload) {
  const [{ id }] = await asAdmin(db, () => rpc(db,
    'select admin_save_topic($1::jsonb) as id', [JSON.stringify(payload)]));
  return id;
}

async function createTopic(db, payload, open = true) {
  const id = await saveTopic(db, payload);
  if (open) await asAdmin(db, () => rpc(db, `select admin_set_status($1, 'open')`, [id]));
  const opts = await rpc(db, `select id, label, label_en, group_name, category
                                from topic_options where topic_id = $1 order by sort_order`, [id]);
  return { id, opts, opt: Object.fromEntries(opts.map((o) => [o.label_en || o.label, o.id])) };
}

async function submit(db, topic, employee, selections, request = randomUUID()) {
  return asAnon(db, async () => (await rpc(db,
    'select submit_ballot($1::uuid, $2::uuid, $3::jsonb, $4::uuid) as r',
    [topic, employee, JSON.stringify(selections), request]))[0].r);
}

async function stats(db, topic) {
  const s = await asAdmin(db, async () => (await rpc(db,
    'select admin_live_stats($1) as s', [topic]))[0].s);
  const by = Object.fromEntries(s.scores.map((x) => [x.label_en || x.label, x]));
  return { ...s, by };
}
const num = (x) => Number(x);

const sel = (id, value = 1) => ({ option_id: id, value });

// ---------------------------------------------------------------------------
describe('ballot types', () => {
  test('single: one choice per category, raw count and percentage', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 4 });
    const t = await createTopic(db, {
      title: 'Single', voting_mode: 'roster', voter_mode: 'roster', ballot_type: 'single',
      scoring_mode: 'raw',
      options: [{ label: 'Alpha', label_en: 'Alpha' }, { label: 'Beta', label_en: 'Beta' }],
    });
    assert.equal((await submit(db, t.id, e.A[0], [sel(t.opt.Alpha)])).ok, true);
    assert.equal((await submit(db, t.id, e.A[1], [sel(t.opt.Alpha)])).ok, true);
    assert.equal((await submit(db, t.id, e.A[2], [sel(t.opt.Beta)])).ok, true);
    // single must select exactly one option
    assert.equal((await submit(db, t.id, e.A[3], [])).code, 'BAD_BALLOT');
    assert.equal((await submit(db, t.id, e.A[3], [sel(t.opt.Alpha), sel(t.opt.Beta)])).code, 'BAD_BALLOT');
    const s = await stats(db, t.id);
    assert.equal(num(s.by.Alpha.score), 2);
    assert.equal(num(s.by.Beta.score), 1);
    assert.equal(num(s.by.Alpha.pct), 66.666667);
    assert.equal(num(s.by.Beta.pct), 33.333333);
  });

  test('multi(N): up to N choices per category', async () => {
    const db = await freshDb();
    const t = await createTopic(db, {
      title: 'Multi', ballot_type: 'multi', ballot_config: { max_choices: 2 },
      scoring_mode: 'raw', voter_mode: 'open',
      options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }],
    });
    assert.equal((await submit(db, t.id, null, [])).code, 'BAD_BALLOT');
    assert.equal((await submit(db, t.id, null, [sel(t.opt.A), sel(t.opt.B), sel(t.opt.C)])).code, 'BAD_BALLOT');
    const req = randomUUID();
    assert.deepEqual(await submit(db, t.id, null, [sel(t.opt.A), sel(t.opt.C)], req), { ok: true });
    assert.deepEqual(await submit(db, t.id, null, [sel(t.opt.A), sel(t.opt.C)], req), { ok: true, duplicate: true });
    const s = await stats(db, t.id);
    assert.equal(num(s.by.A.score), 1);
    assert.equal(num(s.by.B.score), 0);
    assert.equal(num(s.by.C.score), 1);
    assert.equal(num(s.by.A.pct), 50);
  });

  test('ranked: 3/2/1 points per category', async () => {
    const db = await freshDb();
    const t = await createTopic(db, {
      title: 'Ranked', ballot_type: 'ranked', ballot_config: { rank_points: [3, 2, 1] },
      scoring_mode: 'raw', voter_mode: 'open',
      options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }],
    });
    assert.equal((await submit(db, t.id, null,
      [sel(t.opt.A, 99), sel(t.opt.B, 99), sel(t.opt.C, 99)])).ok, true);
    const s = await stats(db, t.id);
    assert.equal(num(s.by.A.score), 3);
    assert.equal(num(s.by.B.score), 2);
    assert.equal(num(s.by.C.score), 1);
    assert.equal(num(s.by.A.raw_points), 3);
    assert.equal(num(s.by.A.pct), 50);
    assert.equal(num(s.by.B.pct), 33.333333);
    assert.equal(num(s.by.C.pct), 16.666667);
  });

  test('yes/no: abstain is counted but excluded from yes/no percentage', async () => {
    const db = await freshDb();
    const t = await createTopic(db, { title: 'Yes or no', preset: 'yes_no' });
    assert.equal(t.opts.length, 3);
    await submit(db, t.id, null, [sel(t.opt.Yes)]);
    await submit(db, t.id, null, [sel(t.opt.No)]);
    await submit(db, t.id, null, [sel(t.opt.Abstain)]);
    const s = await stats(db, t.id);
    assert.equal(num(s.by.Yes.score), 1);
    assert.equal(num(s.by.No.score), 1);
    assert.equal(num(s.by.Abstain.score), 1);
    assert.equal(num(s.by.Yes.pct), 50);
    assert.equal(num(s.by.No.pct), 50);
    assert.equal(s.by.Abstain.pct, null);
  });

  test('stars: 1-5 ratings, total score and average', async () => {
    const db = await freshDb();
    const t = await createTopic(db, {
      title: 'Stars', ballot_type: 'stars', ballot_config: { max_stars: 5 },
      scoring_mode: 'raw', voter_mode: 'open',
      options: [{ label: 'A' }, { label: 'B' }],
    });
    assert.equal((await submit(db, t.id, null, [sel(t.opt.A, 6)])).code, 'BAD_BALLOT');
    assert.equal((await submit(db, t.id, null, [sel(t.opt.A, 0)])).code, 'BAD_BALLOT');
    assert.equal((await submit(db, t.id, null, [sel(t.opt.A, 5), sel(t.opt.B, 2)])).ok, true);
    assert.equal((await submit(db, t.id, null, [sel(t.opt.A, 3), sel(t.opt.B, 4)])).ok, true);
    const s = await stats(db, t.id);
    assert.equal(num(s.by.A.score), 8);
    assert.equal(num(s.by.B.score), 6);
    assert.equal(num(s.by.A.avg), 4);
    assert.equal(num(s.by.B.avg), 3);
    assert.equal(num(s.by.A.pct), 57.142857);
  });

  test('categories are independent polls with their own rank and 100% total', async () => {
    const db = await freshDb();
    const t = await createTopic(db, {
      title: 'Costume M/F', preset: 'costume_contest', ballot_type: 'single',
      scoring_mode: 'raw', voter_mode: 'open',
      options: [
        { label: 'M1', category: 'M' }, { label: 'M2', category: 'M' },
        { label: 'F1', category: 'F' }, { label: 'F2', category: 'F' },
      ],
    });
    // missing a category is rejected
    assert.equal((await submit(db, t.id, null, [sel(t.opt.M1), sel(t.opt.M1)])).code, 'BAD_BALLOT');
    assert.equal((await submit(db, t.id, null, [sel(t.opt.M1)])).code, 'BAD_BALLOT');
    assert.equal((await submit(db, t.id, null, [sel(t.opt.M1), sel(t.opt.F2)])).ok, true);
    assert.equal((await submit(db, t.id, null, [sel(t.opt.M1), sel(t.opt.F1)])).ok, true);
    const s = await stats(db, t.id);
    const ms = s.scores.filter((x) => x.category === 'M');
    const fs = s.scores.filter((x) => x.category === 'F');
    assert.deepEqual(ms.map((x) => x.label), ['M1', 'M2']);
    assert.equal(num(ms[0].pct), 100);
    assert.equal(num(ms[1].pct), 0);
    assert.equal(num(fs[0].pct), 50);
    assert.equal(num(fs[1].pct), 50);
    assert.equal(fs[0].rank, 1);
    assert.equal(fs[1].rank, 1);
    assert.equal(fs[0].is_tie, true);
    assert.deepEqual(s.categories.map((c) => c.name), ['F', 'M']);
  });
});

// ---------------------------------------------------------------------------
describe('group-weighted scoring (fixed formula)', () => {
  test('weight = 1/max(voted, ceil(0.5*size)); own-group vote is x0.5', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 10, B: 10 });
    const t = await createTopic(db, {
      title: 'Best group', preset: 'dept_presentation', scoring_mode: 'group_weighted',
      voter_mode: 'roster', min_turnout_pct: 0,
      options: [{ label: 'A', group_name: 'A' }, { label: 'B', group_name: 'B' }],
    });
    // Group A has 10 people; 2 vote -> w = 1/max(2,5) = 0.2.
    await submit(db, t.id, e.A[0], [sel(t.opt.B)]); // other group: 0.2
    await submit(db, t.id, e.A[1], [sel(t.opt.A)]); // own group: 0.2 * 0.5 = 0.1
    const s = await stats(db, t.id);
    assert.equal(num(s.by.A.score), 0.1);
    assert.equal(num(s.by.B.score), 0.2);
    assert.equal(num(s.by.A.pct), 33.333333);
    assert.equal(num(s.by.B.pct), 66.666667);
    assert.equal(num(s.by.A.group_headcount), 10);
    assert.equal(num(s.by.A.group_voted), 2);
    // equal scores are ranked per category; B leads here
    assert.equal(s.by.B.rank, 1);
  });

  test('a group with fewer voters really gets less total weight', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 10, B: 10, C: 10 });
    const t = await createTopic(db, {
      title: 'Weighted', preset: 'dept_presentation', scoring_mode: 'group_weighted',
      voter_mode: 'roster', min_turnout_pct: 0, options: [],
    });
    await submit(db, t.id, e.A[0], [sel(t.opt.B)]);                 // A: 1 voter -> w 1/5 = .2
    await submit(db, t.id, e.B[0], [sel(t.opt.C)]);                 // B: 1 voter -> w 1/5 = .2
    await submit(db, t.id, e.B[1], [sel(t.opt.C)]);
    await submit(db, t.id, e.B[2], [sel(t.opt.C)]);
    await submit(db, t.id, e.B[3], [sel(t.opt.C)]);
    await submit(db, t.id, e.B[4], [sel(t.opt.C)]);                 // B: 5 voters -> w 1/5 = .2 each, total 1.0
    const s = await stats(db, t.id);
    assert.equal(num(s.by.B.score), 0.2);
    assert.equal(num(s.by.C.score), 1);
    assert.equal(num(s.by.A.score), 0);
  });

  test('block_self_group=false allows own group; true rejects it', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 5, B: 5 });
    const allow = await createTopic(db, {
      title: 'Allow self', preset: 'dept_presentation', scoring_mode: 'group_weighted',
      block_self_group: false, voter_mode: 'roster', min_turnout_pct: 0,
      options: [{ label: 'A', group_name: 'A' }, { label: 'B', group_name: 'B' }],
    });
    assert.equal((await submit(db, allow.id, e.A[0], [sel(allow.opt.A)])).ok, true);

    const deny = await createTopic(db, {
      title: 'Deny self', preset: 'dept_presentation', scoring_mode: 'group_weighted',
      block_self_group: true, voter_mode: 'roster', min_turnout_pct: 0,
      options: [{ label: 'A', group_name: 'A' }, { label: 'B', group_name: 'B' }],
    });
    assert.equal((await submit(db, deny.id, e.A[0], [sel(deny.opt.A)])).code, 'SELF_VOTE_BLOCKED');
    assert.equal((await submit(db, deny.id, e.A[0], [sel(deny.opt.B)])).ok, true);
  });

  test('no option group => raw count; open poll cannot use group-weighted', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 5 });
    const t = await createTopic(db, {
      title: 'No group', scoring_mode: 'group_weighted', voter_mode: 'roster',
      options: [{ label: 'X' }, { label: 'Y' }],
    });
    await submit(db, t.id, e.A[0], [sel(t.opt.X)]);
    await submit(db, t.id, e.A[1], [sel(t.opt.X)]);
    const s = await stats(db, t.id);
    assert.equal(num(s.by.X.score), 2);
    assert.deepEqual(s.turnout, []);
    await assert.rejects(saveTopic(db, {
      title: 'Open weighted', preset: 'free_poll', scoring_mode: 'group_weighted',
      voter_mode: 'open', options: [{ label: 'X' }],
    }), /OPEN_REQUIRES_RAW/);
  });

  test('low-turnout groups are excluded from weighted score and can be re-included after close', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 10, B: 10 });
    const t = await createTopic(db, {
      title: 'Turnout', preset: 'dept_presentation', scoring_mode: 'group_weighted',
      voter_mode: 'roster', min_turnout_pct: 30, exclude_low_turnout: true,
      options: [{ label: 'A', group_name: 'A' }, { label: 'B', group_name: 'B' }],
    });
    await submit(db, t.id, e.A[0], [sel(t.opt.B)]);     // A 1/10 = 10% -> low
    await submit(db, t.id, e.B[0], [sel(t.opt.A)]);     // B 1/10 -> low too
    await submit(db, t.id, e.B[1], [sel(t.opt.A)]);
    await submit(db, t.id, e.B[2], [sel(t.opt.A)]);     // B 3/10 = 30% -> ok
    let s = await stats(db, t.id);
    assert.equal(s.turnout.find((x) => x.group_name === 'A').low_turnout, true);
    assert.equal(s.turnout.find((x) => x.group_name === 'A').excluded, true);
    assert.equal(num(s.by.B.score), 0);
    assert.equal(num(s.by.A.score), 0.6);                // B 3 voters, w = 1/max(3,5)=.2 each
    assert.equal(s.by.B.raw_votes, 1, 'raw count still includes excluded group');
    await assert.rejects(asAdmin(db, () => rpc(db,
      `select admin_set_low_turnout_included($1, array['A'])`, [t.id])), /CLOSE_FIRST/);
    await asAdmin(db, () => rpc(db, `select admin_set_status($1, 'closed')`, [t.id]));
    await asAdmin(db, () => rpc(db, `select admin_set_low_turnout_included($1, array['A'])`, [t.id]));
    s = await stats(db, t.id);
    assert.equal(s.turnout.find((x) => x.group_name === 'A').excluded, false);
    assert.equal(num(s.by.B.score), 0.2);
  });

  test('an option picked by only 1 voter cannot outrank one picked by many just because that voter is from a tiny department', async () => {
    const db = await freshDb();
    // One department of 1 person (full vote weight); another of 20 (each vote is a small slice).
    const e = await seedEmployees(db, { Solo: 1, Crowd: 20 });
    const t = await createTopic(db, {
      title: 'Popularity', preset: 'dept_presentation', scoring_mode: 'group_weighted',
      voter_mode: 'roster', min_turnout_pct: 0,
      options: [{ label: 'X', group_name: 'TeamX' }, { label: 'Y', group_name: 'TeamY' }],
    });
    // median group size = (1 + 20) / 2 = 10.5, so nobody weighs more than 1/ceil(5.25) = 1/6
    await submit(db, t.id, e.Solo[0], [sel(t.opt.X)]);           // 1 voter -> 1/6
    for (let i = 0; i < 7; i++) await submit(db, t.id, e.Crowd[i], [sel(t.opt.Y)]); // 7 voters, w=1/10 each -> 0.7
    const s = await stats(db, t.id);
    assert.equal(num(s.by.X.score), 0.166667);
    assert.equal(num(s.by.Y.score), 0.7);
    assert.equal(s.by.Y.rank, 1);
    assert.equal(s.by.X.rank, 2);
    // what is shown (score, %) always agrees with the order
    assert.ok(num(s.by.Y.pct) > num(s.by.X.pct));
    assert.equal(s.scores[0].label, 'Y');
  });

  test('a higher weighted score is not overturned by an option with more raw voters', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { G1: 10, G2: 10, G3: 10, G4: 10, G5: 10, G6: 10 });
    const t = await createTopic(db, {
      title: 'Broad', preset: 'dept_presentation', scoring_mode: 'group_weighted',
      voter_mode: 'roster', min_turnout_pct: 0,
      options: [{ label: 'A', group_name: 'TeamA' }, { label: 'B', group_name: 'TeamB' }],
    });
    // A: 3 groups x 5 voters (w=1/5) = 3.0 from 15 people
    for (const g of ['G1', 'G2', 'G3']) for (let i = 0; i < 5; i++) await submit(db, t.id, e[g][i], [sel(t.opt.A)]);
    // B: 8 + 8 voters (w=1/8) + 4 voters (w=1/5) = 2.8 from 20 people
    for (const [g, n] of [['G4', 8], ['G5', 8], ['G6', 4]]) for (let i = 0; i < n; i++) await submit(db, t.id, e[g][i], [sel(t.opt.B)]);
    const s = await stats(db, t.id);
    assert.equal(num(s.by.A.score), 3);
    assert.equal(num(s.by.B.score), 2.8);
    assert.equal(s.by.A.rank, 1);
  });

  test('ballots from an excluded low-turnout group do not move the order', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 10, B: 10, C: 30 });
    const t = await createTopic(db, {
      title: 'Excluded', preset: 'dept_presentation', scoring_mode: 'group_weighted',
      voter_mode: 'roster', min_turnout_pct: 30, exclude_low_turnout: true,
      options: [{ label: 'X', group_name: 'TeamX' }, { label: 'Y', group_name: 'TeamY' }],
    });
    for (let i = 0; i < 5; i++) await submit(db, t.id, e.A[i], [sel(t.opt.X)]);
    for (let i = 0; i < 4; i++) await submit(db, t.id, e.B[i], [sel(t.opt.Y)]);
    for (let i = 0; i < 8; i++) await submit(db, t.id, e.C[i], [sel(t.opt.Y)]); // 8/30 < 30%: excluded
    const s = await stats(db, t.id);
    assert.equal(num(s.by.X.score), 1);
    assert.equal(num(s.by.Y.score), 0.8);
    assert.equal(s.by.X.rank, 1);
  });
});

// ---------------------------------------------------------------------------
describe('one-row ballot + one vote per name', () => {
  test('one ballot is one row; duplicate is rejected; same request is idempotent', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 3, B: 3 });
    const t = await createTopic(db, {
      title: 'Ranked roster', ballot_type: 'ranked', voter_mode: 'roster', scoring_mode: 'raw',
      options: [{ label: 'X' }, { label: 'Y' }, { label: 'Z' }],
    });
    const req = randomUUID();
    assert.deepEqual(await submit(db, t.id, e.A[0], [sel(t.opt.X), sel(t.opt.Y)], req), { ok: true });
    assert.deepEqual(await submit(db, t.id, e.A[0], [sel(t.opt.X), sel(t.opt.Y)], req), { ok: true, duplicate: true });
    assert.deepEqual(await submit(db, t.id, e.A[0], [sel(t.opt.Z), sel(t.opt.Y)]), { ok: false, code: 'ALREADY_VOTED' });
    const rows = await rpc(db, 'select selections from ballots where topic_id = $1', [t.id]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].selections.length, 2);
    assert.deepEqual(rows[0].selections.map((x) => x.value), [3, 2]);
    const [{ votes }] = await rpc(db, 'select votes from topic_counters where topic_id = $1', [t.id]);
    assert.equal(votes, 1);
  });

  test('ballots carry only id, topic_id, voter_group and selections', async () => {
    const db = await freshDb();
    const cols = (await rpc(db, `select column_name from information_schema.columns
                                  where table_schema = 'public' and table_name = 'ballots'`))
      .map((r) => r.column_name).sort();
    assert.deepEqual(cols, ['id', 'selections', 'topic_id', 'voter_group']);
  });

  test('undo removes that ballot, frees the name and is audited without the choice', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 3, B: 3 });
    const t = await createTopic(db, {
      title: 'Undo', voter_mode: 'roster', scoring_mode: 'raw',
      options: [{ label: 'A' }, { label: 'B' }],
    });
    await submit(db, t.id, e.A[0], [sel(t.opt.A)]);
    await submit(db, t.id, e.A[1], [sel(t.opt.B)]);
    await asAdmin(db, () => rpc(db, 'select admin_undo_vote($1, $2, $3)', [t.id, e.A[0], 'wrong name']));
    const s = await stats(db, t.id);
    assert.equal(num(s.by.A.score), 0);
    assert.equal(num(s.by.B.score), 1);
    assert.equal(s.voted, 1);
    assert.equal((await submit(db, t.id, e.A[0], [sel(t.opt.B)])).ok, true);
    const [log] = await rpc(db, `select details from audit_log where action = 'undo_vote'`);
    assert.equal(log.details.reason, 'wrong name');
    assert.ok(!JSON.stringify(log.details).includes(t.opt.A));
  });

  test('open poll: no name list, votes count, no eligible count and no turnout rows', async () => {
    const db = await freshDb();
    await seedEmployees(db, { A: 3, B: 2 });
    const t = await createTopic(db, {
      title: 'Free', preset: 'free_poll', ballot_type: 'single', scoring_mode: 'raw',
      voter_mode: 'open', min_turnout_pct: 90, exclude_low_turnout: true,
      options: [{ label: 'One', group_name: 'A' }, { label: 'Two', group_name: 'B' }],
    });
    const names = await asAnon(db, () => rpc(db, 'select * from voter_names($1)', [t.id]));
    assert.equal(names.length, 0);
    for (let i = 0; i < 4; i++) assert.equal((await submit(db, t.id, null, [sel(t.opt.One)])).ok, true);
    const s = await stats(db, t.id);
    assert.equal(num(s.by.One.score), 4, 'open votes are not capped or excluded by employee counts');
    assert.equal(s.voted, 4);
    assert.equal(s.eligible, null, 'open poll has no eligible employee count');
    assert.deepEqual(s.turnout, [], 'open poll has no group turnout rows');
  });

  test('roster poll still reports eligible employees and group turnout', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 3, B: 2 });
    const t = await createTopic(db, {
      title: 'Roster eligible', preset: 'dept_presentation', scoring_mode: 'group_weighted',
      voter_mode: 'roster', min_turnout_pct: 0,
      options: [{ label: 'A', group_name: 'A' }, { label: 'B', group_name: 'B' }],
    });
    await submit(db, t.id, e.A[0], [sel(t.opt.B)]);
    const s = await stats(db, t.id);
    assert.equal(s.voted, 1);
    assert.equal(s.eligible, 5);
    assert.deepEqual(s.turnout.map((x) => [x.group_name, x.headcount, x.voted]), [['A', 3, 1], ['B', 2, 0]]);
  });
});

// ---------------------------------------------------------------------------
describe('topic settings, locks and presets', () => {
  test('structural settings lock when votes exist; labels and tiebreak stay editable', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 3 });
    const t = await createTopic(db, {
      title: 'Lock', preset: 'dept_presentation', scoring_mode: 'group_weighted',
      voter_mode: 'roster', options: [{ label: 'A', group_name: 'A' }, { label: 'B', group_name: 'B' }],
    });
    await submit(db, t.id, e.A[0], [sel(t.opt.A)]);
    const opts = t.opts.map((o) => ({
      id: o.id, label: o.label, label_en: o.label_en,
      group_name: o.group_name, category: o.category,
    }));
    await assert.rejects(saveTopic(db, { id: t.id, scoring_mode: 'raw', options: opts }), /SETTINGS_LOCKED/);
    await assert.rejects(saveTopic(db, {
      id: t.id, scoring_mode: 'group_weighted', options: [opts[0], { ...opts[1], group_name: 'C' }],
    }), /SETTINGS_LOCKED/);
    await assert.rejects(saveTopic(db, {
      id: t.id, scoring_mode: 'group_weighted', options: [{ label: 'new' }],
    }), /OPTIONS_LOCKED/);
    await saveTopic(db, {
      id: t.id, scoring_mode: 'group_weighted',
      options: [{ ...opts[0], label: 'A renamed' }, opts[1]],
    });
    await asAdmin(db, () => rpc(db, 'select admin_set_tiebreak($1, $2::uuid[])', [t.id, [t.opt.B, t.opt.A]]));
    const s = await stats(db, t.id);
    assert.deepEqual(s.scores.map((x) => x.label), ['A renamed', 'B']);
  });

  test('save writes all topic fields and keeps preset on partial update', async () => {
    const db = await freshDb();
    const id = await saveTopic(db, {
      title: 'Full', title_en: 'Full EN', description: 'Desc', description_en: 'Desc EN',
      preset: 'free_poll', open_at: '2026-01-01T00:00:00Z', close_at: '2026-01-02T00:00:00Z',
      min_turnout_pct: 40, exclude_low_turnout: false, allow_undo: false,
      options: [{ label: 'X', group_name: 'A' }],
    });
    let row = (await rpc(db, 'select * from topics where id = $1', [id]))[0];
    assert.equal(row.title, 'Full');
    assert.equal(row.title_en, 'Full EN');
    assert.equal(row.description_en, 'Desc EN');
    assert.equal(row.preset, 'free_poll');
    assert.equal(row.ballot_type, 'single');
    assert.equal(row.scoring_mode, 'raw');
    assert.equal(row.voter_mode, 'open');
    assert.equal(Number(row.min_turnout_pct), 40);
    assert.equal(row.exclude_low_turnout, false);
    assert.equal(row.allow_undo, false);
    assert.ok(row.open_at && row.close_at);
    const [opt] = await rpc(db, 'select id, group_name from topic_options where topic_id = $1', [id]);
    assert.equal(opt.group_name, 'A');

    await saveTopic(db, { id, title: 'Partial', options: [{ id: opt.id, label: 'X', group_name: 'A' }] });
    row = (await rpc(db, 'select * from topics where id = $1', [id]))[0];
    assert.equal(row.title, 'Partial');
    assert.equal(row.preset, 'free_poll', 'preset is kept when the payload omits it');
    assert.equal(row.voter_mode, 'open');
    assert.equal(Number(row.min_turnout_pct), 40);
    assert.equal(row.allow_undo, false);

    const other = await saveTopic(db, { title: 'Other', options: [{ label: 'Other' }] });
    const [otherOpt] = await rpc(db, 'select id from topic_options where topic_id = $1', [other]);
    await assert.rejects(saveTopic(db, { id, options: [{ id: otherOpt.id, label: 'Z' }] }), /BAD_OPTIONS/);
    const kept = await rpc(db, 'select id from topic_options where topic_id = $1', [id]);
    assert.deepEqual(kept.map((x) => x.id), [opt.id], 'a failed save must not change options');
    await assert.rejects(saveTopic(db, { id, options: [
      { id: opt.id, label: 'X', group_name: 'A' }, { id: opt.id, label: 'X2', group_name: 'A' },
    ] }), /BAD_OPTIONS/);

    await saveTopic(db, { id, preset: null, options: [{ id: opt.id, label: 'X', group_name: 'A' }] });
    row = (await rpc(db, 'select * from topics where id = $1', [id]))[0];
    assert.equal(row.preset, null, 'explicit null clears the preset');
  });

  test('all four presets fill sensible defaults', async () => {
    const db = await freshDb();
    await seedEmployees(db, { A: 2, B: 2 });
    const dept = await saveTopic(db, { title: 'Dept', preset: 'dept_presentation' });
    const costume = await saveTopic(db, { title: 'Costume', preset: 'costume_contest' });
    const yesno = await saveTopic(db, { title: 'YN', preset: 'yes_no' });
    const free = await saveTopic(db, { title: 'Free', preset: 'free_poll' });
    const rows = await rpc(db, `select id, ballot_type, scoring_mode, voter_mode,
                                       block_self_group, preset from topics where id = any($1::uuid[])`,
      [[dept, costume, yesno, free]]);
    const by = Object.fromEntries(rows.map((r) => [r.preset, r]));
    assert.equal(by.dept_presentation.ballot_type, 'single');
    assert.equal(by.dept_presentation.scoring_mode, 'group_weighted');
    assert.equal(by.dept_presentation.voter_mode, 'roster');
    assert.equal(by.dept_presentation.block_self_group, false);
    assert.equal(by.costume_contest.ballot_type, 'single');
    assert.equal(by.costume_contest.scoring_mode, 'raw');
    assert.equal(by.costume_contest.voter_mode, 'open');
    assert.equal(by.yes_no.ballot_type, 'yes_no');
    assert.equal(by.yes_no.voter_mode, 'open');
    assert.equal(by.free_poll.ballot_type, 'single');
    assert.equal(by.free_poll.scoring_mode, 'raw');
    assert.equal(by.free_poll.voter_mode, 'open');
    const deptOpts = await rpc(db, 'select label, group_name from topic_options where topic_id = $1 order by label', [dept]);
    assert.deepEqual(deptOpts, [{ label: 'A', group_name: 'A' }, { label: 'B', group_name: 'B' }]);
    const ynOpts = await rpc(db, 'select label_en from topic_options where topic_id = $1 order by sort_order', [yesno]);
    assert.deepEqual(ynOpts.map((x) => x.label_en), ['Yes', 'No', 'Abstain']);
  });

  test('options keep image, number, subtitle, label_en, person fields and duplicate copies them', async () => {
    const db = await freshDb();
    const id = await saveTopic(db, {
      title: 'Rich options', voter_mode: 'open', scoring_mode: 'raw',
      options: [{
        label: 'ผู้จัดการฝ่ายผลิต', label_en: 'Production Manager', number: '01',
        image_url: 'https://example.com/a.jpg', subtitle: 'ฝ่ายผลิต', subtitle_en: 'Production',
        category: 'M', group_name: 'A', person_name: 'สมชาย', person_title: 'Manager',
      }, { label: 'คนที่ 2', category: 'M' }],
    });
    const [{ c }] = await asAdmin(db, () => rpc(db, 'select admin_duplicate_topic($1) as c', [id]));
    const rows = await rpc(db, `select label_en, number, image_url, subtitle, subtitle_en,
                                       category, group_name, person_name, person_title
                                  from topic_options where topic_id = $1 order by sort_order`, [c]);
    assert.equal(rows[0].label_en, 'Production Manager');
    assert.equal(rows[0].number, '01');
    assert.equal(rows[0].image_url, 'https://example.com/a.jpg');
    assert.equal(rows[0].subtitle, 'ฝ่ายผลิต');
    assert.equal(rows[0].subtitle_en, 'Production');
    assert.equal(rows[0].category, 'M');
    assert.equal(rows[0].group_name, 'A');
    assert.equal(rows[0].person_name, 'สมชาย');
  });
});

// ---------------------------------------------------------------------------
describe('legacy migration', () => {
  test('old single-choice topics and ballots move into the new engine', async () => {
    const db = await freshDb('20261202000005_min_dept_voters.sql');
    const e = await seedEmployees(db, { A: 3, B: 3 });
    const topicId = randomUUID();
    const optA = randomUUID();
    const optB = randomUUID();
    const ballotId = randomUUID();
    await db.query(`insert into topics(id, title, weighting_enabled, status)
                    values ($1, 'Legacy dept', true, 'open')`, [topicId]);
    await db.query(`insert into topic_options(id, topic_id, label, department, sort_order)
                    values ($1, $2, 'แผนก A', 'A', 0), ($3, $2, 'แผนก B', 'B', 1)`,
      [optA, topicId, optB]);
    await db.query(`insert into ballots(id, topic_id, voter_department, option_id)
                    values ($1, $2, 'B', $3)`, [ballotId, topicId, optA]);
    await db.query(`insert into voters_registry(topic_id, emp_code, request_id, ballot_id)
                    values ($1, 'B-001', $2, $3)`, [topicId, randomUUID(), ballotId]);
    await db.query(`insert into topic_counters(topic_id, votes) values ($1, 1)`, [topicId]);

    await db.exec(readMig('20261215000006_generic_vote_engine.sql'));

    const [topic] = await rpc(db, 'select scoring_mode, voter_mode, ballot_type, preset from topics where id = $1', [topicId]);
    assert.deepEqual(topic, {
      scoring_mode: 'group_weighted', voter_mode: 'roster', ballot_type: 'single', preset: 'dept_presentation',
    });
    const opts = await rpc(db, 'select department, group_name from topic_options where topic_id = $1 order by sort_order', [topicId]);
    assert.deepEqual(opts, [{ department: 'A', group_name: 'A' }, { department: 'B', group_name: 'B' }]);
    const ballots = await rpc(db, 'select id, voter_group, selections from ballots where topic_id = $1', [topicId]);
    assert.equal(ballots.length, 1);
    assert.equal(ballots[0].id, ballotId);
    assert.equal(ballots[0].voter_group, 'B');
    assert.deepEqual(ballots[0].selections.map((x) => ({ option_id: x.option_id, value: x.value })), [{ option_id: optA, value: 1 }]);
    const [{ n }] = await rpc(db, 'select count(*)::int n from ballots_legacy');
    assert.equal(n, 1);
    // Undo still works through the preserved ballot id.
    await asAdmin(db, () => rpc(db, 'select admin_undo_vote($1, $2, $3)', [topicId, e.B[0], 'legacy undo']));
    const [{ c }] = await rpc(db, 'select count(*)::int c from ballots');
    assert.equal(c, 0);
  });
});

// ---------------------------------------------------------------------------
describe('access control and existing features', () => {
  test('anon cannot read tables or call admin RPCs; voters get no results', async () => {
    const db = await freshDb();
    const e = await seedEmployees(db, { A: 2, B: 2 });
    const t = await createTopic(db, {
      title: 'Access', scoring_mode: 'raw', voter_mode: 'roster',
      options: [{ label: 'A', group_name: 'A' }, { label: 'B', group_name: 'B' }],
    });
    for (const table of ['ballots', 'ballots_legacy', 'voters_registry', 'employees', 'topics', 'audit_log']) {
      await assert.rejects(asAnon(db, () => rpc(db, `select * from ${table}`)), /permission denied/, table);
    }
    await assert.rejects(asAnon(db, () => rpc(db, 'select admin_live_stats($1)', [t.id])), /permission denied/);
    await assert.rejects(asAnon(db, () => rpc(db, 'select * from score_topic($1)', [t.id])), /permission denied/);
    await assert.rejects(as(db, 'authenticated', STRANGER, () => rpc(db, 'select admin_live_stats($1)', [t.id])), /NOT_ADMIN/);
    const [{ r }] = await asAnon(db, () => rpc(db, 'select get_open_topics() as r'));
    assert.equal(r[0].ballot_type, 'single');
    assert.equal(r[0].voter_mode, 'roster');
    assert.equal(r[0].options[0].group_name, 'A');
    assert.ok(!/score|raw_votes|votes/.test(JSON.stringify(r)));
    assert.ok(e);
  });

  test('import validates duplicates/blanks and status transitions are enforced', async () => {
    const db = await freshDb();
    const imp = (rows, mode) => asAdmin(db, () => rpc(db, 'select admin_import_employees($1::jsonb, $2) as r', [JSON.stringify(rows), mode]));
    await assert.rejects(imp([{ emp_code: '1', first_name: 'a', department: 'X' }, { emp_code: '1', first_name: 'b', department: 'X' }], 'merge'), /DUPLICATE_CODES/);
    await assert.rejects(imp([{ emp_code: '1', first_name: 'a', department: '' }], 'merge'), /BLANK_FIELDS/);
    let [{ r }] = await imp([{ emp_code: '1', first_name: 'a', department: 'X' }, { emp_code: '2', first_name: 'b', department: 'Y' }], 'merge');
    assert.equal(r.total, 2);
    [{ r }] = await imp([{ emp_code: '3', first_name: 'c', department: 'X' }], 'replace');
    assert.equal(r.total, 1);
    const t = await createTopic(db, { title: 'Status', options: [{ label: 'A' }, { label: 'B' }] }, false);
    await assert.rejects(asAdmin(db, () => rpc(db, `select admin_set_status($1, 'revealed')`, [t.id])), /BAD_TRANSITION/);
    await asAdmin(db, () => rpc(db, `select admin_set_status($1, 'open')`, [t.id]));
    await asAdmin(db, () => rpc(db, `select admin_set_status($1, 'closed')`, [t.id]));
    await asAdmin(db, () => rpc(db, `select admin_set_status($1, 'revealed')`, [t.id]));
    await asAdmin(db, () => rpc(db, `select admin_reset_topic($1, 'RESET')`, [t.id]));
    const [{ n }] = await rpc(db, 'select (select count(*) from ballots) + (select count(*) from voters_registry) as n');
    assert.equal(Number(n), 0);
  });

  test('gender roster contest: import keeps gender, voter picks M then F, one vote per name', async () => {
    const db = await freshDb();
    const imp = (rows) => asAdmin(db, () => rpc(db, `select admin_import_employees($1::jsonb, 'merge') as r`, [JSON.stringify(rows)]));
    await assert.rejects(imp([{ emp_code: '1', first_name: 'a', department: 'X', gender: 'Z' }]), /BAD_GENDER/);
    await imp([
      { emp_code: '1', first_name: 'Som', department: 'X', gender: 'M' },
      { emp_code: '2', first_name: 'Sue', department: 'Y', gender: 'F' },
      { emp_code: '3', first_name: 'Dr', department: 'Y' },
    ]);
    await imp([{ emp_code: '3', first_name: 'Dr', department: 'Y' }, { emp_code: '1', first_name: 'Som', department: 'X' }]); // no gender: keeps stored value
    const list = await asAdmin(db, () => rpc(db, 'select * from admin_list_employees()'));
    assert.deepEqual(Object.fromEntries(list.map((e) => [e.emp_code, e.gender])), { 1: 'M', 2: 'F', 3: null });
    await assert.rejects(asAnon(db, () => rpc(db, 'select * from admin_list_employees()')), /permission denied/);

    const [voter] = await rpc(db, `select id from employees where emp_code = '3'`);
    const t = await createTopic(db, {
      title: 'M/F', preset: 'gender_contest', ballot_type: 'single', scoring_mode: 'raw', voter_mode: 'roster',
      options: [{ label: 'Som', label_en: 'Som', category: 'ชาย', group_name: 'X' }, { label: 'Sue', label_en: 'Sue', category: 'หญิง', group_name: 'Y' }],
    });
    assert.equal((await submit(db, t.id, voter.id, [sel(t.opt.Som)])).code, 'BAD_BALLOT'); // must vote both sides
    assert.equal((await submit(db, t.id, voter.id, [sel(t.opt.Som), sel(t.opt.Sue)])).ok, true);
    assert.equal((await submit(db, t.id, voter.id, [sel(t.opt.Som), sel(t.opt.Sue)])).code, 'ALREADY_VOTED');
    const s = await stats(db, t.id);
    assert.equal(s.by.Som.rank, 1);
    assert.equal(s.by.Sue.rank, 1); // separate rank per category
  });

  test('admin_vote_details shows who voted for what, only for traceable roster topics', async () => {
    const db = await freshDb();
    const ids = await seedEmployees(db, { A: 2 });
    const details = (id) => asAdmin(db, () => rpc(db, 'select * from admin_vote_details($1)', [id]));
    const t = await createTopic(db, { title: 'Traceable', voter_mode: 'roster', allow_undo: true, options: [{ label: 'X', label_en: 'X' }, { label: 'Y', label_en: 'Y' }] });
    assert.equal((await submit(db, t.id, ids.A[0], [sel(t.opt.X)])).ok, true);
    assert.equal((await submit(db, t.id, ids.A[0], [sel(t.opt.Y)])).code, 'ALREADY_VOTED'); // same name cannot vote twice
    const rows = await details(t.id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].choices[0].label, 'X');
    assert.equal(rows[0].first_name, 'ชื่อA1');
    await assert.rejects(asAnon(db, () => rpc(db, 'select * from admin_vote_details($1)', [t.id])), /permission denied/);
    const [open] = await asAnon(db, () => rpc(db, 'select get_open_topics() as r'));
    assert.equal(open.r[0].traceable, true);
    const secret = await createTopic(db, { title: 'Secret', voter_mode: 'roster', allow_undo: false, options: [{ label: 'X' }, { label: 'Y' }] });
    await assert.rejects(details(secret.id), /NOT_TRACEABLE/);
    // a secret topic cannot be made traceable once it is open
    await assert.rejects(saveTopic(db, { id: secret.id, title: 'Secret', allow_undo: true, options: secret.opts.map((o) => ({ id: o.id, label: o.label })) }), /TRACE_LOCKED/);
    await assert.rejects(as(db, 'authenticated', randomUUID(), () => rpc(db, 'select * from admin_vote_details($1)', [t.id])));
    const [{ n }] = await rpc(db, `select count(*)::int as n from audit_log where action = 'view_vote_details'`);
    assert.equal(n, 1);
    await db.query('delete from employees where id = $1', [ids.A[0]]); // left the staff list: the vote is still listed
    assert.equal((await details(t.id))[0].first_name, 'A-001');
  });

  test('topics opened before the vote-details migration stay secret', async () => {
    const LAST = '20261223000010_employee_gender.sql';
    const db = await freshDb(LAST);
    const ids = await seedEmployees(db, { A: 1 });
    const mk = (title, open) => createTopic(db, { title, voter_mode: 'roster', allow_undo: true, options: [{ label: 'X' }, { label: 'Y' }] }, open);
    const old = await mk('Old', true); const draft = await mk('Draft', false);
    assert.equal((await submit(db, old.id, ids.A[0], [sel(old.opt.X)])).ok, true);
    for (const f of migrationFiles.filter((x) => x > LAST)) await db.exec(readMig(f));
    const details = (id) => asAdmin(db, () => rpc(db, 'select * from admin_vote_details($1)', [id]));
    await assert.rejects(details(old.id), /NOT_TRACEABLE/);
    assert.deepEqual(await details(draft.id), []);
  });

  test('keep-alive still works and hides personal data', async () => {
    const db = await freshDb();
    await seedEmployees(db, { A: 1 });
    const [{ r }] = await asAnon(db, () => rpc(db, `select keep_alive('cf-worker') as r`));
    assert.deepEqual(Object.keys(r).sort(), ['at', 'ok']);
    assert.equal(r.ok, true);
    await assert.rejects(asAnon(db, () => rpc(db, 'select * from keep_alive_log')), /permission denied/);
  });
});
