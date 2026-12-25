// pm-block: Puzzle Master backup server.
// Needs a D1 database bound with the variable name DB. Tables are created automatically.
const DAY = 864e5;
const CODE_GAP = 30 * DAY;      // 1 backup code every 30 days
const CODE_LIFE = 5 * 60e3;     // move codes and transfer codes: 5 minutes
const SELF_LIFE = 60 * 60e3; // same-phone codes: 1 hour, to allow a reinstall
const RKEY_LIFE = 10 * 60e3; // admin R key: 10 minutes, one use
const lifeOf = m => (m === 'self' ? SELF_LIFE : CODE_LIFE);
const NAME_GAP = 60 * DAY;      // backup closed after a name change
const BLOCK = 60 * DAY;         // block length
const TRIES = 5;                // wrong tries from one internet address
const ID_TRIES = 10;            // wrong tries for one Player ID from all addresses
const GAMES = ['bulb', 'water', 'word']; // add a new game id here
const MAX_LEVEL = 5000;         // levels per game
const MAX_SAVE = 60000;         // size limit of extra save data (rank, coins, settings...)
const MAX_BODY = 100000;        // size limit of one request
const IST = 19800e3;            // India time = UTC + 5:30
const dayNo = t => Math.floor((t + IST) / DAY);
const MSG = 'Game is under maintenance. Please come back after some time.';
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'no-store'
};
const reply = (body, status = 200) => Response.json(body, { status, headers: HEADERS });
const fail = (error, extra = {}) => reply({ ok: false, error, ...extra });

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS lb_state (wk INTEGER PRIMARY KEY, off INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS lb_all_state (id INTEGER PRIMARY KEY CHECK(id=1), off INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS bin (uid TEXT PRIMARY KEY, name TEXT, deleted_at INTEGER NOT NULL, reason TEXT)',
  'CREATE TABLE IF NOT EXISTS dropped_temp (uid TEXT PRIMARY KEY)',
  'CREATE TABLE IF NOT EXISTS owners (uid TEXT PRIMARY KEY, dk TEXT, name TEXT, name_at INTEGER, code_at INTEGER)',
  'CREATE TABLE IF NOT EXISTS codes (k TEXT PRIMARY KEY, h TEXT UNIQUE, uid TEXT, name TEXT, mode TEXT, fp TEXT, g TEXT, name_at INTEGER, dk_old TEXT, dk_new TEXT, created INTEGER, status INTEGER, tc TEXT, tc_x INTEGER, rd TEXT, rd_x INTEGER)',
  'CREATE TABLE IF NOT EXISTS locks (key TEXT PRIMARY KEY, fails INTEGER, until_at INTEGER, seen INTEGER)',
  'CREATE TABLE IF NOT EXISTS cloud (uid TEXT PRIMARY KEY, g TEXT, data TEXT, adm INTEGER, r INTEGER, p INTEGER, updated INTEGER)',
  'CREATE TABLE IF NOT EXISTS board (wk INTEGER, uid TEXT, row TEXT, PRIMARY KEY (wk, uid))',
  'CREATE TABLE IF NOT EXISTS rkeys (uid TEXT PRIMARY KEY, h TEXT UNIQUE)',
  'CREATE TABLE IF NOT EXISTS akeys (uid TEXT PRIMARY KEY, k TEXT UNIQUE, created INTEGER)',
  'CREATE TABLE IF NOT EXISTS player_control (uid TEXT PRIMARY KEY, blocked INTEGER NOT NULL DEFAULT 0, reason TEXT, blocked_at INTEGER, last_seen INTEGER, first_seen INTEGER)',
  'CREATE TABLE IF NOT EXISTS activity (day INTEGER NOT NULL, uid TEXT NOT NULL, PRIMARY KEY (day, uid))',
  'CREATE TABLE IF NOT EXISTS deleted_players (uid TEXT PRIMARY KEY, deleted_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS global_control (id INTEGER PRIMARY KEY CHECK(id=1), maintenance INTEGER NOT NULL DEFAULT 0, message TEXT, updated INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS sessions (day INTEGER NOT NULL, uid TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, uid))',
  'CREATE TABLE IF NOT EXISTS admin_mark (uid TEXT PRIMARY KEY, rev INTEGER NOT NULL DEFAULT 0, old_name TEXT)',
  'CREATE TABLE IF NOT EXISTS player_permissions (uid TEXT PRIMARY KEY, name_allowed INTEGER NOT NULL DEFAULT 0, backup_allowed INTEGER NOT NULL DEFAULT 0, restore_block_until INTEGER NOT NULL DEFAULT 0, backup_block_until INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS player_history (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL)',
  // leaderboard changes made by the admin (one week each, so every Monday starts fresh)
  'CREATE TABLE IF NOT EXISTS lb_admin (wk INTEGER NOT NULL, uid TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, pos INTEGER, PRIMARY KEY (wk, uid))',
  // notifications and greetings shown once inside the game
  'CREATE TABLE IF NOT EXISTS notices (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, msg TEXT NOT NULL, link TEXT, fest TEXT, created INTEGER NOT NULL, expires INTEGER NOT NULL DEFAULT 0)'
];

async function sha(text) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}
const random = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => ABC[x % 32]).join('');
const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('');
const clean = s => String(s || '').replace(/\s+/g, '').toUpperCase();
const cleanName = s => String(s || '').replace(/[\u0000-\u001f]/g, '').slice(0, 20).normalize('NFC');
const isUid = s => /^[0-9a-f]{32}$/.test(s || '');
async function markOf(db, uid) { return db.prepare('SELECT rev,old_name FROM admin_mark WHERE uid=?').bind(uid).first(); }
async function history(db, uid, kind, detail) { await db.prepare('INSERT INTO player_history(uid,kind,detail,created) VALUES (?,?,?,?)').bind(uid,kind,JSON.stringify(detail||{}),Date.now()).run(); }
async function permissions(db, uid) { await db.prepare('INSERT OR IGNORE INTO player_permissions(uid) VALUES (?)').bind(uid).run(); return db.prepare('SELECT * FROM player_permissions WHERE uid=?').bind(uid).first(); }
const isFp = f => Array.isArray(f) && f.length === 5 && f.every(x => typeof x === 'string' && x.length < 14);

function progress(g) {
  const out = {};
  for (const id of GAMES) {
    const o = (g && g[id]) || [0, ''];   // a newly added game starts empty
    if (!Array.isArray(o)) return null;
    const done = o[0] | 0, stars = String(o[1]);
    if (done < 0 || done > MAX_LEVEL || stars.length !== done || !/^[0-3]*$/.test(stars)) return null;
    out[id] = [done, stars];
  }
  return JSON.stringify(out);
}

/* ---------- wrong tries ---------- */
async function lockKeys(ip, subject) {
  const list = [{ key: await sha('ip|' + ip + '|' + subject), max: TRIES }];
  if (subject) list.push({ key: await sha('id|' + subject), max: ID_TRIES });
  return list;
}
async function blockedUntil(db, keys) {
  let until = 0;
  for (const k of keys) {
    const r = await db.prepare('SELECT until_at FROM locks WHERE key=?').bind(k.key).first();
    if (r && r.until_at > Date.now()) until = Math.max(until, r.until_at);
  }
  return until;
}
async function wrong(db, keys) {
  const now = Date.now();
  let left = TRIES, until = 0;
  for (const k of keys) {
    // one atomic statement, so fast repeated requests are all counted
    const r = await db.prepare(
      'INSERT INTO locks (key,fails,until_at,seen) VALUES (?1,1,0,?2) ON CONFLICT(key) DO UPDATE SET ' +
      'fails=CASE WHEN seen<?3 OR (until_at>0 AND until_at<?2) THEN 1 ELSE fails+1 END, ' +
      'until_at=CASE WHEN until_at<?2 THEN 0 ELSE until_at END, seen=?2 RETURNING fails, until_at'
    ).bind(k.key, now, now - BLOCK).first();
    if (r.fails >= k.max) {
      const u = r.until_at || now + BLOCK;
      await db.prepare('UPDATE locks SET until_at=? WHERE key=?').bind(u, k.key).run();
      until = Math.max(until, u);
    }
    left = Math.min(left, Math.max(0, k.max - r.fails));
  }
  return fail(until ? 'blocked' : 'wrong', { until, left: until ? 0 : left });
}

/* ---------- Player ID and name (the server decides) ---------- */
// sync=true: save a new player, or tell the game the saved name. sync=false: change the name (once in 60 days).
const showKey = k => 'RK-' + k.match(/.{1,6}/g).join('-');
async function nameTaken(db, name, uid) {
  return !!await db.prepare('SELECT uid FROM owners WHERE lower(name)=lower(?) AND uid<>?').bind(name, String(uid || '')).first();
}
async function taken(db, name, uid) {
  const list = [], base = max => [...name].slice(0, max).join('').trim();
  const tails = ['1', '7', 'X', '_Pro', '07', '_GG', '99', '786', '2', '3', '4', '5', '6', '8', '9', '10', '11', '12'];
  for (let i = 0; i < 200 && list.length < 5; i++) {
    const t = tails[i] || String(i + 10), n = base(10 - t.length) + t;
    if (!list.includes(n) && !await nameTaken(db, n, uid)) list.push(n);
  }
  return fail('taken', { suggest: list[0] || '', list });
}
async function nameCheck(db, b) {
  const name = cleanName(b.name);
  if (!name) return fail('bad');
  return await nameTaken(db, name, b.uid) ? taken(db, name, b.uid) : reply({ ok: true });
}
// after a restore, the temporary player this phone made before restoring is removed
async function dropTemp(db, tempUid, dk, keep) {
  if (!isUid(tempUid) || tempUid === keep) return;
  if (!await db.prepare('SELECT uid FROM owners WHERE uid=? AND dk=?').bind(tempUid, await sha(String(dk))).first()) return;
  if (await db.prepare('SELECT uid FROM player_control WHERE uid=? AND blocked=1').bind(tempUid).first()) return;
  for (const t of ['board', 'lb_admin', 'codes', 'cloud', 'rkeys', 'akeys', 'player_control', 'player_permissions', 'player_history', 'activity', 'sessions', 'admin_mark', 'owners'])
    await db.prepare('DELETE FROM ' + t + ' WHERE uid=?').bind(tempUid).run();
  await db.prepare('INSERT OR IGNORE INTO dropped_temp (uid) VALUES (?)').bind(tempUid).run();
}
async function player(db, b) {
  const now = Date.now(), name = cleanName(b.name);
  if (!isUid(b.uid) || !isUid(b.dk) || !name) return fail('bad');
  if (await db.prepare('SELECT uid FROM deleted_players WHERE uid=?').bind(b.uid).first()) return fail('deleted');
  if (await db.prepare('SELECT uid FROM dropped_temp WHERE uid=?').bind(b.uid).first()) return fail('dropped');
  const dk = await sha(b.dk);
  if (!await db.prepare('SELECT uid FROM owners WHERE uid=?').bind(b.uid).first() && await nameTaken(db, name, b.uid)) return taken(db, name, b.uid);
  await db.prepare('INSERT OR IGNORE INTO owners (uid,dk,name,name_at,code_at) VALUES (?,?,?,?,0)')
    .bind(b.uid, dk, name, Math.max(0, Math.min(now, +b.nameAt || 0))).run();
  const own = await db.prepare('SELECT * FROM owners WHERE uid=?').bind(b.uid).first();
  if (own.dk !== dk) return fail('owner');
  const ctl = await db.prepare('SELECT blocked,reason FROM player_control WHERE uid=?').bind(b.uid).first();
  if (ctl && ctl.blocked) return fail('blocked', { reason: ctl.reason || 'Access restricted by administrator.' });
  const mark = await markOf(db, b.uid);
  if (b.sync || own.name === name || (mark && mark.old_name === name)) return reply({ ok: true, name: own.name, nameAt: own.name_at });
  if ([...name].length > 10) return fail('long');
  if (await nameTaken(db, name, b.uid)) return taken(db, name, b.uid);
  const perm = await permissions(db,b.uid);
  const allowed = !!perm.name_allowed;
  const r = await db.prepare('UPDATE owners SET name=?1, name_at=?2 WHERE uid=?3 AND dk=?4 AND (name_at<=?5 OR ?6=1)')
    .bind(name, now, b.uid, dk, now - NAME_GAP, allowed ? 1 : 0).run();
  if (!r.meta.changes) return fail('locked', { until: own.name_at + NAME_GAP });
  if (allowed) await db.prepare('UPDATE player_permissions SET name_allowed=0 WHERE uid=?').bind(b.uid).run();
  await history(db,b.uid,'name_change',{oldName:own.name,newName:name,source:'player',device:b.dev,place:b.place});
  return reply({ ok: true, name, nameAt: now });
}

/* ---------- permanent cloud save ---------- */
async function owner(db, b) {
  if (!isUid(b.uid) || !isUid(b.dk)) return null;
  return db.prepare('SELECT * FROM owners WHERE uid=? AND dk=?').bind(b.uid, await sha(b.dk)).first();
}
async function playerBlocked(db, uid) {
  const inBin = await db.prepare('SELECT reason FROM bin WHERE uid=?').bind(uid).first();
  if (inBin && inBin.reason === 'Offline 6 months') await fromBin(db, uid); // the player came back
  else if (inBin) return fail('blocked', { reason: 'This account was removed by the administrator.' });
  const r = await db.prepare('SELECT blocked,reason FROM player_control WHERE uid=?').bind(uid).first();
  return r && r.blocked ? fail('blocked', { reason: r.reason || 'Access restricted by administrator.' }) : null;
}
async function readSave(db, uid) {
  const s = await db.prepare('SELECT * FROM cloud WHERE uid=?').bind(uid).first();
  return s ? { g: JSON.parse(s.g), data: JSON.parse(s.data), adm: s.adm, r: s.r, p: s.p, updated: s.updated } : null;
}
const week = () => 0; // all-time leaderboard; no weekly reset
async function toBoard(db, uid) {
  const own = await db.prepare('SELECT name FROM owners WHERE uid=?').bind(uid).first(), s = await readSave(db, uid);
  const n = id => (s.g[id] || [0])[0];
  const stars = Object.values(s.g).reduce((t, x) => t + [...x[1]].reduce((a, c) => a + +c, 0), 0);
  const row = { name: own.name, power_levels: n('bulb'), color_levels: n('water'), word_levels: n('word'), stars, r: s.r, p: s.p };
  await db.prepare('INSERT OR REPLACE INTO board (wk,uid,row) VALUES (?,?,?)').bind(week(), uid, JSON.stringify(row)).run();
}
// adm = number of admin edits this game has received. An older number gets the admin's data back.
async function save(db, b) {
  if (!await owner(db, b)) return fail('owner');
  const ctl = await db.prepare('SELECT blocked,reason FROM player_control WHERE uid=?').bind(b.uid).first();
  if (ctl && ctl.blocked) return fail('blocked', { reason: ctl.reason || 'Access restricted by administrator.' });
  const g = progress(b.g), data = JSON.stringify(b.data || {});
  if (!g || data.length > MAX_SAVE) return fail('bad');
  const r = await db.prepare(
    'INSERT INTO cloud (uid,g,data,adm,updated) VALUES (?1,?2,?3,0,?4) ON CONFLICT(uid) DO UPDATE SET ' +
    'g=?2, data=?3, updated=?4 WHERE adm<=?5 RETURNING adm, r, p'
  ).bind(b.uid, g, data, Date.now(), b.adm | 0).first();
  if (!r) return fail('admin', { save: await readSave(db, b.uid) });
  await toBoard(db, b.uid);
  return reply({ ok: true, ...r });
}
async function load(db, b) {
  const own = await owner(db, b);
  if (!own) return fail('owner');
  const ctl = await db.prepare('SELECT blocked,reason FROM player_control WHERE uid=?').bind(b.uid).first();
  if (ctl && ctl.blocked) return fail('blocked', { reason: ctl.reason || 'Access restricted by administrator.' });
  return reply({ ok: true, name: own.name, nameAt: own.name_at, save: await readSave(db, own.uid) });
}

/* ---------- leaderboard ---------- */
const RANK_AT = [0, 0, 10, 25, 50, 100, 150, 200, 250, 300, 375, 450];
const PREM_AT = [100, 200, 300, 400, 450];
const step = (list, n) => list.reduce((r, need, i) => n >= need ? i : r, -1);
function score(x) {
  const l = [x.power_levels, x.color_levels, x.word_levels];
  return [x.p ?? step(PREM_AT, Math.min(...l)), x.r ?? step(RANK_AT, Math.max(...l)), l[0] + l[1] + l[2], x.stars];
}
// Sorted by score, removed players left out, then the admin's fixed places put in.
async function ranked(db, wk) {
  const { results } = await db.prepare('SELECT b.uid, b.row, a.hidden, a.pos FROM board b LEFT JOIN lb_admin a ON a.wk=b.wk AND a.uid=b.uid WHERE b.wk=?').bind(wk).all();
  const all = results.map(x => ({ uid: x.uid, hidden: !!x.hidden, pos: x.pos || null, row: JSON.parse(x.row) }))
    .sort((a, b) => { const x = score(a.row), y = score(b.row); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2] || y[3] - x[3]; });
  const list = all.filter(x => !x.hidden && !x.pos);
  for (const p of all.filter(x => !x.hidden && x.pos).sort((a, b) => a.pos - b.pos)) list.splice(p.pos - 1, 0, p);
  return { list, hidden: all.filter(x => x.hidden) };
}
// all-time board is made from every player's saved progress
async function rebuild(db) {
  const wk = week();
  const { results } = await db.prepare('SELECT o.uid, o.name, c.g, c.r, c.p FROM owners o JOIN cloud c ON c.uid=o.uid LEFT JOIN player_control pc ON pc.uid=o.uid WHERE COALESCE(pc.blocked,0)=0 AND o.uid NOT IN (SELECT uid FROM bin)').all();
  const rows = results.map(x => {
    const g = JSON.parse(x.g), n = id => (g[id] || [0])[0];
    const stars = Object.values(g).reduce((t, v) => t + [...v[1]].reduce((a, c) => a + +c, 0), 0);
    return { u: x.uid, row: JSON.stringify({ name: x.name, power_levels: n('bulb'), color_levels: n('water'), word_levels: n('word'), stars, r: x.r, p: x.p }) };
  });
  await db.prepare("INSERT OR REPLACE INTO board (wk,uid,row) SELECT ?1, json_extract(value,'$.u'), json_extract(value,'$.row') FROM json_each(?2)").bind(wk, JSON.stringify(rows)).run();
  await db.prepare('INSERT OR REPLACE INTO lb_state (wk,off) VALUES (?,0)').bind(wk).run();
}
// initialize the all-time board once
async function ensureBoard(db) {
  if (!await db.prepare('SELECT wk FROM lb_state WHERE wk=?').bind(week()).first()) await rebuild(db);
}
async function top(db, wk) {
  await ensureBoard(db);
  const state = await db.prepare('SELECT off FROM lb_all_state WHERE id=1').first();
  if (state && state.off) return reply({ off: true, rows: [] });
  return reply({ off: false, rows: (await ranked(db, 0)).list.slice(0, 20).map(x => x.row) });
}

/* ---------- notifications + greetings ---------- */
const FESTS = ['newyear', 'holi', 'eidfitr', 'eidadha', 'rakhi', 'janmashtami', 'ganesh', 'dussehra', 'diwali', 'christmas'];
const tidy = (v, max) => String(v || '').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim().slice(0, max);
async function liveNotices(db) {
  await db.prepare('DELETE FROM notices WHERE expires>0 AND expires<=?').bind(Date.now()).run();
  const { results } = await db.prepare('SELECT * FROM notices ORDER BY id DESC LIMIT 20').all();
  return results;
}
async function saveNotice(db, n) {
  const kind = n.kind === 'greet' ? 'greet' : 'note';
  const title = tidy(n.title, 60), msg = tidy(n.msg, 400), link = tidy(n.link, 500);
  if (!title || !msg) return 'Title and message are required';
  if (link && !/^https?:\/\/[^\s]+$/i.test(link)) return 'Link must start with https://';
  const fest = kind === 'greet' && FESTS.includes(n.fest) ? n.fest : null;
  const expires = n.auto ? Date.now() + DAY : 0;
  if (n.id) {
    const r = await db.prepare('UPDATE notices SET title=?, msg=?, link=?, fest=?, expires=CASE WHEN ?=0 THEN 0 WHEN expires>0 THEN expires ELSE ? END WHERE id=?')
      .bind(title, msg, link || null, fest, expires, expires, n.id | 0).run();
    return r.meta.changes ? null : 'This item was already deleted';
  }
  await db.prepare('INSERT INTO notices (kind,title,msg,link,fest,created,expires) VALUES (?,?,?,?,?,?,?)')
    .bind(kind, title, msg, link || null, fest, Date.now(), expires).run();
  return null;
}

/* ---------- player presence + access control ---------- */
async function ping(db, b, ip) {
  if (!isUid(b.uid) || !isUid(b.dk)) return fail('bad');
  if (await db.prepare('SELECT uid FROM deleted_players WHERE uid=?').bind(b.uid).first()) return fail('deleted');
  const own = await owner(db, b);
  if (!own) {
    const exists = await db.prepare('SELECT uid FROM owners WHERE uid=?').bind(b.uid).first();
    // a transfer waiting for its last step: the old phone must keep its data until the player confirms
    const waiting = exists && await db.prepare('SELECT k FROM codes WHERE uid=? AND dk_old=? AND status=1 AND created>?').bind(b.uid, await sha(b.dk), Date.now() - DAY).first();
    return exists ? fail(waiting ? 'transfer' : 'owner') : reply({ ok: true, fresh: true });
  }
  const now = Date.now(), day = dayNo(now);
  const prev = await db.prepare('SELECT last_seen FROM player_control WHERE uid=?').bind(b.uid).first();
  const newSession = !prev || !prev.last_seen || now - prev.last_seen > 5 * 60e3 || dayNo(prev.last_seen) !== day;
  await db.prepare('INSERT INTO player_control (uid,blocked,reason,blocked_at,last_seen,first_seen) VALUES (?,0,NULL,NULL,?,?) ON CONFLICT(uid) DO UPDATE SET last_seen=excluded.last_seen, first_seen=COALESCE(player_control.first_seen,excluded.first_seen)').bind(b.uid, now, now).run();
  await db.prepare('INSERT OR IGNORE INTO activity (day,uid) VALUES (?,?)').bind(day, b.uid).run();
  if (newSession) await db.prepare('INSERT INTO sessions (day,uid,n) VALUES (?,?,1) ON CONFLICT(day,uid) DO UPDATE SET n=n+1').bind(day, b.uid).run();
  const blocked = await playerBlocked(db, b.uid); if (blocked) return blocked;
  const cur = await db.prepare('SELECT name,name_at,code_at FROM owners WHERE uid=?').bind(b.uid).first();
  const mark = await markOf(db, b.uid);
  const perm = await permissions(db, b.uid);
  const live = await db.prepare('SELECT k FROM codes WHERE uid=? AND status=0 AND created>(CASE WHEN mode=\'self\' THEN ? ELSE ? END) ORDER BY created DESC LIMIT 1').bind(b.uid, now - SELF_LIFE, now - CODE_LIFE).first();
  // the phone's own lock keys include its IP address, so they are cleared when that phone next calls
  const freed = await db.prepare('DELETE FROM locks WHERE key=? RETURNING key').bind('unlock|' + b.uid).all();
  if (freed.results.length) for (const s of ['', b.uid.slice(0, 12).toUpperCase()]) for (const k of await lockKeys(ip, s)) await db.prepare('DELETE FROM locks WHERE key=?').bind(k.key).run();
  const lost = await db.prepare('UPDATE codes SET status=3 WHERE uid=? AND status IN (1,4,5) AND tc_x<? RETURNING k').bind(b.uid, now).all();
  if (lost.results.length) { await db.prepare('UPDATE owners SET code_at=0 WHERE uid=?').bind(b.uid).run(); cur.code_at = 0; }
  const bk = { unlock: freed.results.length > 0, name: cur.name, nameAt: cur.name_at || 0, codeAt: cur.code_at || 0, backupUntil: perm.backup_block_until || 0, restoreUntil: perm.restore_block_until || 0, allowed: !!perm.backup_allowed, open: live ? live.k : '' };
  return reply({ ok: true, bk, name: cur.name, nameAt: cur.name_at, codeAt: cur.code_at, rev: mark ? mark.rev : 0, save: await readSave(db, b.uid) });
}

/* ---------- global game maintenance ---------- */
async function getMaintenance(db) {
  await db.prepare('INSERT OR IGNORE INTO global_control (id,maintenance,message,updated) VALUES (1,0,?,?)')
    .bind('Game is under maintenance. Please come back after some time.', Date.now()).run();
  const row = await db.prepare('SELECT maintenance,message,updated FROM global_control WHERE id=1').first();
  return { maintenance: !!(row && row.maintenance), message: row && row.message || 'Game is under maintenance. Please come back after some time.', updated: row && row.updated || 0 };
}
async function maintenanceStatus(db) {
  return reply({ ok: true, ...(await getMaintenance(db)) });
}
/* ---------- admin ---------- */
// Set a long secret named ADMIN_KEY in the Worker settings.
// 10 wrong admin keys from one internet address = 15 minute lock.
async function adminGate(db, key, ip, env) {
  const id = await sha('admin|' + ip), now = Date.now();
  const l = await db.prepare('SELECT fails,until_at FROM locks WHERE key=?').bind(id).first();
  if (l && l.until_at > now) return fail('Too many wrong keys. Try again after 15 minutes.');
  if (env.ADMIN_KEY && key === env.ADMIN_KEY) {
    if (l) await db.prepare('DELETE FROM locks WHERE key=?').bind(id).run();
    return null;
  }
  const n = (l && !l.until_at ? l.fails : 0) + 1;
  await db.prepare('INSERT OR REPLACE INTO locks (key,fails,until_at,seen) VALUES (?,?,?,?)').bind(id, n, n >= 10 ? now + 15 * 60e3 : 0, now).run();
  return fail('denied');
}
const parseRow = x => ({ ...x, g: x.g ? JSON.parse(x.g) : null });
const LIST = 'SELECT o.uid, o.name, pc.first_seen, c.g, c.updated, COALESCE(pc.blocked,0) AS blocked, pc.reason, pc.blocked_at, pc.last_seen ' +
  'FROM owners o LEFT JOIN cloud c ON c.uid=o.uid LEFT JOIN player_control pc ON pc.uid=o.uid ';

async function dashboard(db) {
  const now = Date.now(), today = dayNo(now), monday = today - (today + 3) % 7;
  const from = monday - 7 * 7, dayFrom = monday - 9 * 7; // 8 weekly bars, 60+ daily rows
  const stats = await db.prepare(
    'SELECT (SELECT COUNT(*) FROM owners) AS players, ' +
    '(SELECT COUNT(*) FROM player_control WHERE last_seen>?1) AS active, ' +
    '(SELECT COUNT(*) FROM player_control WHERE last_seen>?2) AS day, ' +
    '(SELECT COUNT(*) FROM player_control WHERE blocked=1) AS blocked'
  ).bind(now - 5 * 60e3, now - DAY).first();
  const { results: users } = await db.prepare('SELECT day,COUNT(*) AS users FROM activity WHERE day>=? GROUP BY day').bind(dayFrom).all();
  const { results: ses } = await db.prepare('SELECT day,SUM(n) AS n FROM sessions WHERE day>=? GROUP BY day').bind(dayFrom).all();
  const { results: weeks } = await db.prepare('SELECT (day+3)/7 AS w, COUNT(DISTINCT uid) AS users FROM activity WHERE day>=? GROUP BY w').bind(from).all();
  const u = new Map(users.map(x => [x.day, x.users])), s = new Map(ses.map(x => [x.day, x.n])), w = new Map(weeks.map(x => [x.w, x.users]));
  const days = [];
  for (let d = dayFrom; d <= today; d++) days.push({ day: d, users: u.get(d) || 0, sessions: s.has(d) ? s.get(d) : null });
  const weekly = [];
  for (let m = from; m <= monday; m += 7) weekly.push({ day: m, users: w.get((m + 3) / 7) || 0 });
  return reply({ ok: true, now, today, monday, stats, days, weekly, maintenance: await getMaintenance(db) });
}

async function playerDetail(db, uid) {
  const own = await db.prepare('SELECT uid,name,name_at,code_at FROM owners WHERE uid=?').bind(uid).first();
  if (!own) return fail('player not found');
  const ctl = await db.prepare('SELECT blocked,reason,last_seen FROM player_control WHERE uid=?').bind(uid).first();
  const { results: codes } = await db.prepare('SELECT mode,created,status,k FROM codes WHERE uid=? ORDER BY created DESC LIMIT 100').bind(uid).all();
  const perm=await permissions(db,uid);
  const ak = await db.prepare('SELECT k,created FROM akeys WHERE uid=?').bind(own.uid).first();
  const live = !!ak && Date.now() <= ak.created + RKEY_LIFE;
  const last = await db.prepare("SELECT detail FROM player_history WHERE uid=? AND kind='rkey' ORDER BY created DESC LIMIT 1").bind(own.uid).first();
  const act = last ? JSON.parse(last.detail).action : '';
  const rkeyNote = ak && !live ? 'Expired' : act === 'Used to restore' ? 'Expired (used)' : act === 'Cancelled by admin' ? 'Cancelled' : 'No R key';
  return reply({ ok: true, ...own, rkey: live ? showKey(ak.k) : '', rkeyUntil: live ? ak.created + RKEY_LIFE : 0, rkeyNote, codes, permissions:perm, codeLife: CODE_LIFE, nameGap: NAME_GAP, codeGap: CODE_GAP,
    control: ctl || { blocked: 0, reason: null, last_seen: null }, save: await readSave(db, uid) });
}

async function removePlayer(db, uid) {
  await db.prepare('INSERT OR REPLACE INTO deleted_players(uid,deleted_at) VALUES (?,?)').bind(uid, Date.now()).run();
  for (const t of ['board', 'lb_admin', 'codes', 'cloud', 'rkeys', 'akeys', 'player_control', 'player_permissions', 'player_history', 'activity', 'sessions', 'admin_mark', 'owners'])
    await db.prepare('DELETE FROM ' + t + ' WHERE uid=?').bind(uid).run();
  await db.prepare('DELETE FROM locks WHERE key=?').bind(await sha('id|' + uid.slice(0, 12).toUpperCase())).run();
}

// b.edit = { name, nameAt, codeAt, hints, levels:{bulb..}, stars:{bulb..}, r, p }  (only sent fields change)
async function editPlayer(db, own, e) {
  const now = Date.now(), uid = own.uid;
  const time = v => Number.isFinite(v) ? Math.max(0, Math.min(now, Math.floor(v))) : null; // no future dates
  const name = e.name === undefined ? own.name : cleanName(e.name).trim();
  if (!name) return 'Name cannot be empty';
  let nameAt = time(e.nameAt) ?? own.name_at; const codeAt = time(e.codeAt) ?? own.code_at;
  const renamedNow = name !== own.name; if (renamedNow) nameAt = now;

  let old = await readSave(db, uid);
  if (!old) { old = { g: {}, data: { hint: { left: 3, resetAt: 0 } }, adm: 0, r: null, p: null, updated: now };
    if (e.levels || e.stars || 'r' in e || 'p' in e || 'hints' in e) await db.prepare('INSERT OR IGNORE INTO cloud (uid,g,data,adm,r,p,updated) VALUES (?,?,?,0,NULL,NULL,?)').bind(uid, '{}', JSON.stringify(old.data), now).run(); }
  let cloud = null;
  if (old && (e.levels || e.stars || 'r' in e || 'p' in e || 'hints' in e)) {
    const g = {};
    for (const game of GAMES) {
      const [done, stars] = old.g[game] || [0, ''];
      const want = (e.levels || {})[game];
      const n = Number.isInteger(want) ? Math.max(0, Math.min(MAX_LEVEL, want)) : done;
      const pattern = String((e.stars || {})[game] || '');
      g[game] = [n, /^(321|222|111|333)$/.test(pattern)
        ? Array.from({ length: n }, (_, i) => pattern[i % 3]).join('')
        : stars.slice(0, n).padEnd(n, '1')];
    }
    const num = (v, max) => Number.isInteger(v) && v >= -1 && v <= max ? v : null;
    const data = old.data;
    if (Number.isInteger(e.hints) && data.hint) data.hint.left = Math.max(0, Math.min(9999, e.hints));
    cloud = { g: progress(g), data: JSON.stringify(data), r: 'r' in e ? num(e.r, 11) : old.r, p: 'p' in e ? num(e.p, 4) : old.p };
  }

  await db.prepare('UPDATE owners SET name=?, name_at=?, code_at=? WHERE uid=?').bind(name, nameAt, codeAt, uid).run();
  const renamed = renamedNow;
  if(renamed) await history(db,uid,'name_change',{oldName:own.name,newName:name,source:'admin'});
  await db.prepare('INSERT INTO admin_mark (uid,rev,old_name) VALUES (?1,1,?2) ON CONFLICT(uid) DO UPDATE SET rev=rev+1, old_name=COALESCE(?2,old_name)')
    .bind(uid, renamed ? own.name : null).run();
  // a code made before the change would bring the old name or date back
  if (renamed || nameAt !== own.name_at) await db.prepare('UPDATE codes SET status=3 WHERE uid=? AND status=0').bind(uid).run();
  if (cloud) {
    await db.prepare('UPDATE cloud SET g=?, data=?, r=?, p=?, adm=adm+1, updated=? WHERE uid=?')
      .bind(cloud.g, cloud.data, cloud.r, cloud.p, now, uid).run();
    await toBoard(db, uid);
  }
  if (renamed) { // leaderboard rows (this week and older) show the new name
    const { results } = await db.prepare('SELECT wk,row FROM board WHERE uid=?').bind(uid).all();
    for (const x of results)
      await db.prepare('UPDATE board SET row=? WHERE wk=? AND uid=?').bind(JSON.stringify({ ...JSON.parse(x.row), name }), x.wk, uid).run();
  }
  return null;
}

/* ---------- recycle bin: data stays for 30 days, the player is locked out meanwhile ---------- */
const BIN_LIFE = 30 * DAY, IDLE_LIFE = 182 * DAY;
let purged = 0;
async function toBin(db, uid, reason) {
  await db.prepare('INSERT OR IGNORE INTO bin (uid,name,deleted_at,reason) SELECT uid,name,?,? FROM owners WHERE uid=?').bind(Date.now(), reason, uid).run();
  await db.prepare('DELETE FROM board WHERE uid=?').bind(uid).run();
}
async function fromBin(db, uid) {
  await db.prepare('DELETE FROM bin WHERE uid=?').bind(uid).run();
  await db.prepare('UPDATE player_control SET last_seen=? WHERE uid=?').bind(Date.now(), uid).run();
  await toBoard(db, uid);
}
async function purge(db) {
  if (Date.now() - purged < 36e5) return;
  purged = Date.now();
  const old = (await db.prepare('SELECT uid FROM bin WHERE deleted_at<? LIMIT 50').bind(purged - BIN_LIFE).all()).results;
  for (const p of old) { await removePlayer(db, p.uid); await db.prepare('DELETE FROM bin WHERE uid=?').bind(p.uid).run(); }
  const idle = (await db.prepare('SELECT uid FROM player_control WHERE last_seen<? AND uid NOT IN (SELECT uid FROM bin) LIMIT 50').bind(purged - IDLE_LIFE).all()).results;
  for (const p of idle) await toBin(db, p.uid, 'Offline 6 months');
}
async function graphs(db) {
  const { results } = await db.prepare('SELECT c.g, pc.first_seen FROM owners o LEFT JOIN cloud c ON c.uid=o.uid LEFT JOIN player_control pc ON pc.uid=o.uid WHERE o.uid NOT IN (SELECT uid FROM bin)').all();
  const games = GAMES.map(id => ({ id, players: 0, levels: 0, stars: 0, best: 0, bands: [0, 0, 0, 0, 0] }));
  const today = dayNo(Date.now()), joined = Array.from({ length: 14 }, (_, i) => ({ day: today - 13 + i, n: 0 }));
  for (const x of results) {
    const g = x.g ? JSON.parse(x.g) : {};
    for (const s of games) {
      const [done, stars] = g[s.id] || [0, ''];
      if (!done) continue;
      s.players++; s.levels += done; s.best = Math.max(s.best, done);
      s.stars += [...stars].reduce((t, c) => t + +c, 0);
      s.bands[done <= 10 ? 0 : done <= 50 ? 1 : done <= 100 ? 2 : done <= 500 ? 3 : 4]++;
    }
    const d = x.first_seen ? joined.find(j => j.day === dayNo(x.first_seen)) : null;
    if (d) d.n++;
  }
  const { results: act } = await db.prepare('SELECT day, COUNT(*) AS n FROM activity WHERE day>=? GROUP BY day').bind(today - 13).all();
  const m = new Map(act.map(x => [x.day, x.n]));
  return reply({ ok: true, total: results.length, games, joined, active: joined.map(j => ({ day: j.day, n: m.get(j.day) || 0 })) });
}
async function admin(db, b, ip, env) {
  const denied = await adminGate(db, b.key, ip, env);
  if (denied) return denied;
  await purge(db);
  if (b.bin) {
    const id = String(b.uid || '');
    const inBin = await db.prepare('SELECT uid FROM bin WHERE uid=?').bind(id).first();
    if (inBin && b.bin === 'restore') await fromBin(db, id);
    if (inBin && b.bin === 'erase') { await removePlayer(db, id); await db.prepare('DELETE FROM bin WHERE uid=?').bind(id).run(); }
    return reply({ ok: true, items: (await db.prepare('SELECT b.uid,b.name,b.deleted_at,b.reason,c.g FROM bin b LEFT JOIN cloud c ON c.uid=b.uid ORDER BY b.deleted_at DESC LIMIT 500').all()).results, life: BIN_LIFE });
  }
  const res = await adminMain(db, b, ip, env), data = await res.clone().json().catch(() => null);
  if (!data) return res;
  const gone = new Set((await db.prepare('SELECT uid FROM bin').all()).results.map(x => x.uid));
  if (!gone.size) return res;
  for (const k in data) if (Array.isArray(data[k])) data[k] = data[k].filter(x => !(x && gone.has(x.uid)));
  return reply(data, res.status);
}
// full story of each backup code: which phones, which profile names, how long, and how it ended
async function restoreInfo(db, own, kind, list, since) {
  const at = t => new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const ev = (await db.prepare("SELECT kind,detail,created FROM player_history WHERE uid=? AND kind IN ('backup','restore','restore_try') AND created>=? ORDER BY created").bind(own.uid, since - DAY).all()).results.map(e => ({ kind: e.kind, at: e.created, d: JSON.parse(e.detail || '{}') }));
  if (kind === 'restore') for (const t of ev.filter(e => e.kind === 'restore_try'))
    if (t.at >= since && !ev.some(e => e.kind === 'restore' && e.d.backupId === t.d.codeId)) list.push({ kind: 'restore', created: t.at, detail: { backupId: t.d.codeId, incomplete: true } });
  for (const h of list) {
    const d = h.detail, id = d.codeId || d.backupId;
    if (!id) continue;
    const find = (k, key) => ev.filter(e => e.kind === k && e.d[key] === id).pop();
    const made = find('backup', 'codeId'), tried = find('restore_try', 'codeId'), fin = find('restore', 'backupId');
    const c = await db.prepare('SELECT mode,status,created,tc_x FROM codes WHERE k=?').bind(id).first();
    const open = c && [1, 4, 5].includes(c.status) && Date.now() <= c.tc_x;
    const state = fin ? 'Complete' : tried ? (open ? 'In progress' : 'Incomplete (cancelled or expired)')
      : c && c.status === 3 ? 'Cancelled, not used' : c && c.status === 0 && Date.now() <= c.created + lifeOf(c.mode) ? 'Active, not used yet' : 'Expired, not used';
    const id12 = pid(own.uid), na = 'Not saved';
    const info = ['Restore status: ' + state,
      '— Backup account —',
      'ID: ' + id12,
      'Name: ' + ((made && made.d.name) || (tried && tried.d.name) || own.name),
      'Device: ' + ((made && made.d.device) || na),
      'City / State / PIN / Country: ' + ((made && made.d.place) || na),
      'Backup time: ' + (made ? at(made.at) : c ? at(c.created) : na)];
    if (tried) info.push('— Restore account —',
      'ID before restore: ' + (tried.d.tempId || 'No account / not saved'),
      'Name before restore: ' + (tried.d.tempName || na),
      'ID after restore: ' + (fin ? id12 : 'Not completed'),
      'Device: ' + (tried.d.device || na),
      'City / State / PIN / Country: ' + (tried.d.place || na),
      'Restore started: ' + at(tried.at));
    if (fin) {
      info.push('Restore completed: ' + at(fin.at));
      if (tried) info.push('Time taken: ' + Math.round((fin.at - tried.at) / 1000) + ' sec');
      if (fin.d.oldDevice) info.push('Old phone confirmed: ' + fin.d.oldDevice, 'Old phone location: ' + (fin.d.oldPlace || na));
    }
    d.info = info;
  }
  list.sort((a, b) => b.created - a.created);
}
async function adminMain(db, b, ip, env) {
  const denied = await adminGate(db, b.key, ip, env);
  if (denied) return denied;
  if (typeof b.maintenance === 'boolean') {
    const message = String(b.message || MSG).replace(/[\u0000-\u001f]/g, '').slice(0, 180) || MSG;
    await db.prepare('INSERT INTO global_control (id,maintenance,message,updated) VALUES (1,?,?,?) ON CONFLICT(id) DO UPDATE SET maintenance=excluded.maintenance,message=excluded.message,updated=excluded.updated')
      .bind(b.maintenance ? 1 : 0, message, Date.now()).run();
    return reply({ ok: true, ...(await getMaintenance(db)) });
  }
  if (b.dashboard) return dashboard(db);
  if (b.graphs) return graphs(db);
  if (b.lb !== undefined) {
    const wk = 0;
    await ensureBoard(db);
    if (b.act && b.act.type === 'save') {
      const changes = Array.isArray(b.act.changes) ? b.act.changes.slice(0, 500) : [];
      for (const a of changes) {
        if (!a || !isUid(a.uid)) continue;
        if (a.type === 'remove') await db.prepare('INSERT INTO lb_admin (wk,uid,hidden,pos) VALUES (0,?,1,NULL) ON CONFLICT(wk,uid) DO UPDATE SET hidden=1,pos=NULL').bind(a.uid).run();
        else if (a.type === 'delete') { await db.prepare('DELETE FROM board WHERE wk=0 AND uid=?').bind(a.uid).run(); await db.prepare('DELETE FROM lb_admin WHERE wk=0 AND uid=?').bind(a.uid).run(); }
        else if (a.type === 'pin' && Number.isInteger(a.pos) && a.pos >= 1 && a.pos <= 20) {
          await db.prepare('UPDATE lb_admin SET pos=NULL WHERE wk=0 AND pos=?').bind(a.pos).run();
          await db.prepare('INSERT INTO lb_admin (wk,uid,hidden,pos) VALUES (0,?,0,?) ON CONFLICT(wk,uid) DO UPDATE SET hidden=0,pos=excluded.pos').bind(a.uid,a.pos).run();
        } else if (a.type === 'auto') await db.prepare('DELETE FROM lb_admin WHERE wk=0 AND uid=?').bind(a.uid).run();
      }
      if (typeof b.act.off === 'boolean') await db.prepare('INSERT INTO lb_all_state (id,off) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET off=excluded.off').bind(b.act.off?1:0).run();
    }
    const r = await ranked(db, wk), state = await db.prepare('SELECT off FROM lb_all_state WHERE id=1').first();
    return reply({ ok: true, off: !!(state && state.off), list: r.list.slice(0, 500), hidden: r.hidden });
  }
  if (b.notes || b.noteSave || b.noteDelete) {
    if (b.noteSave) { const error = await saveNotice(db, b.noteSave); if (error) return fail(error); }
    if (b.noteDelete) await db.prepare('DELETE FROM notices WHERE id=?').bind(b.noteDelete | 0).run();
    return reply({ ok: true, notes: await liveNotices(db) });
  }
  if (b.blockedList) {
    const { results } = await db.prepare(LIST + 'WHERE pc.blocked=1 ORDER BY pc.blocked_at DESC LIMIT 500').all();
    return reply({ ok: true, players: results.map(parseRow) });
  }
  if (b.activeList) {
    const { results } = await db.prepare(LIST + 'WHERE pc.last_seen>=? ORDER BY pc.last_seen DESC LIMIT 500').bind(Date.now() - 5 * 60e3).all();
    return reply({ ok: true, players: results.map(parseRow) });
  }
  if (b.list) {
    const q = String(b.q || '').trim().toLowerCase().slice(0, 40);
    const hexQ = q.replace(/^pm-?/, '').replace(/-/g, '');
    const { results } = await db.prepare(LIST +
      "WHERE ?1='' OR instr(lower(o.name),?1)>0 OR instr(o.uid,?2)>0 ORDER BY CASE WHEN ?4=1 THEN COALESCE(pc.last_seen,c.updated,0) ELSE o.rowid END DESC LIMIT 51 OFFSET ?3"
    ).bind(q, /^[0-9a-f]+$/.test(hexQ) ? hexQ : '-', Math.max(0, b.from | 0), b.sort === 'active' ? 1 : 0).all();
    return reply({ ok: true, today: dayNo(Date.now()), more: results.length > 50, players: results.slice(0, 50).map(parseRow) });
  }
  if (b.find !== undefined) { // terminal: exact Game ID, or exact name (never a part of a name)
    const q = String(b.find).trim();
    const id = clean(q).replace(/^PM-?/, '').replace(/-/g, '').toLowerCase();
    const { results } = /^[0-9a-f]{12,32}$/.test(id)
      ? await db.prepare('SELECT uid,name FROM owners WHERE uid LIKE ? LIMIT 20').bind(id + '%').all()
      : await db.prepare('SELECT uid,name FROM owners WHERE lower(name)=lower(?) LIMIT 20').bind(q).all();
    return reply({ ok: true, players: results });
  }
  const id = clean(b.id).replace(/^PM/, '').replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{12,32}$/.test(id)) return fail('bad id');
  const own = await db.prepare('SELECT uid, name, name_at, code_at FROM owners WHERE uid LIKE ?').bind(id + '%').first();
  if (!own) return fail('player not found');
  if (b.history) {
    const kind=['name_change','backup','restore','backup_restore','block','unblock','permission','codes_cancelled','codes','rkey'].includes(b.history.kind)?b.history.kind:null;
    const days=[30,90,180,365].includes(Number(b.history.days))?Number(b.history.days):90;
    const since=Date.now()-days*DAY;
    if(kind==='codes'){const all=await db.prepare('SELECT k,mode,created,status FROM codes WHERE uid=? AND created>=? ORDER BY created DESC LIMIT 1000').bind(own.uid,since).all();return reply({ok:true,codes:all.results,codeLife:CODE_LIFE,days});}
    const sql='SELECT id,kind,detail,created FROM player_history WHERE uid=? AND created>=?'+(kind==='backup_restore'?" AND kind IN ('backup','restore')":kind?' AND kind=?':'')+' ORDER BY created DESC LIMIT 1000';
    const rows=kind==='backup_restore'?await db.prepare(sql).bind(own.uid,since).all():kind?await db.prepare(sql).bind(own.uid,since,kind).all():await db.prepare(sql).bind(own.uid,since).all();
    let list=rows.results.map(x=>({...x,detail:JSON.parse(x.detail||'{}')}));
    if(kind==='backup'){
      // every code in the codes table is shown, even one that has no history entry
      list=(await db.prepare('SELECT k,mode,created FROM codes WHERE uid=? AND created>=? ORDER BY created DESC LIMIT 1000').bind(own.uid,since).all()).results.map(c=>({kind:'backup',created:c.created,detail:{mode:c.mode,created:c.created,expires:c.created+lifeOf(c.mode),codeId:c.k}}));
      const ev=(await db.prepare("SELECT kind,detail,created FROM player_history WHERE uid=? AND kind IN ('restore','codes_cancelled') AND created>=? ORDER BY created").bind(own.uid,since).all()).results;
      for(const h of list){const d=h.detail,used=ev.find(e=>e.kind==='restore'&&JSON.parse(e.detail||'{}').backupId===d.codeId),cut=ev.find(e=>e.kind==='codes_cancelled'&&e.created>=h.created&&e.created<=d.expires&&[undefined,d.codeId].includes(JSON.parse(e.detail||'{}').codeId));
        const c=await db.prepare('SELECT status FROM codes WHERE k=?').bind(d.codeId||'').first();
        if(used){d.result='Used for restore';d.usedAt=used.created;d.usedOn=JSON.parse(used.detail).deviceType}
        else if(cut&&c&&c.status===3){d.result='Cancelled by admin';d.cancelledAt=cut.created}
        else d.result=c&&c.status===0&&Date.now()<=d.expires?'Active, not used yet':'Expired, not used';}
    }
    if(kind==='backup'||kind==='restore') await restoreInfo(db, own, kind, list, since);
    if(kind==='rkey'){const ev=(await db.prepare("SELECT detail,created FROM player_history WHERE uid=? AND kind='rkey' ORDER BY created").bind(own.uid).all()).results;
      for(const h of list){if(h.detail.action!=='Created by admin')continue;const end=h.created+RKEY_LIFE,next=ev.find(e=>e.created>=h.created&&JSON.parse(e.detail).action!=='Created by admin'&&e.created<=end),newer=ev.find(e=>e.created>h.created&&e.created<=end&&JSON.parse(e.detail).action==='Created by admin'),act=next&&(!newer||next.created<newer.created)?JSON.parse(next.detail).action:'';
        h.detail.status=act==='Used to restore'?'Expired (used)':act?'Cancelled':newer?'Replaced by new key':Date.now()<=end?'Active':'Expired';}}
    const live=kind==='rkey'?await db.prepare('SELECT k FROM akeys WHERE uid=? AND created>=?').bind(own.uid,Date.now()-RKEY_LIFE).first():null;
    return reply({ok:true,history:list,days,active:live?showKey(live.k):''});
  }
  if (b.permission) {
    const p=b.permission, now=Date.now(); await permissions(db,own.uid);
    if(p.action==='allow_name') { await db.prepare('UPDATE player_permissions SET name_allowed=1 WHERE uid=?').bind(own.uid).run(); await history(db,own.uid,'permission',{action:'allow_name',at:now}); }
    else if(p.action==='allow_backup') { await db.prepare('UPDATE player_permissions SET backup_allowed=1,backup_block_until=0 WHERE uid=?').bind(own.uid).run(); await db.prepare('UPDATE owners SET code_at=0 WHERE uid=?').bind(own.uid).run(); await history(db,own.uid,'permission',{action:'allow_backup',at:now}); }
    else if(p.action==='block_backup') { const until=now+BLOCK; await db.prepare('UPDATE player_permissions SET backup_allowed=0,backup_block_until=? WHERE uid=?').bind(until,own.uid).run(); await history(db,own.uid,'permission',{action:'block_backup',until}); }
    else if(p.action==='allow_restore') { await db.prepare('UPDATE player_permissions SET restore_block_until=0 WHERE uid=?').bind(own.uid).run(); await history(db,own.uid,'permission',{action:'allow_restore',at:now}); }
    else if(p.action==='block_restore') { const until=now+BLOCK; await db.prepare('UPDATE player_permissions SET restore_block_until=? WHERE uid=?').bind(until,own.uid).run(); await history(db,own.uid,'permission',{action:'block_restore',until}); }
    else return fail('bad permission');
    if(p.action==='allow_restore'){ // also lifts the "too many wrong codes" lock
      await db.prepare('DELETE FROM locks WHERE key=?').bind(await sha('id|'+own.uid.slice(0,12).toUpperCase())).run();
      await db.prepare('INSERT OR REPLACE INTO locks (key,fails,until_at,seen) VALUES (?,0,0,?)').bind('unlock|'+own.uid,now).run(); }
    if(['allow_name','allow_backup','allow_restore'].includes(p.action)) await db.prepare('UPDATE owners SET name_at=0 WHERE uid=?').bind(own.uid).run();
    return playerDetail(db,own.uid);
  }
  if (b.delete === true) { await toBin(db, own.uid, 'Deleted by admin'); return reply({ ok: true, deleted: true }); }
  if (typeof b.block === 'boolean') {
    const reason = String(b.reason || '').replace(/[\u0000-\u001f]/g, '').slice(0, 180) || 'Access restricted by administrator.';
    await db.prepare('INSERT INTO player_control(uid,blocked,reason,blocked_at,last_seen) VALUES (?,?,?,?,NULL) ON CONFLICT(uid) DO UPDATE SET blocked=excluded.blocked,reason=excluded.reason,blocked_at=excluded.blocked_at')
      .bind(own.uid, b.block ? 1 : 0, b.block ? reason : null, b.block ? Date.now() : null).run();
    await history(db,own.uid,b.block?'block':'unblock',{reason:b.block?reason:null,at:Date.now()});
  }
  if (/^[0-9a-f]{16}$/.test(b.cancelCode || '')) { const one = await db.prepare('UPDATE codes SET status=3 WHERE uid=? AND k=? AND status=0 RETURNING k').bind(own.uid, b.cancelCode).all(); if (one.results.length) await history(db,own.uid,'codes_cancelled',{count:1,codeId:b.cancelCode,at:Date.now()}); }
  if (b.rkey === 'new') await db.prepare('INSERT OR REPLACE INTO akeys (uid,k,created) VALUES (?,?,?)').bind(own.uid, random(24), Date.now()).run();
  if (b.rkey === 'new' || b.rkey === 'cancel') await history(db,own.uid,'rkey',{action:b.rkey === 'new' ? 'Created by admin' : 'Cancelled by admin',name:own.name,at:Date.now()});
  if (b.rkey === 'cancel') await db.prepare('DELETE FROM akeys WHERE uid=?').bind(own.uid).run();
  if (b.cancelCodes === true) { const cancelled = await db.prepare('UPDATE codes SET status=3 WHERE uid=? AND status=0 RETURNING k').bind(own.uid).all(); if (cancelled.results.length) await history(db,own.uid,'codes_cancelled',{count:cancelled.results.length,at:Date.now()}); }
  if (b.edit) { const error = await editPlayer(db, own, b.edit); if (error) return fail(error); }
  return playerDetail(db, own.uid);
}

/* ---------- script for the game: <script src="https://YOUR-WORKER/notice.js"></script> ---------- */
const CLIENT = String.raw`(function () {
  if (window.PMNotice) return;
  var me = document.currentScript, base = new URL(me.src, location.href).origin, preview = me.hasAttribute('data-preview');
  var KEY = 'pm_seen_notices', memory = [], queue = [], open = false, shownHost = null, shownId = 0, join = Date.now();
  try { join = +localStorage.getItem('pm_notice_join') || join; localStorage.setItem('pm_notice_join', join); } catch (e) {}
  setInterval(function () {
    if (!shownHost || document.hidden) return;
    fetch(base + '/notices?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (x) {
      if (x.ok && shownHost && !x.notices.some(function (n) { return n.id === shownId; })) { shownHost.remove(); shownHost = null; open = false; }
    }).catch(function () {});
  }, 10000);
  var F = { newyear: ['#1b2a6b', '#7b2ff7', '🎆'], holi: ['#c2187a', '#f7971e', '🎨'], eidfitr: ['#064e3b', '#0f9b76', '🌙'], eidadha: ['#0b3d2e', '#8a6d1d', '🕌'], rakhi: ['#8e1c4a', '#e0699a', '🎁'], janmashtami: ['#0c2d73', '#0e8fb0', '🦚'], ganesh: ['#8a2b06', '#e8820c', '🌺'], dussehra: ['#6d1111', '#d35400', '🏹'], diwali: ['#3b0d5c', '#b45309', '🪔'], christmas: ['#0f4d2a', '#a31621', '🎄'] };
  function seen() { try { return JSON.parse(localStorage.getItem(KEY)) || memory; } catch (e) { return memory; } }
  function mark(id) { var s = seen().concat(id).slice(-200); memory = s; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  function add(tag, cls, text, to) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; to.appendChild(e); return e; }
  var CSS = '.bg{position:fixed;inset:0;z-index:2147483647;background:rgba(2,6,16,.72);display:flex;justify-content:center;align-items:flex-start;padding:calc(env(safe-area-inset-top,0px) + 24px) 16px 16px;overflow:auto;font-family:system-ui,Roboto,sans-serif}' +
    '.box{position:relative;width:100%;max-width:360px;margin:0;border-radius:24px;padding:24px 20px 18px;text-align:center;color:#fff;background:linear-gradient(160deg,var(--a),var(--b));border:2px solid #f5cf6b;box-shadow:0 24px 60px rgba(0,0,0,.6);animation:in .45s cubic-bezier(.2,.9,.3,1.2)}' +
    '.note{margin-top:0;border-color:#14e0e0;background:linear-gradient(180deg,#13213d,#0a1222)}' +
    '.crown{display:inline-block;font-size:.8rem;font-weight:700;color:#3a2500;background:linear-gradient(90deg,#ffe7a0,#f0b93a);border-radius:20px;padding:4px 14px}' +
    '.ico{font-size:3.4rem;line-height:1.2;margin-top:8px}h2{margin:8px 0;font-size:1.5rem;overflow-wrap:anywhere}p{margin:0 0 16px;line-height:1.5;white-space:pre-line;overflow-wrap:anywhere;color:#eef2ff}' +
    'a,button{display:block;box-sizing:border-box;width:100%;border:0;border-radius:30px;padding:13px;margin-top:8px;font:700 1rem system-ui,sans-serif;text-align:center;text-decoration:none;cursor:pointer}' +
    'a{background:#ffd566;color:#2b1c00}button{background:rgba(255,255,255,.16);color:#fff}' +
    '@keyframes in{from{transform:translateY(-70vh);opacity:0}to{transform:none;opacity:1}}@media(prefers-reduced-motion:reduce){.box{animation:none}}';
  function show(n, done) {
    var host = document.createElement('div'), root = host.attachShadow({ mode: 'open' }), greet = n.kind === 'greet', f = F[n.fest] || ['#13213d', '#0a1222', '🔔'];
    ['click', 'touchstart', 'touchend', 'touchmove', 'pointerdown', 'pointerup', 'mousedown', 'mouseup'].forEach(function (t) { host.addEventListener(t, function (e) { e.stopPropagation(); }); });
    add('style', '', CSS, root);
    var box = add('div', greet ? 'box' : 'box note', '', add('div', 'bg', '', root));
    box.setAttribute('role', 'dialog'); box.style.setProperty('--a', f[0]); box.style.setProperty('--b', f[1]);
    if (greet) add('span', 'crown', '👑 Premium Greeting', box);
    add('div', 'ico', f[2], box); add('h2', '', n.title, box); add('p', '', n.msg, box);
    if (n.link && /^https?:\/\//i.test(n.link)) { var a = add('a', '', 'Click here', box); a.href = n.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.addEventListener('click',function(e){e.stopPropagation();}); }
    var b = add('button', '', greet ? 'Thank you' : 'Close', box);
    shownHost = host; shownId = n.id;
    b.onclick = function () { shownHost = null; host.remove(); if (done) done(); };
    document.body.appendChild(host);
  }
  function next() { if (open || !queue.length) return; open = true; var n = queue.shift(); mark(n.id); show(n, function () { open = false; next(); }); }
  function busy() { var g = document.getElementById('game'); return !!document.getElementById('boot') || !!(g && !g.hidden); }
  setInterval(function () { if (!preview && !document.hidden && !open && !busy()) check(); }, 15000);
  function check() {
    if (!preview && (busy() || open)) return;
    fetch(base + '/notices?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (x) {
      if (!x.ok) return;
      var s = seen();
      queue = x.notices.filter(function (n) { return s.indexOf(n.id) < 0 && !(n.created < join); }).slice(0, 1);
      next();
    }).catch(function () {});
  }
  window.PMNotice = { preview: show };
  if (preview) return;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check); else check();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
})();`;

const PAGE = String.raw`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#050b16"><title>Game Admin</title>
<style>
:root{color-scheme:dark;--cy:#14e0e0;--ink:#f4f8ff;--mute:#9aa6c8;--line:rgba(120,150,220,.22);--card:linear-gradient(180deg,#0d1628,#09111f)}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}[hidden]{display:none!important}
body{margin:0;min-height:100vh;background:#050b16;color:var(--ink);font:15px/1.4 system-ui,Roboto,sans-serif}
main{max-width:520px;margin:auto;padding:14px 12px 40px}body.loginMode{min-height:100svh;display:flex;align-items:center;justify-content:center}body.loginMode main{width:100%;margin:auto}
button,input,select{font:inherit;color:inherit;border:1.5px solid var(--line);border-radius:14px;background:#0b1424;padding:12px}
input,select{width:100%}button{cursor:pointer;font-weight:700}button:disabled{opacity:.5}
:focus-visible{outline:2px solid var(--cy)}label{display:block;color:var(--mute);font-size:.85rem;margin-top:10px}label input,label select{margin-top:4px;color:var(--ink)}
header{display:flex;align-items:center;gap:10px;padding-bottom:12px;border-bottom:2px solid var(--cy);box-shadow:0 10px 18px -14px var(--cy);margin-bottom:14px}
header>div{flex:1;min-width:0}header b{display:block;font-size:1.4rem;line-height:1.15}header small{color:var(--mute)}header small:before{content:"";display:inline-block;width:9px;height:9px;border-radius:9px;background:#22d36b;margin-right:6px}
.icon{width:52px;height:52px;padding:0;border-color:#177f8a;font-size:1.5rem}
#termBtn{background:linear-gradient(180deg,#0f8f93,#0a5f68);border-color:var(--cy)}
.card{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:14px;margin-top:12px}
.head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}.head h2{margin:0;font-size:1.15rem}
.head button,.head select{width:auto;padding:7px 12px;border-radius:30px;font-size:.85rem}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.tiles button{padding:14px 4px;border-radius:18px;font-size:.9rem}.tiles i{display:block;font-style:normal;font-size:1.8rem}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px}
.stats div{border-radius:18px;padding:12px 4px;text-align:center;border:1.5px solid var(--c);background:linear-gradient(180deg,transparent 30%,color-mix(in srgb,var(--c) 45%,transparent));color:#cfd8f5;font-size:.75rem}
.stats i{display:block;font-style:normal;font-size:1.5rem;color:var(--c)}.stats b{display:block;font-size:1.8rem;color:#fff}
#global{display:flex;align-items:center;gap:12px}#global div{flex:1}#global small{display:block;color:var(--mute)}
#mtBtn{min-width:86px;border-radius:30px;color:#04140d;border:0;background:#2fe38f}#mtBtn.off{background:#ff5d73;color:#fff}
svg{display:block;width:100%;height:auto}svg text{fill:#dfe6fb;font:12px system-ui,sans-serif}
.legend{font-size:.8rem;color:var(--mute);white-space:nowrap}tr.liveCode td{background:#0d4a2c;color:#5dffa6;font-weight:800}#rkeyText{overflow-wrap:anywhere;user-select:all}.liveKey{border-color:#2fe38f!important;background:#0d4a2c!important;overflow-wrap:anywhere}p.legend{white-space:normal;overflow-wrap:anywhere;line-height:1.5}.legend i{display:inline-block;width:10px;height:10px;border-radius:10px;margin:0 4px 0 10px}
.wrap{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:.82rem;text-align:center}th{color:var(--mute);background:#111c33}th,td{padding:7px 4px;white-space:nowrap}td:first-child,th:first-child{text-align:left}
.up{color:#2fe38f}.down{color:#ff5d73}
.row{display:flex;width:100%;justify-content:space-between;align-items:center;gap:10px;text-align:left;margin-top:8px}.row span{min-width:0}.row b,.row small{display:block;overflow-wrap:anywhere}.row small{color:var(--mute);font-weight:400}.row em{font-style:normal;color:var(--cy);white-space:nowrap}
.two{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}.wide{width:100%;margin-top:10px}
.go{background:linear-gradient(180deg,#19e6e0,#0a9fae);color:#021518;border:0}.red{background:#3d1622;border-color:#c2415c}
dl{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:8px 0 0}dt{color:var(--mute)}dd{margin:0;text-align:right;overflow-wrap:anywhere}
#shade{position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:5}
nav{position:fixed;inset:0 auto 0 0;width:min(78vw,300px);background:#0a1222;border-right:2px solid var(--cy);z-index:6;padding:20px 14px;overflow:auto}
nav button{display:block;width:100%;text-align:left;margin-top:10px}
.modalShade{position:fixed;inset:0;z-index:20;background:rgba(0,0,0,.72);display:flex;align-items:flex-start;justify-content:center;padding:calc(env(safe-area-inset-top,0px) + 14px) 12px 18px;overflow:auto}.modal{width:100%;max-width:520px;margin:0;border:1px solid #2b7180;border-radius:22px;background:linear-gradient(160deg,#14243a,#081321);box-shadow:0 22px 70px #000b;padding:16px;animation:pop .25s ease-out}.modal h2{margin:2px 0 8px}.modal p{white-space:pre-line}.modal .acts button{min-width:42%}.historyItem{border:1px solid var(--line);background:#0b1728;border-radius:8px;padding:14px;margin:10px 0}.historyItem b{font-size:1rem}.historyItem div{padding:4px 0;border-bottom:1px solid rgba(120,150,220,.12)}.historyItem div:last-child{border-bottom:0}.historyActions button{border-radius:8px!important;min-height:42px}.historyItem b{display:block}.historyItem small{color:var(--mute)}.acts button.active{border-color:var(--cy);background:#123b49;color:#fff}@keyframes pop{from{transform:translateY(-24px);opacity:0}to{transform:none;opacity:1}}#codes td button{width:100%;margin-top:6px;padding:7px 2px;font-size:.75rem}#printCopy{display:none}#printCopy button{display:none!important}table{width:100%;min-width:0!important;table-layout:fixed}th,td{white-space:normal!important;overflow-wrap:anywhere;padding-left:3px!important;padding-right:3px!important}table{font-size:.8rem}#codes th:first-child{width:46%}#codes th:last-child{width:24%}@media print{html,body{background:#fff!important;color:#111!important;height:auto!important}body>*:not(#printCopy){display:none!important}#printCopy{display:block!important;padding:12px}#printCopy *{color:#111!important;background:#fff!important;overflow-wrap:anywhere}#printCopy .historyItem{border:1px solid #bbb;break-inside:avoid}}
#msg{position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 10px);bottom:auto;margin:auto;max-width:480px;background:#10304a;border:1px solid var(--cy);border-radius:12px;padding:12px;text-align:center;z-index:30;box-shadow:0 12px 32px #0009;animation:pop .22s ease-out}
#term{position:fixed;inset:0;background:#020806;z-index:7;display:flex;flex-direction:column;padding:12px;font:13px/1.5 ui-monospace,Menlo,monospace}
#out{flex:1;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;color:#7dffb0;margin:10px 0}
#cmd{display:flex;gap:8px}#cmd input{font-family:inherit}
textarea{width:100%;font:inherit;color:var(--ink);border:1.5px solid var(--line);border-radius:14px;background:#0b1424;padding:12px;min-height:96px;resize:vertical;margin-top:4px}
.acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.acts button,.acts select{width:auto;flex:1;padding:9px 8px;font-size:.85rem;border-radius:30px}
.lb1{border-color:#f5cf6b;box-shadow:0 0 18px -6px #f5cf6b}
.check{display:flex;align-items:center;gap:10px;margin-top:14px;color:var(--ink)}.check input{width:22px;height:22px;margin:0}
.tag{display:inline-block;background:#2fe38f;color:#04140d;border-radius:20px;font-size:.7rem;padding:1px 8px;margin-left:6px}.activeTag{background:#123f34;color:#69f0ae;border:1px solid #24b879}
footer{text-align:center;color:var(--mute);letter-spacing:3px;margin-top:22px;border-top:2px solid var(--cy);padding-top:14px}
@media(max-width:370px){.stats{grid-template-columns:1fr 1fr}header b{font-size:1.15rem}}
body.loginMode{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center}body.loginMode main{width:100%;max-width:400px;padding:16px}body.loginMode #login{margin:0}#loginBtn.busy{background:#ffd566;color:#2b1c00;opacity:1}.loginPop{align-items:center}.loginPop .modal{max-width:340px;text-align:center}
button{border-radius:10px!important;transition:background .15s,box-shadow .15s}
button:hover,button:focus-visible,button:active{background:#d92f45!important;color:#fff!important;border-color:#ff7182!important;box-shadow:0 0 16px #ff435b88}
.modalShade{padding-top:calc(env(safe-area-inset-top,0px) + 10px)}.modal{max-width:600px;padding:26px 20px;border-radius:18px;animation:drop .25s ease-out}.modal h2{font-size:1.45rem}.modal p{font-size:1.05rem;line-height:1.55}.modal .acts button{min-height:50px}
@keyframes drop{from{transform:translateY(-60px);opacity:0}to{transform:none;opacity:1}}
.modalShade.mid{align-items:center}
.lbsw{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0}.lbsw button{display:flex;align-items:center;justify-content:center;gap:10px;min-height:56px;font-weight:700}
.lbsw i{width:16px;height:16px;border-radius:50%;background:#44546a}#lbOn.live{background:#9b1c31}#lbOff.live{background:#12733b}
#lbOn.live i{background:#39ff7a;box-shadow:0 0 14px 4px #39ff7a}#lbOff.live i{background:#ff3b4f;box-shadow:0 0 14px 4px #ff3b4f}.lbsw .staged{outline:3px dashed #ffd566}
.lbacts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}.lbacts select{grid-column:1/-1}.lbacts button{min-height:40px;padding:6px;font-size:.85rem;min-width:0}
</style>
<main>
<form id="login" class="card"><h2>Game Admin</h2><label>Admin key<input id="key" type="password" required autocomplete="current-password"></label><button id="loginBtn" class="go wide" type="submit">Sign in</button></form>
<div id="app" hidden>
<header><button class="icon" id="menuBtn" aria-label="Menu">☰</button><div><b>🎮 Game Admin</b><small id="title">Live Dashboard</small></div><button id="termBtn">&gt;_ Terminal</button></header>

<section id="v-home">
<div class="card" id="global"><div><b>Global Game Control</b><small id="mtText"></small></div><button id="mtBtn">…</button></div>
<div class="tiles" style="margin-top:12px"><button data-go="players"><i>👥</i>Players</button><button data-go="blocked"><i>🛡️</i>Blocked Users</button><button data-go="activity"><i>📊</i>Activity</button><button data-go="board"><i>🏆</i>Leaderboard</button><button data-go="notes"><i>🔔</i>Notifications</button><button data-go="greet"><i>🎉</i>Greetings</button></div>
<div class="stats"><div style="--c:#2b8cff"><i>👥</i><b id="s1">–</b>Total Players</div><div style="--c:#1fe08a"><i>📡</i><b id="s2">–</b>Live Active</div><div style="--c:#ff9416"><i>🕒</i><b id="s3">–</b>Active 24h</div><div style="--c:#b449f5"><i>🚫</i><b id="s4">–</b>Blocked</div></div>
<div class="card"><div class="head"><h2>Player Activity</h2><select id="range1" aria-label="Range"><option value="7">Last 7 Days</option><option value="14">Last 14 Days</option><option value="30">Last 30 Days</option></select></div><div id="c1"></div></div>
<div class="card"><div class="head"><h2>Comparison</h2><span class="legend"><i style="background:#14e0e0"></i>This Week<i style="background:#9d6bff"></i>Last Week</span></div><div id="c2"></div></div>
<div class="card"><div class="head"><h2>Detailed Activity</h2><select id="range3" aria-label="Range"><option value="7">7 Days</option><option value="30">30 Days</option></select></div><div class="wrap" id="t1"></div></div>
</section>

<section id="v-players" hidden><input id="q" type="search" placeholder="Search name or Game ID" aria-label="Search players"><select id="sort" aria-label="Sort players" style="margin-top:8px"><option value="new">Newest players first</option><option value="active">Recently active first</option></select><div id="list"></div><button id="more" class="go wide" hidden>Load more</button></section>
<section id="v-active" hidden><button type="button" class="wide" id="activeRefresh">Refresh list</button><p id="activeCount"></p><div id="alist"></div></section>
<section id="v-blocked" hidden><input id="bq" type="search" placeholder="Search blocked users" aria-label="Search blocked users"><div id="blist"></div></section>

<section id="v-activity" hidden>
<div class="card"><div class="head"><h2>Daily Unique Users</h2><select id="range2" aria-label="Range"><option value="7">7 Days</option><option value="14">14 Days</option><option value="30" selected>30 Days</option><option value="60">60 Days</option></select></div><div id="c3"></div></div>
<div class="card"><div class="head"><h2>Weekly Activity</h2><span class="legend">Unique users, 8 weeks</span></div><div id="c4"></div></div>
<div class="card"><div class="head"><h2>This Week vs Last</h2><span class="legend"><i style="background:#14e0e0"></i>This<i style="background:#9d6bff"></i>Last</span></div><div id="c5"></div><div id="sum"></div></div>
<div class="card"><div class="head"><h2>Daily Statistics</h2><select id="range4" aria-label="Range"><option value="7">7 Days</option><option value="30">30 Days</option><option value="60">60 Days</option></select></div><div class="wrap" id="t2"></div></div>
</section>

<section id="v-board" hidden>
<div class="card"><div class="head"><h2>All-time Leaderboard</h2></div><div class="lbsw"><button type="button" id="lbOn"><i></i>ON</button><button type="button" id="lbOff"><i></i>OFF</button></div><small id="lbInfo">Top 20 · All-time · After Save, open games update within 3 minutes.</small><input id="lbSearch" type="search" placeholder="Search leaderboard users" aria-label="Search leaderboard users"><div class="acts"><button type="button" id="lbShowHidden" class="go">Show blocked leaderboard users</button><button type="button" id="lbSave" class="go">💾 Save changes</button></div><p id="lbPending" class="legend">No unsaved changes.</p></div>
<div id="lbList"></div></section>
<section id="v-lbblock" hidden><div class="card"><h2>Blocked leaderboard users</h2><input id="lbBSearch" type="search" placeholder="Search by name or ID" aria-label="Search blocked users by name or ID"><div class="acts"><button type="button" id="lbBack">Back</button><button type="button" id="lbBSave" class="go">💾 Save changes</button></div><p id="lbBPending" class="legend">No unsaved changes.</p></div><div id="lbBList"></div></section>

<section id="v-notes" hidden></section>
<section id="v-greet" hidden></section>

<form id="nform" class="card" hidden>
<b id="nhead"></b>
<label id="festBox">Festival<select id="fest"></select></label>
<label>Title<input id="ntitle" maxlength="60" required></label>
<label>Message<textarea id="nmsg" maxlength="400" required></textarea></label>
<label>Link (optional)<input id="nlink" type="url" maxlength="500" placeholder="https://"></label>
<label class="check"><input type="checkbox" id="nauto">Delete automatically after 24 hours</label>
<div class="two"><button type="button" id="npreview">Preview</button><button class="go" id="nsave">Send</button></div>
<button type="button" class="wide" id="ncancel" hidden>Cancel editing</button>
</form>
<div id="nlist" hidden></div>

<section id="v-one" hidden>
<button id="back" class="wide">← Back</button>
<div class="card"><h2 id="nm" style="margin:0;overflow-wrap:anywhere"></h2><dl id="info"></dl></div>
<form id="edit" class="card">
<b>Player name</b>
<label>Player name<input id="e-name" maxlength="20" required></label>

<div id="gameFields">
<p><b>Game progress</b></p><div id="levels"></div>
<label id="hintBox">Hints left<input id="e-hints" type="number" min="0" max="9999"></label>
<label>Rank<select id="r"></select></label><label>Premium rank<select id="p"></select></label>
</div>
<button class="go wide">Save changes</button></form>
<div class="card"><b>Backup & Restore Control</b><p class="legend">Allow actions immediately or block them for 60 days.</p><button type="button" class="go wide" id="freeName">Allow name change now</button><div class="two"><button type="button" class="go" id="allowBackup">Allow backup now</button><button type="button" class="red" id="blockBackup">Block backup · 60 days</button></div><div class="two"><button type="button" class="go" id="allowRestore">Allow restore now</button><button type="button" class="red" id="blockRestore">Block restore · 60 days</button></div><dl id="permInfo"></dl></div>
<div class="card"><b>Recovery key</b><p class="pid" id="rkeyText"></p><button type="button" class="go wide" id="rkeyId">Copy ID</button><button type="button" class="go wide" id="rkeyCopy">Copy R key</button><button type="button" class="wide" id="rkeyHistory">Key records</button><button type="button" class="wide" id="rkeyNew">Create R key</button><button type="button" class="red wide" id="rkeyCancel">Cancel R key</button></div><div class="card"><b>Backup codes</b><div class="wrap" id="codes"></div><button class="wide" id="cancelCodes">Cancel all open codes</button><button type="button" class="wide" id="codesHistoryBtn">View details</button></div>
<div class="card"><div class="head historyActions"><h2>Name change history</h2><button type="button" id="nameHistoryBtn">View details</button></div><div class="head historyActions"><h2>Restore history</h2><button type="button" id="restoreHistoryBtn">View details</button></div><div id="historyPreview"></div></div>
<div class="card"><button id="block" class="go wide">Block player</button><button id="del" class="red wide">Delete player permanently</button></div>
</section>
<section id="v-history" hidden><button id="historyBack" class="wide">← Back to player</button><div class="card"><div class="head"><h2 id="historyTitle">Player history</h2><button id="printHistory" class="go">Print / PDF</button></div><div class="acts" id="historyRanges"><button data-days="30">30 days</button><button data-days="90">90 days</button><button data-days="180">6 months</button><button data-days="365">1 year</button></div><div id="printArea"><h2 id="printTitle">Player history</h2><div id="historyMeta"></div><div id="historyRows"></div></div></div></section>
 <footer>Game Admin Panel</footer>
</div>
</main>
<div id="shade" hidden></div>
<section id="v-graphs" hidden><button type="button" id="gRefresh" class="go wide">🔄 Refresh graphs</button><div id="gBox"></div></section>
<section id="v-bin" hidden><input id="binq" type="search" placeholder="Search deleted name or Game ID" aria-label="Search deleted players"><p id="binCount" class="legend"></p><div id="binList"></div></section>
<section id="v-binone" hidden></section>
<nav id="menu" hidden><b>🎮 Game Admin</b><button data-go="home">🏠 Dashboard</button><button data-go="players">👥 Players</button><button data-go="active">🟢 Active Players</button><button data-go="blocked">🛡️ Blocked Users</button><button data-go="activity">📊 Activity</button><button data-go="board">🏆 Leaderboard</button><button data-go="notes">🔔 Notifications</button><button data-go="greet">🎉 Greetings</button><button data-go="graphs">📈 Graphs</button><button data-go="bin">♻️ Recycle bin</button><button id="logout">🔒 Sign out</button></nav>
<div id="term" hidden><button id="termClose">✕ Close terminal</button><div id="out" role="log"></div><form id="cmd"><input id="in" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="help" aria-label="Command"><button class="go">Run</button></form></div>
<div id="msg" role="status" hidden></div>
<script>
document.body.classList.add('loginMode');
const $=i=>document.getElementById(i),G=['bulb','water','word'],NAMES=['Power Connect','Color Pour','Word Swipe'];
const RANKS=['Unranked','Bronze','Silver','Gold','Platinum','Diamond','Crown','Ace','Ace Master','Ace Dominator','Conqueror','Shadow Monarch'],PREM=['Mythic Vanguard','Arcane Sovereign','Celestial Overlord','Eternal Monarch','Absolute Legend'];
const DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],TITLES={home:'Live Dashboard',players:'Players',active:'Active Players',blocked:'Blocked Users',activity:'Activity',board:'Leaderboard',lbblock:'Leaderboard blocked',notes:'Notifications',greet:'Greetings',one:'Player control',history:'Player history',graphs:'Graphs',bin:'Recycle bin',binone:'Deleted player'};
let key='',view='home',back='home',historyBackView='one',dash=null,cur=null,blocked=[],from=0,seq=0,timer,toast,shown={},adminLoginAt=0;
const el=(t,x,c)=>{const e=document.createElement(t);if(x!==undefined)e.textContent=x;if(c)e.className=c;return e};
const say=t=>{$('msg').textContent=t;$('msg').hidden=!t;clearTimeout(toast);if(t)toast=setTimeout(()=>$('msg').hidden=true,3500)};
const gid=u=>'PM-'+u.slice(0,12).toUpperCase().match(/.{4}/g).join('-');
const when=t=>t?new Date(t).toLocaleString('en-IN'):'Never';
const dayText=(d,o)=>new Date(d*864e5).toLocaleDateString('en-GB',Object.assign({timeZone:'UTC'},o));
async function api(body,quiet){
  try{const x=await(await fetch('/bk/admin',{method:'POST',body:JSON.stringify(Object.assign({key:key},body))})).json();
    if(!x.ok){if(!quiet)say(x.error==='denied'?'Wrong admin key':x.error);return null}return x}
  catch(e){if(!quiet)say('No connection. Try again.');return null}}

/* charts (drawn from database numbers only) */
const S='http://www.w3.org/2000/svg';
function node(p,t,a,text){const e=document.createElementNS(S,t);for(const k in a)e.setAttribute(k,a[k]);if(text!==undefined)e.textContent=text;p.append(e);return e}
function chart(box,labels,series,type){
  box.textContent='';const W=360,H=190,L=28,B=22,T=18,w=W-L-6,h=H-T-B;
  const svg=node(box,'svg',{viewBox:'0 0 '+W+' '+H,role:'img','aria-label':series.map(s=>s.name+': '+labels.map((l,i)=>l+' '+(s.data[i]??'-')).join(', ')).join('. ')});
  const top=Math.max(4,Math.ceil(Math.max(0,...series.flatMap(s=>s.data.map(v=>v||0)))/4)*4),y=v=>T+h-v/top*h,n=labels.length,x=i=>L+w/n*(i+.5),skip=Math.ceil(n/8);
  for(let i=0;i<=4;i++){const v=top/4*i;node(svg,'line',{x1:L,x2:W-6,y1:y(v),y2:y(v),stroke:'#2a3656','stroke-dasharray':i?'3 4':''});node(svg,'text',{x:L-6,y:y(v)+4,'text-anchor':'end'},v)}
  labels.forEach((l,i)=>{if((n-1-i)%skip===0)node(svg,'text',{x:x(i),y:H-6,'text-anchor':'middle'},l)});
  series.forEach(s=>{
    const pts=s.data.map((v,i)=>v===null?null:[x(i),y(v),v]).filter(Boolean);
    if(type==='bar'){const g=node(node(svg,'defs',{}),'linearGradient',{id:box.id+'g',x1:0,y1:0,x2:0,y2:1});node(g,'stop',{offset:0,'stop-color':s.color});node(g,'stop',{offset:1,'stop-color':s.color,'stop-opacity':.25});
      const peak=Math.max(0,...pts.map(p=>p[2])),avg=pts.length?pts.reduce((t,p)=>t+p[2],0)/pts.length:0;
      pts.forEach(p=>{const bw=Math.min(30,w/n*.65);if(p[2])node(svg,'rect',{x:p[0]-bw/2,y:p[1],width:bw,height:T+h-p[1],rx:Math.min(5,bw/3),fill:p[2]===peak?'#ffd566':'url(#'+box.id+'g)'});if(n<=14)node(svg,'text',{x:p[0],y:p[1]-4,'text-anchor':'middle','font-weight':700},p[2])});
      if(avg){node(svg,'line',{x1:L,x2:W-6,y1:y(avg),y2:y(avg),stroke:'#ff9416','stroke-width':1.5,'stroke-dasharray':'6 4'});node(svg,'text',{x:W-6,y:12,'text-anchor':'end'},'Average '+avg.toFixed(1))}}
    else if(pts.length){const line=pts.map(p=>p[0]+','+p[1]).join(' ');
      node(svg,'polygon',{points:pts[0][0]+','+y(0)+' '+line+' '+pts[pts.length-1][0]+','+y(0),fill:s.color,opacity:.15});
      node(svg,'polyline',{points:line,fill:'none',stroke:s.color,'stroke-width':2.5});
      pts.forEach(p=>node(node(svg,'circle',{cx:p[0],cy:p[1],r:4,fill:s.color}),'title',{},s.name+': '+p[2]))}
  })}
function table(box,rows){
  box.textContent='';const t=el('table'),head=el('tr');['Date','Users','Sessions','Change'].forEach(h=>head.append(el('th',h)));t.append(head);
  rows.forEach(r=>{const tr=el('tr');tr.append(el('td',dayText(r.day,{weekday:'short',day:'numeric',month:'short'})),el('td',r.users),el('td',r.sessions===null?'—':r.sessions));
    const p=r.prev;let c='—',k='';if(p===r.users)c='0%';else if(p>0){const d=Math.round((r.users-p)/p*100);c=(d>0?'↑ +':'↓ ')+d+'%';k=d>0?'up':'down'}else if(p===0){c='↑ new';k='up'}
    tr.append(el('td',c,k));t.append(tr)});box.append(t)}
function draw(){
  if(!dash)return;const s=dash.stats,d=dash.days;
  $('s1').textContent=s.players;$('s2').textContent=s.active;$('s3').textContent=s.day;$('s4').textContent=s.blocked;
  const m=dash.maintenance.maintenance;$('mtText').textContent=m?'Game is OFF for all players':'Game is ON (live)';$('mtBtn').textContent=m?'OFF':'ON';$('mtBtn').className=m?'off':'';
  [['c1','range1'],['c3','range2']].forEach(a=>{const part=d.slice(-Number($(a[1]).value));chart($(a[0]),part.map(x=>part.length<=7?dayText(x.day,{weekday:'short'}):dayText(x.day,{day:'numeric'})),[{name:'Users',color:'#14e0e0',data:part.map(x=>x.users)}],'bar')});
  const map=new Map(d.map(x=>[x.day,x])),get=i=>map.has(i)?map.get(i).users:0;
  const now=DAYS.map((_,i)=>dash.monday+i<=dash.today?get(dash.monday+i):null),last=DAYS.map((_,i)=>get(dash.monday-7+i));
  const two=[{name:'This week',color:'#14e0e0',data:now},{name:'Last week',color:'#9d6bff',data:last}];
  chart($('c2'),DAYS,two,'line');chart($('c5'),DAYS,two,'line');
  chart($('c4'),dash.weekly.map(x=>dayText(x.day,{day:'numeric',month:'numeric'})),[{name:'Users',color:'#9d6bff',data:dash.weekly.map(x=>x.users)}],'bar');
  const n=dash.weekly.length,a=dash.weekly[n-1].users,b=dash.weekly[n-2].users;
  $('sum').textContent='Unique users: this week '+a+' (so far), last week '+b+'.';
  const rows=d.map((x,i)=>Object.assign({prev:i?d[i-1].users:null},x)).reverse();
  table($('t1'),rows.slice(0,Number($('range3').value)));table($('t2'),rows.slice(0,Number($('range4').value)))}
async function refresh(quiet){const x=await api({dashboard:true},quiet);if(x){dash=x;draw()}return !!x}

/* views */
function menu(open){$('menu').hidden=$('shade').hidden=!open}
let popping=false;
addEventListener('popstate',e=>{const open=document.querySelector('.modalShade');if(open){open.remove();history.pushState({v:view},'');return}
  let v=(e.state&&e.state.v)||'home';if((v==='one'||v==='history')&&(!cur||cur.gone))v='players';if(v==='binone'&&!binSel)v='bin';if(!TITLES[v])v='home';popping=true;go(v);popping=false});
function go(v){
  if(!popping){if(!history.state)history.replaceState({v:view||'home'},'');if(v!==view)history.pushState({v:v},'')}
  menu(false);view=v;Object.keys(TITLES).forEach(k=>$('v-'+k).hidden=k!==v);$('title').textContent=TITLES[v];scrollTo(0,0);
  const nv=v==='notes'||v==='greet';$('nform').hidden=$('nlist').hidden=!nv;if(nv){resetForm();loadNotes()}if(v==='board'||v==='lbblock')loadBoard();if(v==='home'||v==='activity')refresh();if(v==='players')load();if(v==='active')loadActive();if(v==='blocked')loadBlocked();if(v==='graphs')loadGraphs();if(v==='bin')loadBin()}
function playerRow(p,extra){
  const b=el('button',undefined,'row'),a=el('span');a.append(el('b',p.name+(p.blocked?' · BLOCKED':'')),el('small',gid(p.uid)+' · '+extra));
  b.append(a,el('em',(p.g?G.reduce((t,k)=>t+(p.g[k]?p.g[k][0]:0),0):0)+' levels'));b.onclick=()=>open1(p.uid);return b}
function taggedRow(p){
  const row=playerRow(p,when(p.last_seen||p.updated)),name=row.querySelector('b');
  if(p.last_seen&&Date.now()-p.last_seen<=5*60*1000)name.append(el('span','ACTIVE','tag activeTag'));
  if(p.first_seen&&Date.now()-p.first_seen<6*60*60*1000)name.append(el('span','NEW','tag'));
  return row}
async function loadActive(){const x=await api({activeList:true});if(!x)return;const box=$('alist');box.textContent='';$('activeCount').textContent=x.players.length+' active in the last 5 minutes';x.players.forEach(p=>box.append(taggedRow(p)));if(!x.players.length)box.append(el('p','No active players right now.'))}
$('activeRefresh').onclick=loadActive;
async function load(add){
  const n=++seq;if(!add)from=0;const x=await api({list:true,q:$('q').value,from:from,sort:$('sort').value});if(!x||n!==seq)return;
  if(!add)$('list').textContent='';x.players.forEach(p=>$('list').append(taggedRow(p)));
  if(!add&&!x.players.length)$('list').append(el('p','No players found.'));from+=x.players.length;$('more').hidden=!x.more}
function drawBlocked(){
  const q=$('bq').value.trim().toLowerCase(),box=$('blist');box.textContent='';
  const list=blocked.filter(p=>(p.name+' '+gid(p.uid)).toLowerCase().includes(q));
  if(!list.length)box.append(el('p','No blocked users.'));
  list.forEach(p=>{const c=el('div',undefined,'card'),two=el('div',undefined,'two'),v=el('button','Manage'),u=el('button','Unblock','go');
    c.append(playerRow(p,'Blocked '+when(p.blocked_at)),el('p','Reason: '+(p.reason||'—')),two);two.append(v,u);v.onclick=()=>open1(p.uid);
    u.onclick=()=>askAction('Unblock '+p.name+'?','This player will regain access to the game.',async()=>{if(await api({id:p.uid,block:false})){say('Player unblocked');loadBlocked()}});box.append(c)})}
async function loadBlocked(){const x=await api({blockedList:true});if(x){blocked=x.players;drawBlocked()}}

/* one player */
const local=t=>{if(!t)return'';const d=new Date(t),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds())};
const lifeFor=(c,l)=>c.mode==='self'?60*60*1000:l;
const codeState=(c,life)=>c.status===0&&Date.now()<=c.created+lifeFor(c,life)?'Active':'Expired';
function show(x){
  cur=x;const s=x.save;$('nm').textContent=x.name;const d=$('info');d.textContent='';
  const add=(k,v)=>d.append(el('dt',k),el('dd',v)),next=(t,gap)=>t&&t+gap>Date.now()?when(t+gap):'Now';
  add('Game ID',gid(x.uid));add('Status',x.control.blocked?'Blocked':(x.control.last_seen&&Date.now()-x.control.last_seen<=5*60*1000?'Active':'Offline'));add('Last active',when(x.control.last_seen));add('Last saved',s?when(s.updated):'No game data yet');
  add('Next name change',next(x.name_at,x.nameGap));add('Next backup code',next(x.code_at,x.codeGap));
  if(s)G.forEach((k,i)=>{const g=s.g[k]||[0,''];add(NAMES[i],'Level '+g[0]+', '+g[1].split('').reduce((a,c)=>a+Number(c),0)+' stars')});
  $('e-name').value=x.name;
  $('gameFields').hidden=!s;
  if(s){G.forEach(k=>{$('l-'+k).value=(s.g[k]||[0])[0];$('st-'+k).value=''});const h=s.data&&s.data.hint;$('hintBox').hidden=!h;$('e-hints').value=shown.hints=h?String(h.left):'';$('r').value=s.r===null?'':s.r;$('p').value=s.p===null?'':s.p}
  const box=$('codes');box.textContent='';
  if(!x.codes.length)box.append(el('p','No backup codes yet.'));else{const t=el('table'),h=el('tr');['Created','Type','State'].forEach(v=>h.append(el('th',v)));t.append(h);
    x.codes.slice(0,3).forEach(c=>{const tr=el('tr'),state=codeState(c,x.codeLife);
      tr.append(el('td',when(c.created)),el('td',c.mode==='self'?'Same phone':'Other phone'),el('td',state));if(state==='Active'){tr.className='liveCode';const b=cancelOne(c.k);b.textContent='Cancel';tr.lastChild.append(el('br'),b)}t.append(tr)});box.append(t)}
  const openN=x.codes.filter(c=>c.status===0&&Date.now()<=c.created+lifeFor(c,x.codeLife)).length;
  $('cancelCodes').disabled=!openN;$('cancelCodes').textContent=openN?'Cancel all open codes ('+openN+')':'No open codes to cancel';
  $('rkeyText').textContent=x.rkey?x.rkey+' · expires '+when(x.rkeyUntil):x.rkeyNote+'. A key works once, for 10 minutes.';$('rkeyCopy').hidden=$('rkeyCancel').hidden=!x.rkey;
  const pm=x.permissions||{};const pi=$('permInfo');pi.textContent='';const addp=(k,v)=>pi.append(el('dt',k),el('dd',v));addp('Name change',pm.name_allowed?'Allowed once':'Normal 60-day limit');addp('Backup',pm.backup_block_until>Date.now()?'Blocked until '+when(pm.backup_block_until):pm.backup_allowed?'Allowed once / limit bypass':'Normal 30-day limit');addp('Restore',pm.restore_block_until>Date.now()?'Blocked until '+when(pm.restore_block_until):'Allowed');
  $('block').textContent=x.control.blocked?'Unblock player':'Block player'}
async function open1(u){const x=await api({id:u});if(!x)return;if(view!=='one')back=view;$('term').hidden=true;show(x);go('one')}
async function change(body,done){const x=await api(Object.assign({id:cur.uid},body));if(x){show(x);say(done)}}
function setup(){
  G.forEach((k,i)=>{const a=el('label',NAMES[i]+' level'),n=el('input'),b=el('label',NAMES[i]+' stars'),s=el('select');
    n.id='l-'+k;n.type='number';n.min=0;n.max=5000;s.id='st-'+k;
    [['','Keep current stars'],['321','3, 2, 1 repeat'],['222','2, 2, 2'],['111','1, 1, 1'],['333','3, 3, 3']].forEach(o=>s.append(new Option(o[1],o[0])));
    a.append(n);b.append(s);$('levels').append(a,b)});
  [['r',RANKS,false],['p',PREM,true]].forEach(a=>{const s=$(a[0]);s.append(new Option('Automatic',''));if(a[2])s.append(new Option('None','-1'));a[1].forEach((n,i)=>s.append(new Option(n,i)))})}
setup();
$('edit').onsubmit=e=>{e.preventDefault();
  const edit={},s=cur.save,name=$('e-name').value.trim();if(name!==cur.name)edit.name=name;
  if(s){const lv={},st={};G.forEach(k=>{const n=$('l-'+k).value;if(n!==''&&Number(n)!==(s.g[k]||[0])[0])lv[k]=Number(n);if($('st-'+k).value)st[k]=$('st-'+k).value});
    if(Object.keys(lv).length)edit.levels=lv;if(Object.keys(st).length)edit.stars=st;
    const h=$('e-hints').value;if(h!==''&&h!==shown.hints)edit.hints=Number(h);
    const r=$('r').value===''?null:Number($('r').value),p=$('p').value===''?null:Number($('p').value);if(r!==s.r)edit.r=r;if(p!==s.p)edit.p=p}
  if(!Object.keys(edit).length)return say('Nothing changed');askAction('Save player changes?','The selected player details and game progress will be updated.',()=>change({edit:edit},'Saved'))};
function lockLines(kind){
  const now=Date.now(),pm=cur.permissions||{},out=[],add=(label,t)=>{if(t>now)out.push([label,t])};
  add('Name change lock',cur.name_at?cur.name_at+cur.nameGap:0);
  if(kind==='backup'){add('Admin backup block',pm.backup_block_until);add('30-day code wait',cur.code_at?cur.code_at+cur.codeGap:0)}
  if(kind==='restore')add('Admin restore block',pm.restore_block_until);
  if(!out.length)return 'No date lock right now.';
  return out.map(x=>x[0]+': locked until '+when(x[1])).concat('Press Confirm to open now.').join(String.fromCharCode(10))}
$('freeName').onclick=()=>askAction('Allow name change now?',lockLines('name'),()=>change({permission:{action:'allow_name'}},'Name change allowed once'));
$('allowBackup').onclick=()=>askAction('Allow backup now?',lockLines('backup'),()=>change({permission:{action:'allow_backup'}},'Backup allowed now'));
$('blockBackup').onclick=()=>askAction('Block backup for 60 days?','The player will not be able to create backup codes during this period.',()=>change({permission:{action:'block_backup'}},'Backup blocked for 60 days'));
$('allowRestore').onclick=()=>askAction('Allow restore now?',lockLines('restore'),()=>change({permission:{action:'allow_restore'}},'Restore allowed now'));
$('blockRestore').onclick=()=>askAction('Block restore for 60 days?','The player will not be able to restore during this period.',()=>change({permission:{action:'block_restore'}},'Restore blocked for 60 days'));
function askAction(title,detail,run){modal(title,detail,[['Cancel',()=>{}],['Confirm',run,'go']])}
function modal(title,detail,buttons){const shade=el('div',undefined,'modalShade'),box=el('div',undefined,'modal');box.append(el('h2',title),el('p',detail));const acts=el('div',undefined,'acts');buttons.forEach(([label,fn,cls])=>{const b=el('button',label,cls||'');b.onclick=()=>{shade.remove();fn()};acts.append(b)});box.append(acts);shade.append(box);document.body.append(shade)}
function askReason(title,detail,done){const shade=el('div',undefined,'modalShade'),box=el('div',undefined,'modal');box.append(el('h2',title),el('p',detail));const field=el('input');field.maxLength=180;field.value='Access restricted by administrator.';field.setAttribute('aria-label','Block reason');box.append(field);const acts=el('div',undefined,'acts'),cancel=el('button','Cancel'),ok=el('button','Continue','go');cancel.onclick=()=>shade.remove();ok.onclick=()=>{const value=field.value.trim()||'Access restricted by administrator.';shade.remove();done(value)};acts.append(cancel,ok);box.append(acts);shade.append(box);document.body.append(shade);field.focus()}
$('cancelCodes').onclick=()=>askAction('Cancel all open backup codes?','Any unused backup codes for this player will stop working.',()=>change({cancelCodes:true},'Open codes cancelled'));
$('block').onclick=()=>{const on=!cur.control.blocked;if(on){askReason('Block this player?','Add a reason. The player will lose access to game services.',reason=>askAction('Confirm player block?','The access restriction will take effect immediately.',()=>change({block:true,reason:reason},'Player blocked')))}else askAction('Unblock this player?','The player will regain access immediately.',()=>change({block:false,reason:''},'Player unblocked'))};
$('del').onclick=()=>askAction('Permanently delete '+cur.name+'?','This removes the player, cloud save, leaderboard rows and history cannot be recovered.',async()=>{if(await api({id:cur.uid,delete:true})){cur.gone=true;say('Player deleted');go('players')}});

/* player history with date filters and print-to-PDF */
let historyKind='name_change',historyDays=90;
async function openHistory(kind){historyKind=kind;historyBackView='one';$('historyTitle').textContent=kind==='name_change'?'Name change details':kind==='codes'?'Backup code details':kind==='rkey'?'Recovery key records':kind==='backup'?'Backup code details':'Restore details';$('printTitle').textContent=$('historyTitle').textContent;$('historyMeta').textContent=cur.name+' · '+gid(cur.uid)+' · Last '+historyDays+' days · Generated '+when(Date.now());go('history');await loadHistory()}
function cancelOne(k){const b=el('button','Cancel this code','red wide');b.type='button';b.onclick=()=>askAction('Cancel this code?','It will expire now and cannot be used for restore.',async()=>{const x=await api({id:cur.uid,cancelCode:k});if(x){show(x);say('Code cancelled');if(view==='history')loadHistory()}});return b}
async function loadHistory(){const x=await api({id:cur.uid,history:{kind:historyKind,days:historyDays}});if(!x)return;const box=$('historyRows');box.textContent='';if(historyKind==='rkey'&&x.active){const it=el('div',undefined,'historyItem liveKey');const stop=el('button','Cancel R key','red wide');stop.type='button';stop.onclick=()=>askAction('Cancel this R key?','It can no longer be used.',async()=>{const y=await api({id:cur.uid,rkey:'cancel'});if(y){show(y);say('R key cancelled');loadHistory()}});it.append(el('b','Status: Active'),el('div',x.active),stop);box.append(it)}if(historyKind==='codes'){if(!x.codes.length){box.append(el('p','No backup codes in this period.'));return}box.append(el('p','Total codes: '+x.codes.length));x.codes.forEach(c=>{const it=el('div',undefined,'historyItem');it.append(el('b',when(c.created)),el('div','Type: '+(c.mode==='self'?'Same phone':'Other phone')),el('div','State: '+codeState(c,x.codeLife)),el('div','Expiry: '+when(c.created+lifeFor(c,x.codeLife))),el('div','Code ID: '+c.k));if(codeState(c,x.codeLife)==='Active')it.append(cancelOne(c.k));box.append(it)});return}if(!x.history.length){box.append(el('p','No records in this period.'));return}box.append(el('p','Total records: '+x.history.length));x.history.forEach(h=>{const c=el('div',undefined,'historyItem'),d=h.detail||{};let title='',lines=[];if(h.kind==='name_change'){title='Name changed';lines=['Old name: '+(d.oldName||'—'),'New name: '+(d.newName||'—'),'Changed by: '+(d.source||'—')]}else if(h.kind==='backup'){title='Backup created';lines=['Backup type: '+(d.mode==='self'?'Same device':'Device to device'),'Created: '+when(d.created||h.created),'Expiry: '+when(d.expires),'Backup code ID: '+(d.codeId||'—'),'Result: '+(d.result||'—')];if(d.usedAt)lines.push('Used on: '+when(d.usedAt),'Used how: '+(d.usedOn==='same_device'?'Same device':'Another device'));if(d.cancelledAt)lines.push('Cancelled on: '+when(d.cancelledAt))}else if(h.kind==='restore'){title=d.incomplete?'Restore not completed':'Backup restored';const sec=d.backupCreated?Math.max(0,Math.round(((d.restoredAt||h.created)-d.backupCreated)/1000)):null;lines=['Restored on: '+when(d.restoredAt||h.created),'Restore type: '+(d.deviceType==='same_device'?'Same device':'Device to device'),'Backup type: '+(d.mode==='self'?'Same device':'Device to device'),'Backup created: '+when(d.backupCreated),'Used after: '+(sec===null?'—':Math.floor(sec/60)+' min '+sec%60+' sec'),'Backup code ID: '+(d.backupId||'—')]}else if(h.kind==='rkey'){title=d.action||'Recovery key';lines=['User name: '+(d.name||'—'),'When: '+when(d.at||h.created)];if(d.status)lines.push('Status: '+d.status);if(d.tempName)lines.push('Entered from player: '+d.tempName+' ('+d.tempId+')');if(d.device)lines.push('Device: '+d.device);if(d.country)lines.push('Country: '+d.country)}else if(h.kind==='codes_cancelled'){title='Open backup codes cancelled';lines=['Codes invalidated: '+(d.count||0),'Action time: '+when(d.at||h.created)]}else if(h.kind==='block'||h.kind==='unblock'){title=h.kind==='block'?'Player blocked':'Player unblocked';lines=['Reason: '+(d.reason||'—')]}else{title='Permission changed';lines=['Action: '+(d.action||'—'),'Until: '+(d.until?when(d.until):'Immediate')]}(d.info||[]).forEach(l=>lines.push(l));if(h.kind==='name_change'&&d.place)lines.push('Device: '+(d.device||'—'),'City / State / PIN / Country: '+d.place);c.append(el('b',title),el('small',when(h.created)));lines.forEach(v=>c.append(el('div',v)));if(h.kind==='backup'&&d.result==='Active, not used yet')c.append(cancelOne(d.codeId));box.append(c)})}
const rkeyDo=async(v,msg)=>{const x=await api({id:cur.uid,rkey:v});if(x){show(x);say(msg)}};
$('rkeyNew').onclick=()=>askAction('Create a new R key?','Any older R key stops working.',()=>rkeyDo('new','R key created'));
$('rkeyCancel').onclick=()=>askAction('Cancel this R key?','It can no longer be used.',()=>rkeyDo('cancel','R key cancelled'));
const copyOnly=v=>navigator.clipboard.writeText(v).then(()=>say('Copied'),()=>say('Could not copy'));
$('rkeyId').onclick=()=>copyOnly('PM-'+cur.uid.slice(0,12).toUpperCase().match(/.{4}/g).join('-'));
$('rkeyCopy').onclick=()=>copyOnly(cur.rkey);
$('rkeyHistory').onclick=()=>openHistory('rkey');
$('codesHistoryBtn').onclick=()=>openHistory('backup');
$('nameHistoryBtn').onclick=()=>openHistory('name_change');$('restoreHistoryBtn').onclick=()=>openHistory('restore');
$('historyRanges').querySelectorAll('button').forEach(b=>{if(Number(b.dataset.days)===90)b.classList.add('active');b.onclick=()=>{historyDays=Number(b.dataset.days);$('historyRanges').querySelectorAll('button').forEach(x=>x.classList.toggle('active',x===b));$('historyMeta').textContent=cur.name+' · '+gid(cur.uid)+' · Last '+historyDays+' days · Generated '+when(Date.now());loadHistory()}});
$('historyBack').onclick=()=>go('one');$('printHistory').onclick=()=>{const old=$('printCopy');if(old)old.remove();const copy=$('printArea').cloneNode(true);copy.id='printCopy';document.body.append(copy);window.print()};
/* global ON/OFF */
async function setGame(on){const x=await api({maintenance:!on});if(x){await refresh();say(on?'Game is ON':'Game is OFF')}return !!x}
$('mtBtn').onclick=()=>{if(!dash)return;const on=dash.maintenance.maintenance;askAction(on?'Turn the game ON?':'Turn the game OFF for everyone?',on?'Players will be able to access the game.':'All players will temporarily lose access.',()=>setGame(on))};

/* terminal */
let pending=null;
const print=t=>{$('out').textContent+=t+'\n';$('out').scrollTop=1e9};
const HELP='edit <name or ID>    open player editor\ndelete <name or ID>  delete player (asks yes)\nblock <name or ID>   block player\nunblock <name or ID> unblock player\nfind <text>          search players\nstats                live numbers\ngame on | game off   global control\nclear | exit';
async function one(q){
  if(!q){print('Give a name or Game ID.');return null}
  const x=await api({find:q});if(!x){print('Request failed.');return null}
  if(!x.players.length){print('No exact match. Try: find '+q);return null}
  if(x.players.length>1){print('Same name found '+x.players.length+' times. Use the ID:');x.players.forEach(p=>print('  '+gid(p.uid)+'  '+p.name));return null}
  return x.players[0]}
async function run(line){
  print('> '+line);
  if(pending){const job=pending;pending=null;if(line.toLowerCase()==='yes')await job();else print('Cancelled.');return}
  const i=line.indexOf(' '),c=(i<0?line:line.slice(0,i)).toLowerCase(),q=i<0?'':line.slice(i+1).trim();
  if(c==='help')print(HELP);
  else if(c==='clear')$('out').textContent='';
  else if(c==='exit')$('term').hidden=true;
  else if(c==='stats'){if(await refresh())print('Players '+dash.stats.players+' | Live '+dash.stats.active+' | 24h '+dash.stats.day+' | Blocked '+dash.stats.blocked)}
  else if(c==='game'&&(q==='on'||q==='off')){const on=q==='on';print('Type yes to turn the game '+q.toUpperCase()+' for all players.');pending=async()=>print(await setGame(on)?'Done.':'Failed.')}
  else if(c==='find'){const x=await api({list:true,q:q});if(x){x.players.forEach(p=>print(gid(p.uid)+'  '+p.name+(p.blocked?'  [BLOCKED]':'')));print(x.players.length+(x.more?'+':'')+' found')}}
  else if(c==='edit'){const p=await one(q);if(p)open1(p.uid)}
  else if(c==='delete'){const p=await one(q);if(p){print('Delete '+p.name+' ('+gid(p.uid)+') forever? Type yes.');pending=async()=>print(await api({id:p.uid,delete:true})?'Deleted.':'Failed.')}}
  else if(c==='block'||c==='unblock'){const p=await one(q);if(p)print(await api({id:p.uid,block:c==='block'})?p.name+' '+c+'ed.':'Failed.')}
  else print('Unknown command. Type help.')}
$('cmd').onsubmit=async e=>{e.preventDefault();const v=$('in').value.trim();$('in').value='';if(v){await run(v);$('in').focus()}};
$('termBtn').onclick=()=>{$('term').hidden=false;if(!$('out').textContent)print(HELP);$('in').focus()};
$('termClose').onclick=()=>{$('term').hidden=true;pending=null;go(view==='one'?back:view)};

/* all-time leaderboard: admin edits stay staged until Save */
let lbDraft=[],lbOff=false,lbSaved=false,lbDirty=false;
function lbPaint(){
  $('lbOn').classList.toggle('live',!lbSaved);$('lbOff').classList.toggle('live',lbSaved);
  $('lbOn').classList.toggle('staged',lbOff!==lbSaved&&!lbOff);$('lbOff').classList.toggle('staged',lbOff!==lbSaved&&lbOff);
  const t=lbDirty?'Unsaved changes. Press Save to publish.':'No unsaved changes.';$('lbPending').textContent=$('lbBPending').textContent=t}
async function loadBoard(){
  const x=await api({lb:0});if(!x)return;
  lbSaved=!!x.off;if(!lbDirty)lbOff=lbSaved;
  $('lbShowHidden').textContent='Blocked leaderboard users ('+x.hidden.length+')';
  const fill=(box,rows,blocked,empty)=>{box.textContent='';if(!rows.length)box.append(el('p',empty));
    rows.forEach((p,i)=>{const r=p.row,rank=i+1,c=el('div',undefined,'card'+(!blocked&&rank===1?' lb1':'')),acts=el('div',undefined,'lbacts');
      const staged=lbDraft.find(v=>v.uid===p.uid);
      c.dataset.lbSearch=(r.name+' '+p.uid).toLowerCase();
      c.append(el('b',(blocked?'':'#'+rank+' ')+r.name+(p.pos?' 📌':'')),el('div',(r.power_levels+r.color_levels+r.word_levels)+' levels · '+r.stars+' stars · ID '+p.uid+(staged?' · change pending':''),'legend'),acts);
      const btn=(t,f,k)=>{const b=el('button',t,k);b.type='button';b.onclick=f;acts.append(b)};
      const stage=a=>{lbDraft=lbDraft.filter(v=>v.uid!==p.uid);lbDraft.push(Object.assign({uid:p.uid},a));lbDirty=true;say('Change staged. Press Save to publish.');loadBoard()};
      if(!blocked){const s=el('select');s.setAttribute('aria-label','Set rank for '+r.name);s.append(new Option('Set rank',''));for(let n=1;n<=20;n++)s.append(new Option('Place #'+n,n));s.onchange=()=>{if(s.value)stage({type:'pin',pos:Number(s.value)})};acts.append(s)}
      btn('Edit',()=>open1(p.uid),'go');
      btn('Delete',()=>askAction('Delete '+r.name+' from leaderboard?','The leaderboard entry is removed. The game account stays, and the player can return after new progress is synced.',()=>stage({type:'delete'})),'red');
      if(blocked)btn('Unblock',()=>askAction('Unblock '+r.name+'?','The player returns at the rank their levels earn.',()=>stage({type:'auto'})));
      else btn('Block',()=>askAction('Block '+r.name+' from leaderboard?','The player stays off the leaderboard until you unblock them.',()=>stage({type:'remove'})));
      box.append(c)})};
  fill($('lbList'),x.list,false,'No players on this leaderboard yet.');
  fill($('lbBList'),x.hidden,true,'No blocked leaderboard users.');
  lbPaint();filterLbUsers();
}
function filterLbUsers(){[['lbSearch','lbList'],['lbBSearch','lbBList']].forEach(([s,l])=>{const q=$(s).value.trim().toLowerCase();$(l).querySelectorAll('[data-lb-search]').forEach(c=>c.hidden=!!q&&!c.dataset.lbSearch.includes(q))})}
$('lbSearch').oninput=$('lbBSearch').oninput=filterLbUsers;
$('lbShowHidden').onclick=()=>go('lbblock');$('lbBack').onclick=()=>go('board');
function lbAsk(off){askAction(off?'Turn the leaderboard OFF?':'Turn the leaderboard ON?','Press Confirm, then Save changes to publish.',()=>{lbOff=off;lbDirty=true;lbPaint()});document.body.lastElementChild.classList.add('mid')}
$('lbOn').onclick=()=>lbAsk(false);$('lbOff').onclick=()=>lbAsk(true);
$('lbSave').onclick=$('lbBSave').onclick=async()=>{const x=await api({lb:0,act:{type:'save',changes:lbDraft,off:lbOff}});if(!x)return;lbDraft=[];lbDirty=false;say('Saved. ON/OFF applies now. Open games update within 3 minutes.');loadBoard()};

/* notifications + greetings */
const FEST=[['newyear','New Year','Happy New Year','Wishing you a year full of joy, health and big wins. Keep playing and keep shining!'],
['holi','Holi','Happy Holi','May your life be as colourful and bright as the festival of Holi. Have a joyful day!'],
['eidfitr','Eid al-Fitr','Eid Mubarak','May this Eid bring peace, happiness and countless blessings to you and your family.'],
['eidadha','Eid al-Adha','Eid al-Adha Mubarak','Wishing you and your loved ones a blessed Eid filled with faith, love and togetherness.'],
['rakhi','Raksha Bandhan','Happy Raksha Bandhan','Celebrating the beautiful bond of love and care. Have a wonderful Rakhi!'],
['janmashtami','Janmashtami','Happy Janmashtami','May Lord Krishna fill your life with happiness, wisdom and love.'],
['ganesh','Ganesh Chaturthi','Happy Ganesh Chaturthi','May Lord Ganesha remove every obstacle and bless you with success.'],
['dussehra','Dussehra','Happy Dussehra','May good always win over evil. Wishing you courage and victory!'],
['diwali','Diwali','Happy Diwali','May the lights of Diwali fill your home with joy, prosperity and good luck.'],
['christmas','Christmas','Merry Christmas','Wishing you a season full of warmth, smiles and happy surprises.']];
let notes=[],editing=0;
FEST.forEach(f=>$('fest').append(new Option(f[1],f[0])));
function fill(){const f=FEST.find(x=>x[0]===$('fest').value);$('ntitle').value=f[2];$('nmsg').value=f[3]}
function resetForm(){editing=0;const g=view==='greet';$('nform').reset();$('festBox').hidden=!g;$('nauto').checked=g;if(g)fill();
  $('nhead').textContent=g?'New greeting':'New notification';$('nsave').textContent=g?'Send greeting':'Send notification';$('ncancel').hidden=true}
const formData=()=>({id:editing||undefined,kind:view==='greet'?'greet':'note',fest:view==='greet'?$('fest').value:null,title:$('ntitle').value.trim(),msg:$('nmsg').value.trim(),link:$('nlink').value.trim(),auto:$('nauto').checked});
async function loadNotes(){const x=await api({notes:true});if(x){notes=x.notes;drawNotes()}}
function drawNotes(){
  const box=$('nlist'),kind=view==='greet'?'greet':'note',list=notes.filter(n=>n.kind===kind);box.textContent='';
  if(!list.length)box.append(el('p',kind==='greet'?'No active greetings.':'No active notifications.'));
  list.forEach(n=>{const c=el('div',undefined,'card'),two=el('div',undefined,'two'),ed=el('button','Edit','go'),del=el('button','Delete','red');
    c.append(el('b',n.title),el('p',n.msg));if(n.link)c.append(el('div','Link: '+n.link,'legend'));
    c.append(el('div',n.expires?'Auto deletes '+when(n.expires):'Stays until you delete it','legend'),two);two.append(ed,del);
    ed.onclick=()=>{editing=n.id;$('fest').value=n.fest||'newyear';$('ntitle').value=n.title;$('nmsg').value=n.msg;$('nlink').value=n.link||'';$('nauto').checked=!!n.expires;
      $('nhead').textContent='Edit';$('nsave').textContent='Save changes';$('ncancel').hidden=false;$('nform').scrollIntoView()};
    del.onclick=()=>askAction('Delete this notification?','This item will be removed for everyone.',async()=>{const x=await api({noteDelete:n.id});if(x){notes=x.notes;if(editing===n.id)resetForm();drawNotes();say('Deleted')}});
    box.append(c)})}
$('fest').onchange=fill;$('ncancel').onclick=resetForm;
$('npreview').onclick=()=>{if(window.PMNotice)PMNotice.preview(formData());else say('Preview is still loading')};
$('nform').onsubmit=async e=>{e.preventDefault();const was=editing;$('nsave').disabled=true;const x=await api({noteSave:formData()});$('nsave').disabled=false;
  if(x){notes=x.notes;resetForm();drawNotes();say(was?'Saved':'Sent')}};
$('sort').onchange=()=>load();

/* wiring */
function loginPopup(title,text){const shade=document.createElement('div');shade.className='modalShade loginPop';const box=document.createElement('div');box.className='modal';const h=document.createElement('h2'),p=document.createElement('p'),b=document.createElement('button');h.textContent=title;p.textContent=text;b.type='button';b.className='go wide';b.textContent='OK';b.onclick=()=>{shade.remove();$('key').focus()};box.append(h,p,b);shade.append(box);document.body.append(shade);b.focus()}
$('login').onsubmit=async e=>{e.preventDefault();const btn=$('loginBtn');if(btn.disabled)return;key=$('key').value.trim();btn.disabled=true;btn.classList.add('busy');btn.textContent='Signing in…';$('key').disabled=true;
let error='network';try{const x=await(await fetch('/bk/admin',{method:'POST',body:JSON.stringify({key:key,dashboard:true})})).json();if(x.ok){error='';dash=x}else error=x.error||'server'}catch(_){}
btn.disabled=false;btn.classList.remove('busy');btn.textContent='Sign in';$('key').disabled=false;
if(!error){adminLoginAt=Date.now();document.body.classList.remove('loginMode');$('key').value='';$('login').hidden=true;$('app').hidden=false;draw();return}
key='';if(error==='denied')loginPopup('Password galat hai','Sahi admin key daal kar dobara try karein.');else if(error==='network')loginPopup('Connection problem','Internet check karke dobara try karein.');else if(error==='server')loginPopup('Server error','D1 database ka DB binding check karein.');else loginPopup('Sign in band hai',error)};
$('menuBtn').onclick=()=>menu(true);$('shade').onclick=()=>menu(false);
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));
let binData=null,binSel=null;
const left=p=>Math.max(0,Math.ceil((p.deleted_at+binData.life-Date.now())/864e5));
async function loadBin(act,uid){const x=await api({bin:act||'list',uid});if(!x)return false;binData=x;drawBin();return true}
function drawBin(){if(!binData)return;const q=$('binq').value.trim().toLowerCase(),h=q.replace(/^pm-?/,'').replace(/-/g,'');
  const items=binData.items.filter(p=>!q||String(p.name).toLowerCase().includes(q)||(h&&p.uid.includes(h)));
  $('binCount').textContent=items.length+' of '+binData.items.length+' players. Deleted for ever after 30 days.';const box=$('binList');box.textContent='';
  if(!items.length)box.append(el('p',q?'No deleted player matches this search.':'Recycle bin is empty.'));
  for(const p of items){const b=el('button',undefined,'row'),t=el('span');t.append(el('b',p.name),el('small',gid(p.uid)+' · '+p.reason));b.append(t,el('em',left(p)+' days ›'));b.onclick=()=>openBin(p);box.append(b)}}
function openBin(p){binSel=p;const box=$('v-binone');box.textContent='';const card=el('div',undefined,'card'),back=el('button','← Back to recycle bin','wide'),g=p.g?JSON.parse(p.g):{};
  back.onclick=()=>go('bin');card.append(el('h2',p.name));
  ['ID: '+gid(p.uid),'Reason: '+p.reason,'Deleted: '+when(p.deleted_at),'Days left: '+left(p)].concat(G.map((id,i)=>{const d=g[id]||[0,''];return NAMES[i]+': level '+d[0]+', '+[...d[1]].reduce((t,c)=>t+ +c,0)+' stars'})).forEach(l=>card.append(el('p',l)));
  const act=(a,msg)=>async()=>{if(await loadBin(a,p.uid)){binSel=null;go('bin');say(msg)}},r=el('button','↩ Restore player','go wide'),d=el('button','🗑 Delete for ever','red wide');
  r.onclick=act('restore','Player restored');d.onclick=()=>askAction('Delete '+p.name+' for ever?','This cannot be undone.',act('erase','Player deleted'));
  card.append(r,d);box.append(back,card);go('binone')}
async function loadGraphs(){const x=await api({graphs:true});if(!x)return;const box=$('gBox');box.textContent='';
  const day=d=>dayText(d,{day:'numeric'}),sum=a=>a.reduce((t,v)=>t+v,0);
  const add=(id,title,labels,data,color,lines)=>{const card=el('div',undefined,'card'),c=el('div');c.id=id;card.append(el('h2',title),c);lines.forEach(l=>card.append(el('p',l,'legend')));box.append(card);chart(c,labels,[{name:title,color:color,data:data}],'bar')};
  const per=(id,title,f,color,line)=>add(id,title,NAMES,x.games.map(f),color,x.games.map((s,i)=>NAMES[i]+': '+line(s)));
  per('g1','Players in each game',s=>s.players,'#14e0e0',s=>s.players+' of '+x.total+' players ('+(x.total?Math.round(s.players/x.total*100):0)+'%)');
  per('g2','Levels completed',s=>s.levels,'#9d6bff',s=>s.levels+' levels, highest level '+s.best);
  per('g3','Average level',s=>s.players?Math.round(s.levels/s.players*10)/10:0,'#2fe38f',s=>'1-10: '+s.bands[0]+', 11-50: '+s.bands[1]+', 51-100: '+s.bands[2]+', 101-500: '+s.bands[3]+', 500+: '+s.bands[4]+' players');
  per('g4','Stars earned',s=>s.stars,'#ff9416',s=>s.stars+' stars, '+(s.levels?(s.stars/s.levels).toFixed(2):'0')+' per level');
  add('g5','Active players, 14 days',x.active.map(a=>day(a.day)),x.active.map(a=>a.n),'#2b8cff',['Today: '+x.active[13].n+'. Daily average: '+(sum(x.active.map(a=>a.n))/14).toFixed(1)]);
  add('g6','New players, 14 days',x.joined.map(a=>day(a.day)),x.joined.map(a=>a.n),'#b449f5',['Today: '+x.joined[13].n+'. Total in 14 days: '+sum(x.joined.map(a=>a.n))])}
$('gRefresh').onclick=async()=>{await loadGraphs();say('Graphs refreshed')};$('binq').oninput=drawBin;
$('logout').onclick=()=>location.reload();
$('back').onclick=()=>go(back);
$('range1').onchange=$('range2').onchange=$('range3').onchange=$('range4').onchange=draw;
$('q').oninput=()=>{clearTimeout(timer);timer=setTimeout(load,350)};$('bq').oninput=drawBlocked;$('more').onclick=()=>load(true);
setInterval(()=>{if(key&&!document.hidden&&!$('app').hidden&&(view==='home'||view==='activity'))refresh(true)},15000);

</script>
<script src="/notice.js" data-preview></script>
`;

/* ---------- recovery key (works even if the phone is lost) ---------- */
// A new key replaces the old one. The player must keep it safe and private.
async function newKey(db, b) {
  if (!await owner(db, b)) return fail('owner');
  const blocked = await playerBlocked(db, b.uid); if (blocked) return blocked;
  const secret = random(24);
  await db.prepare('INSERT INTO rkeys (uid,h) VALUES (?1,?2) ON CONFLICT(uid) DO UPDATE SET h=?2')
    .bind(b.uid, await sha(secret)).run();
  return reply({ ok: true, key: 'RK-' + secret.match(/.{6}/g).join('-') });
}
async function recover(db, b, ip) {
  if (!isUid(b.dk)) return fail('bad');
  const id = short(b.id, '(PM|PT)'), keys = await lockKeys(ip, id);
  const until = await blockedUntil(db, keys); if (until) return fail('blocked', { until });
  const k = await db.prepare('SELECT uid,created FROM akeys WHERE k=?').bind(short(b.key, 'RK')).first();
  if (!k || k.uid.slice(0, 12).toUpperCase() !== id) return wrong(db, keys);
  if (Date.now() > k.created + RKEY_LIFE) return fail('expired');
  const blocked = await playerBlocked(db, k.uid); if (blocked) return blocked;
  const used = await db.prepare('DELETE FROM akeys WHERE uid=? RETURNING uid').bind(k.uid).all();
  if (!used.results.length) return fail('wrong');
  await db.prepare('UPDATE owners SET dk=? WHERE uid=?').bind(await sha(b.dk), k.uid).run(); // old phone loses access
  await db.prepare('UPDATE codes SET status=3 WHERE uid=? AND status<>2').bind(k.uid).run();
  const temp = isUid(b.cur) ? await db.prepare('SELECT name FROM owners WHERE uid=?').bind(b.cur).first() : null;
  const who = await db.prepare('SELECT name FROM owners WHERE uid=?').bind(k.uid).first();
  await history(db,k.uid,'rkey',{action:'Used to restore',name:who && who.name,tempName:temp && temp.name,tempId:temp ? 'PM-' + b.cur.slice(0,12).toUpperCase() : '',device:String(b.device || '').slice(0,160),country:String(b.cc || '').slice(0,3),at:Date.now()});
  await history(db,k.uid,'restore',{mode:'key',restoredAt:Date.now(),deviceType:'device_to_device'});
  await dropTemp(db, b.cur, b.dk, k.uid);
  const own = await db.prepare('SELECT * FROM owners WHERE uid=?').bind(k.uid).first();
  return reply({ ok: true, uid: k.uid, name: own.name, nameAt: own.name_at, save: await readSave(db, k.uid) });
}

/* ---------- create a code (on the old device) ---------- */
async function create(db, b) {
  const now = Date.now(), g = progress(b.g);
  let name = cleanName(b.name);
  if (await db.prepare('SELECT uid FROM deleted_players WHERE uid=?').bind(b.uid).first()) return fail('deleted');
  const mode = b.mode === 'self' ? 'self' : 'move';
  if (!isUid(b.uid) || !isUid(b.dk) || !name || !g || (mode === 'self' && !isFp(b.fp))) return fail('bad');
  const dk = await sha(b.dk);
  const own = await db.prepare('SELECT * FROM owners WHERE uid=?').bind(b.uid).first();
  if (own && own.dk !== dk) return fail('owner');
  const blocked = await playerBlocked(db, b.uid); if (blocked) return blocked;
  const perm = await permissions(db,b.uid);
  if (perm.backup_block_until > now) return fail('backup_blocked',{until:perm.backup_block_until});
  const mark = own ? await markOf(db, b.uid) : null;
  if (mark && mark.old_name === name) name = own.name;
  let nameAt = own ? own.name_at : Math.max(0, Math.min(now, +b.nameAt || 0)); // the server date wins, so admin changes stay
  const changingName = !!own && own.name !== name;
  const nameChangeAllowed = changingName && (now - nameAt >= NAME_GAP || perm.name_allowed);
  if (nameChangeAllowed) { nameAt = now; if(perm.name_allowed) await db.prepare('UPDATE player_permissions SET name_allowed=0 WHERE uid=?').bind(b.uid).run(); await history(db,b.uid,'name_change',{oldName:own.name,newName:name,source:'player_backup',device:b.dev,place:b.place}); }
  if (nameAt && now < nameAt + NAME_GAP) {
    if (own) await db.prepare('UPDATE owners SET name=?, name_at=? WHERE uid=?').bind(name, nameAt, b.uid).run();
    return fail('name', { until: nameAt + NAME_GAP });
  }
  await db.prepare('INSERT OR IGNORE INTO owners (uid,dk,name,name_at,code_at) VALUES (?,?,?,?,0)').bind(b.uid, dk, name, nameAt).run();
  // only one request can take this month's code
  const took = await db.prepare('UPDATE owners SET code_at=?1, name=?2, name_at=?3 WHERE uid=?4 AND dk=?5 AND (code_at<=?6 OR ?7=1)')
    .bind(now, name, nameAt, b.uid, dk, now - CODE_GAP, perm.backup_allowed ? 1 : 0).run();
  if (!took.meta.changes) {
    const o = await db.prepare('SELECT code_at FROM owners WHERE uid=?').bind(b.uid).first();
    return fail('wait', { until: o.code_at + CODE_GAP });
  }
  if (perm.backup_allowed) await db.prepare('UPDATE player_permissions SET backup_allowed=0 WHERE uid=?').bind(b.uid).run();
  const secret = random(30), k = hex(8);
  await db.prepare('INSERT INTO codes (k,h,uid,name,mode,fp,g,name_at,dk_old,created,status) VALUES (?,?,?,?,?,?,?,?,?,?,0)')
    .bind(k, await sha(secret), b.uid, name, mode, mode === 'self' ? JSON.stringify(b.fp) : null, g, nameAt, dk, now).run();
  await history(db,b.uid,'backup',{mode,created:now,expires:now+lifeOf(mode),codeId:k,device:b.dev,place:b.place,name});
  return reply({ ok: true, k, code: 'PM4-' + secret.match(/.{6}/g).join('-'), x: now + lifeOf(mode), life: lifeOf(mode), name });
}

async function update(db, b) {
  const g = progress(b.g);
  if (!g) return fail('bad');
  const r = await db.prepare('UPDATE codes SET g=? WHERE k=? AND uid=? AND dk_old=? AND status=0 AND created>?')
    .bind(g, String(b.k), String(b.uid), await sha(String(b.dk)), Date.now() - SELF_LIFE).run();
  return reply({ ok: r.meta.changes > 0 });
}

/* ---------- restore (on the new or same device) ---------- */
// status: 0 new, 1 restored, 2 old device reset, 3 finished
async function open(db, b, ip) {
  const name = cleanName(b.name), id = clean(b.id).replace(/[^0-9A-Z]/g, '').replace(/^(PM|PT)/, '');
  const secret = clean(b.code).replace(/^PM4-?/, '').replace(/-/g, '');
  const given = id.length === 12 ? id : '';
  let keys = await lockKeys(ip, given);
  let until = await blockedUntil(db, keys);
  if (until) return { res: fail('blocked', { until }) };
  const c = await db.prepare('SELECT * FROM codes WHERE h=?').bind(await sha(secret)).first();
  if (c) { const blocked = await playerBlocked(db, c.uid); if (blocked) return { res: blocked }; const perm=await permissions(db,c.uid); if(perm.restore_block_until>Date.now()) return {res:fail('restore_blocked',{until:perm.restore_block_until})}; }
  if (c && !given) {
    keys = await lockKeys(ip, c.uid.slice(0, 12).toUpperCase());
    until = await blockedUntil(db, keys);
    if (until) return { res: fail('blocked', { until }) };
  }
  if (!given) return { res: fail('needid') };
  if (!c || c.uid.slice(0, 12).toUpperCase() !== given) return { res: await wrong(db, keys) };
  if (c.mode === 'move' && !given) return { res: fail('needid') };
  if (c.mode === 'move' && isUid(b.dk) && await sha(b.dk) === c.dk_old) return { res: fail('samedevice') };
  if (c.mode === 'self') {
    const saved = JSON.parse(c.fp), now = isFp(b.fp) ? b.fp : [];
    if (saved.filter((x, i) => x === now[i]).length < 4) return { res: fail('device') };
  }
  if (c.status !== 0) return { res: fail('used') };
  if (Date.now() > c.created + lifeOf(c.mode)) return { res: fail('expired') };
  return { c };
}

async function check(db, b, ip) {
  const { c, res } = await open(db, b, ip);
  if (res) return res;
  return reply({ ok: true, d: {
    v: 3, u: c.uid, n: c.name, a: c.name_at, i: c.created, x: c.created + lifeOf(c.mode), k: c.k,
    g: JSON.parse(c.g), m: c.mode, f: c.fp ? JSON.parse(c.fp) : null
  } });
}

async function newTc(db, k) {
  const tc = 'TC-' + random(10);
  await db.prepare('UPDATE codes SET tc=?, tc_x=? WHERE k=?').bind(await sha(tc.slice(3)), Date.now() + CODE_LIFE, k).run();
  return tc;
}

async function confirm(db, b, ip) {
  const { c, res } = await open(db, b, ip);
  if (res) return res;
  if (!isUid(b.dk)) return fail('bad');
  const dk = await sha(b.dk), same = c.mode === 'self' || dk === c.dk_old;
  const used = await db.prepare('UPDATE codes SET status=?, dk_new=? WHERE k=? AND status=0').bind(same ? 3 : 1, dk, c.k).run();
  if (!used.meta.changes) return fail('used');
  if (!same) {
    await history(db,c.uid,'restore_try',{ codeId: c.k, device: b.dev, place: b.place, name: c.name, tempId: pid(b.cur), tempName: ((await db.prepare('SELECT name FROM owners WHERE uid=?').bind(String(b.cur || '')).first()) || {}).name || '' });
    return reply({ ok: true, rel: await newTc(db, c.k) }); // waits for the old phone
  }
  const nameOf = async id => ((await db.prepare('SELECT name FROM owners WHERE uid=?').bind(String(id || '')).first()) || {}).name || '';
  const meta = { codeId: c.k, device: b.dev, place: b.place, name: c.name, tempId: pid(b.cur), tempName: await nameOf(b.cur) };
  await history(db,c.uid,'restore_try',meta);
  await dropTemp(db, b.cur, b.dk, c.uid);
  await db.prepare('UPDATE owners SET dk=?, name=?, name_at=MAX(name_at,?) WHERE uid=?').bind(dk, c.name, c.name_at, c.uid).run(); // this device now owns the Player ID
  await history(db,c.uid,'restore',{mode:c.mode,restoredAt:Date.now(),deviceType:same?'same_device':'device_to_device',backupCreated:c.created,backupId:c.k});
  return reply({ ok: true, rel: same ? '' : await newTc(db, c.k) });
}

const short = (s, p) => clean(s).replace(/[^0-9A-Z]/g, '').replace(new RegExp('^' + p), '');

async function codeById(db, k) { return db.prepare('SELECT * FROM codes WHERE k=?').bind(String(k)).first(); }

async function rel(db, b) {      // new device asks for a fresh Transfer-complete code
  const c = await codeById(db, b.k);
  if (!c || c.status === 0 || c.status === 3 || c.dk_new !== await sha(String(b.dk))) return fail('bad');
  return reply({ ok: true, rel: await newTc(db, c.k) });
}
// two-phone restore: TC (new shows) -> AC (old shows) -> LS (new shows) -> old confirms
const OPEN_STEPS = [1, 4, 5];
async function nextStep(db, c, prefix, status) {
  const code = prefix + '-' + random(10);
  const r = await db.prepare('UPDATE codes SET status=?, tc=?, tc_x=? WHERE k=? AND status=?').bind(status, await sha(code.slice(3)), Date.now() + CODE_LIFE, c.k, c.status).run();
  return r.meta.changes ? code : '';
}
// the server save must hold the moved levels, or the new phone restarts with an older save
async function keepMoved(db, uid, moved) {
  const old = await readSave(db, uid), out = {};
  for (const id of GAMES) {
    const a = (old && old.g[id]) || [0, ''], n = moved[id] || [0, ''], done = Math.max(a[0], n[0]);
    out[id] = [done, Array.from({ length: done }, (_, i) => Math.max(+a[1][i] || 0, +n[1][i] || 0)).join('')];
  }
  const g = JSON.stringify(out);
  await db.prepare('INSERT INTO cloud (uid,g,data,adm,updated) VALUES (?1,?2,?3,0,?4) ON CONFLICT(uid) DO UPDATE SET g=?2, updated=?4').bind(uid, g, '{}', Date.now()).run();
  await db.prepare('UPDATE codes SET g=? WHERE uid=? AND status=2').bind(g, uid).run();
  await toBoard(db, uid);
}
async function transfer(db, b) { // old device
  const c = await codeById(db, b.k), dk = await sha(String(b.dk));
  if (!c) return fail('wrong');
  if (b.cancel) { // either phone may stop an unfinished restore; the 30-day wait is given back
    if (c.dk_old !== dk && c.dk_new !== dk) return fail('wrong');
    if (c.status === 2) return reply({ ok: true, done: true });
    if (OPEN_STEPS.includes(c.status)) { await db.prepare('UPDATE codes SET status=3 WHERE k=?').bind(c.k).run(); await db.prepare('UPDATE owners SET code_at=0 WHERE uid=?').bind(c.uid).run(); }
    return reply({ ok: true });
  }
  if (c.dk_old !== dk) return fail('wrong');
  const stage = c.status === 1 ? 'TC' : c.status === 5 ? 'LS' : '';
  if (!stage || c.tc !== await sha(short(b.code, stage))) return fail('wrong');
  if (Date.now() > c.tc_x) return fail('expired');
  if (stage === 'TC') { const ac = await nextStep(db, c, 'AC', 4); return ac ? reply({ ok: true, ac }) : fail('used'); }
  if (!b.commit) return reply({ ok: true });
  const g = progress(b.g);
  const moved = await db.prepare('UPDATE codes SET status=2, g=COALESCE(?,g) WHERE k=? AND status=5').bind(g, c.k).run();
  if (!moved.meta.changes) return fail('used');
  await db.prepare('UPDATE owners SET dk=?, name_at=MAX(name_at,?) WHERE uid=?').bind(c.dk_new, c.name_at, c.uid).run();
  await keepMoved(db, c.uid, JSON.parse(g || c.g));
  await history(db,c.uid,'restore',{mode:c.mode,restoredAt:Date.now(),deviceType:'device_to_device',backupCreated:c.created,backupId:c.k,oldDevice:b.dev,oldPlace:b.place});
  return reply({ ok: true });
}
async function done(db, b) {     // new device
  const c = await codeById(db, b.k);
  if (!c || c.dk_new !== await sha(String(b.dk))) return fail('wrong');
  if (b.poll) {
    if (c.status !== 2) return fail(OPEN_STEPS.includes(c.status) ? 'waiting' : 'wrong');
    await dropTemp(db, b.cur, b.dk, c.uid);
    return reply({ ok: true, d: { v: 3, u: c.uid, n: c.name, a: c.name_at, i: c.created, x: c.created + CODE_LIFE, k: c.k, g: JSON.parse(c.g), m: c.mode, f: null } });
  }
  if (c.status !== 4 || c.tc !== await sha(short(b.code, 'AC'))) return fail('wrong');
  if (Date.now() > c.tc_x) return fail('expired');
  const ls = await nextStep(db, c, 'LS', 5);
  return ls ? reply({ ok: true, ls }) : fail('used');
}

const ROUTES = { '/bk/name': nameCheck, '/bk/player': player, '/bk/save': save, '/bk/admin': admin, '/bk/ping': ping, '/bk/load': load, '/bk/key': newKey, '/bk/recover': recover, '/bk/create': create, '/bk/update': update, '/bk/check': check, '/bk/confirm': confirm, '/bk/rel': rel, '/bk/transfer': transfer, '/bk/done': done };
let ready = false;

const pid = uid => isUid(uid) ? 'PM-' + uid.slice(0, 12).toUpperCase() : '';
function placeOf(r) {
  const c = r.cf || {};
  return [c.city, c.region, c.postalCode, c.country || r.headers.get('CF-IPCountry')].filter(Boolean).join(', ').slice(0, 120);
}
function deviceOf(r) {
  const ua = r.headers.get('User-Agent') || '', os = (ua.match(/Android [\d.]+(; [^;)]+)?|iPhone|iPad|Windows|Mac OS X|Linux/) || ['Unknown device'])[0].replace('; ', ' · ').replace(/ Build.*| · K$/, '');
  return os.slice(0, 80);
}
export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: HEADERS });
    const path = new URL(request.url).pathname;
    const origin = request.headers.get('Origin');
    const allowed = ['https://nexplaygames.pages.dev', new URL(request.url).origin];
    if (request.method === 'POST' && !allowed.includes(origin)) return reply({ error: 'denied' }, 403);
    if (request.method === 'GET' && path === '/admin') return new Response(PAGE, { headers: { 'Content-Type': 'text/html;charset=utf-8' } });
    if (request.method === 'GET' && path === '/notice.js') return new Response(CLIENT, { headers: { 'Content-Type': 'text/javascript;charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' } });
    const notices = request.method === 'GET' && path === '/notices';
    const board = request.method === 'GET' && (path === '/lb/top' ? 0 : path === '/lb/previous' ? 1 : null);
    const health = request.method === 'GET' && path === '/health';
    const maintenance = request.method === 'GET' && path === '/bk/status';
    const route = request.method === 'POST' && Object.hasOwn(ROUTES, path) && ROUTES[path];
    if (!notices && !health && !maintenance && !route && !Number.isInteger(board)) return reply({ error: 'not found' }, 404);
    try {
      if (!ready) { for (const q of SCHEMA) await env.DB.prepare(q).run(); try { await env.DB.prepare('ALTER TABLE player_control ADD COLUMN first_seen INTEGER').run(); } catch (_) {} await env.DB.prepare('UPDATE player_control SET first_seen=last_seen WHERE first_seen IS NULL AND last_seen IS NOT NULL').run(); ready = true; }
      if (Number.isInteger(board)) return await top(env.DB, week() - board);
      if (notices) return reply({ ok: true, notices: (await liveNotices(env.DB)).reverse() });
      if (health) return reply({ ok: true, db: true });
      if (maintenance) return await maintenanceStatus(env.DB);
      const text = await request.text();
      if (text.length > MAX_BODY) return fail('bad');
      let body;
      try { body = JSON.parse(text); } catch { return fail('bad'); }
      return await route(env.DB, { ...(body || {}), cc: request.headers.get('CF-IPCountry') || '', dev: deviceOf(request), place: placeOf(request) }, request.headers.get('CF-Connecting-IP') || '', env);
    } catch (e) {
      console.log(e.message);
      return reply({ ok: false, db: !!env.DB && ready, error: 'server' }, 500);
    }
  }
};
