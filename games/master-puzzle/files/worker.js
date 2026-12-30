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
const LOCKS = [...GAMES, 'menu', 'full'];        // 'menu' locks the in-game menu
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
  'CREATE TABLE IF NOT EXISTS gifts (id TEXT, uid TEXT, amt INTEGER, at INTEGER, PRIMARY KEY (id, uid))',
  'CREATE TABLE IF NOT EXISTS lb_state (wk INTEGER PRIMARY KEY, off INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS lb_all_state (id INTEGER PRIMARY KEY CHECK(id=1), off INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS lb_snooze (uid TEXT PRIMARY KEY, deleted_at INTEGER NOT NULL, until_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS bin (uid TEXT PRIMARY KEY, name TEXT, deleted_at INTEGER NOT NULL, reason TEXT)',
  'CREATE TABLE IF NOT EXISTS dropped_temp (uid TEXT PRIMARY KEY)',
  'CREATE TABLE IF NOT EXISTS swap (uid TEXT, dk TEXT, old TEXT, PRIMARY KEY (uid, dk))',
  'CREATE TABLE IF NOT EXISTS retired (uid TEXT PRIMARY KEY, at INTEGER NOT NULL)',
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
  'CREATE TABLE IF NOT EXISTS lb_admin (wk INTEGER NOT NULL, uid TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, pos INTEGER, hidden_at INTEGER, PRIMARY KEY (wk, uid))',
  // notifications and greetings shown once inside the game
  'CREATE TABLE IF NOT EXISTS notices (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, msg TEXT NOT NULL, link TEXT, fest TEXT, created INTEGER NOT NULL, expires INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS notice_seen (id INTEGER, uid TEXT, at INTEGER, PRIMARY KEY (id, uid))',
  'CREATE TABLE IF NOT EXISTS sec_log (k TEXT PRIMARY KEY, ip TEXT, uid TEXT, reason TEXT, path TEXT, n INTEGER, at INTEGER)',
  'CREATE TABLE IF NOT EXISTS ip_block (ip TEXT PRIMARY KEY, at INTEGER)',
  'CREATE TABLE IF NOT EXISTS shield (k TEXT PRIMARY KEY, v INTEGER)',
  'CREATE TABLE IF NOT EXISTS geo (uid TEXT PRIMARY KEY, cc TEXT, region TEXT, city TEXT, ip TEXT, at INTEGER)',
  'CREATE TABLE IF NOT EXISTS traffic (day INTEGER, cc TEXT, n INTEGER, PRIMARY KEY (day, cc))',
  'CREATE TABLE IF NOT EXISTS cc_block (cc TEXT PRIMARY KEY)',
  'CREATE TABLE IF NOT EXISTS setting (k TEXT PRIMARY KEY, v TEXT)',
  'CREATE TABLE IF NOT EXISTS watch (uid TEXT PRIMARY KEY)',
  'CREATE TABLE IF NOT EXISTS pcodes (code TEXT PRIMARY KEY, maker TEXT, amt INTEGER, made INTEGER, user TEXT, used_at INTEGER, status INTEGER)',
  'CREATE TABLE IF NOT EXISTS rperm (uid TEXT PRIMARY KEY, gen INTEGER NOT NULL DEFAULT 0, red INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS rblock (uid TEXT PRIMARY KEY, gen INTEGER NOT NULL DEFAULT 0, red INTEGER NOT NULL DEFAULT 0, shop INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS price_log (id INTEGER PRIMARY KEY AUTOINCREMENT, item TEXT, kind TEXT, old INTEGER, new INTEGER, at INTEGER, start INTEGER, endt INTEGER)',
  'CREATE TABLE IF NOT EXISTS coins (uid TEXT PRIMARY KEY, bal INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS coin_log (uid TEXT, ref TEXT, amt INTEGER, at INTEGER, PRIMARY KEY (uid, ref))',
  'CREATE TABLE IF NOT EXISTS streak (uid TEXT PRIMARY KEY, n INTEGER, last INTEGER, box INTEGER, total INTEGER)',
  'CREATE TABLE IF NOT EXISTS answer (uid TEXT, q TEXT, a TEXT, at INTEGER, PRIMARY KEY (uid, q))',
  'CREATE TABLE IF NOT EXISTS game_lock (uid TEXT, g TEXT, at INTEGER, PRIMARY KEY (uid, g))',
  'CREATE TABLE IF NOT EXISTS temp_ban (uid TEXT PRIMARY KEY, until INTEGER)',
  'CREATE TABLE IF NOT EXISTS pnote (uid TEXT PRIMARY KEY, note TEXT)',
  'CREATE TABLE IF NOT EXISTS welcome (id INTEGER PRIMARY KEY, title TEXT, msg TEXT)',
  'CREATE TABLE IF NOT EXISTS cheat_flag (uid TEXT, at INTEGER, why TEXT)',
  'CREATE TABLE IF NOT EXISTS seen_ip (uid TEXT, ip TEXT, city TEXT, at INTEGER, PRIMARY KEY (uid, ip))',
  'CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT, ip TEXT, place TEXT, device TEXT, at INTEGER)'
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
// restore: one wrong try = this phone / network waits 1 hour (the owner of the ID is never locked by others)
const rsKeys = async (ip, dk) => [{ key: await sha('rsip|' + ip) }, { key: await sha('rsdk|' + dk) }];
async function rsWrong(db, keys) {
  const until = Date.now() + 36e5;
  for (const k of keys) await db.prepare('INSERT OR REPLACE INTO locks (key,fails,until_at,seen) VALUES (?,1,?,?)').bind(k.key, until, Date.now()).run();
  return fail('blocked', { until });
}
// another player's code: the profile that tried is blocked for 30 days (admin can allow earlier)
async function rsOther(db, uid) {
  const until = Date.now() + 30 * DAY;
  if (isUid(uid)) { await permissions(db, uid); await db.prepare('UPDATE player_permissions SET restore_block_until=? WHERE uid=?').bind(until, uid).run(); await history(db, uid, 'permission', { restoreBlockedUntil: until, why: 'Tried another profile' }); }
  return fail('restore_blocked', { until });
}
async function rsMine(db, uid) {
  const r = isUid(uid) && await db.prepare('SELECT restore_block_until AS u FROM player_permissions WHERE uid=?').bind(uid).first();
  return r && r.u > Date.now() ? fail('restore_blocked', { until: r.u }) : null;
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
  if (isUid(keep)) await db.prepare('DELETE FROM retired WHERE uid=?').bind(keep).run(); // restored again: active again
  if (isUid(keep)) await db.prepare('DELETE FROM dropped_temp WHERE uid=?').bind(keep).run();
  if (!isUid(tempUid) || tempUid === keep) return;
  if (!await db.prepare('SELECT uid FROM owners WHERE uid=? AND dk=?').bind(tempUid, await sha(String(dk))).first()) return;
  if (await db.prepare('SELECT uid FROM player_control WHERE uid=? AND blocked=1').bind(tempUid).first()) return;
  // deactivated now, deleted after 3 days (the admin can delete it sooner)
  for (const t of ['board', 'codes', 'rkeys', 'akeys'])
    await db.prepare('DELETE FROM ' + t + ' WHERE uid=?').bind(tempUid).run();
  await db.prepare('INSERT OR IGNORE INTO retired (uid,at) VALUES (?,?)').bind(tempUid, Date.now()).run();
  if (isUid(keep)) await db.prepare('INSERT OR REPLACE INTO swap (uid,dk,old) VALUES (?,?,?)').bind(keep, await sha(String(dk)), tempUid).run(); // to give this phone its own profile back
  await db.prepare('INSERT OR IGNORE INTO dropped_temp (uid) VALUES (?)').bind(tempUid).run();
}
async function sweepRetired(db) {
  const old = (await db.prepare('SELECT uid FROM retired WHERE at<? AND uid NOT IN (SELECT uid FROM bin) LIMIT 20').bind(Date.now() - 3 * DAY).all()).results;
  for (const p of old) await toBin(db, p.uid, 'Replaced after restore');
}
// one phone, two accounts: an account not used for 3 days is removed, the active one stays
// one phone, two accounts: the last used one stays; older ones are Duplicate after 1 day, binned after 3
async function duplicates(db) {
  const rows = () => db.prepare("SELECT o.uid,o.name,o.dk,c.first_seen,c.last_seen,c.blocked,COALESCE(k.bal,0) coins FROM owners o JOIN player_control c ON c.uid=o.uid LEFT JOIN coins k ON k.uid=o.uid WHERE o.uid NOT IN (SELECT uid FROM bin) AND o.uid NOT IN (SELECT uid FROM retired) AND o.dk IN (SELECT dk FROM owners WHERE uid NOT IN (SELECT uid FROM bin) GROUP BY dk HAVING COUNT(*)>1) ORDER BY o.dk,c.last_seen DESC").all().then(r => r.results);
  const newest = new Map(), items = [], now = Date.now();
  for (const r of await rows()) {
    const main = newest.get(r.dk);
    if (!main) { newest.set(r.dk, r); continue; }
    if (r.last_seen >= now - DAY) continue;
    if (!r.blocked && r.last_seen < now - 30 * DAY) { await toBin(db, r.uid, 'Duplicate account'); continue; }
    const { dk: a, ...old } = r, { dk: b, ...cur } = main;
    items.push({ old, now: cur });
  }
  return items;
}
async function dropOld(db, uid, dk) {
  await sweepRetired(db);
  await duplicates(db);
}
async function player(db, b) {
  const now = Date.now(), name = cleanName(b.name);
  if (!isUid(b.uid) || !isUid(b.dk) || !name) return fail('bad');
  if (await db.prepare('SELECT uid FROM deleted_players WHERE uid=?').bind(b.uid).first()) return fail('deleted');
  if (await db.prepare('SELECT uid FROM dropped_temp WHERE uid=?').bind(b.uid).first()) return fail('dropped');
  const dk = await sha(b.dk);
  if (!await db.prepare('SELECT uid FROM owners WHERE uid=?').bind(b.uid).first() && await nameTaken(db, name, b.uid)) return taken(db, name, b.uid);
  await db.prepare('INSERT OR IGNORE INTO owners (uid,dk,name,name_at,code_at) VALUES (?,?,?,?,0)')
    .bind(b.uid, dk, name, Math.max(0, Math.min(now, +b.nameAt || 0))).run().then(async r => {
      const w = r.meta.changes && await db.prepare('SELECT title,msg FROM welcome WHERE id=1').first();
      if (w) await db.prepare("INSERT INTO notices (kind,title,msg,created,expires,target) VALUES ('note',?,?,?,?,?)").bind(w.title, w.msg, Date.now(), Date.now() + 7 * DAY, ',' + b.uid + ',').run();
    });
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

/* ---------- coins (the server keeps the balance) ---------- */
// ref is unique per player, so the same reward can never be paid twice
async function coinAdd(db, uid, ref, amt) {
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO coin_log (uid,ref,amt,at) VALUES (?,?,?,?)').bind(uid, ref, amt, Date.now()),
    db.prepare('INSERT INTO coins (uid,bal) SELECT ?1,MAX(0,?2) WHERE changes()>0 ON CONFLICT(uid) DO UPDATE SET bal=MAX(0,bal+?2)').bind(uid, amt)]);
}
// unused player codes end after 30 days (or on cancel) and the coins go back to the maker
const PCODE_LIFE = 30 * DAY;
async function expireCodes(db) {
  const { results } = await db.prepare('UPDATE pcodes SET status=2, used_at=made+?1 WHERE status=0 AND made<=?2 RETURNING code, maker, amt').bind(PCODE_LIFE, Date.now() - PCODE_LIFE).all();
  for (const x of results) await coinAdd(db, x.maker, 'refund:' + x.code, x.amt);
}
async function coinCfg(db) {
  const m = Object.fromEntries((await db.prepare("SELECT k,v FROM setting WHERE substr(k,1,2)='c_'").all()).results.map(x => [x.k, x.v]));
  if (!m.c_pv2 && (await db.prepare("INSERT OR IGNORE INTO setting (k,v) VALUES ('c_pv2','1')").run()).meta.changes) {
    const half = v => clampPrice(v / 2);
    for (const k of ['c_prices', 'c_isale']) { if (!m[k]) continue; const o = JSON.parse(m[k]);
      for (const id in o) if (id !== 'hint:0') { if (typeof o[id] === 'number') o[id] = half(o[id]); else o[id].p = half(o[id].p); }
      m[k] = JSON.stringify(o); await db.prepare('UPDATE setting SET v=? WHERE k=?').bind(m[k], k).run(); }
  }
  const n = (k, d) => m[k] === undefined ? d : parseInt(m[k], 10);
  const t = Date.now(), sale = n('c_saleend', 0) > t ? n('c_sale', 0) : 0;
  return { sale, saleEnd: n('c_saleend', 0), x2End: n('c_x2end', 0), login: n('c_login', 0), welcome: n('c_welcome', 0), welcomeAt: n('c_welcomeat', 0), r7On: n('c_r7on', 0), r7: (m.c_r7 || '500,700,900,1100,1300,1500,1700').split(',').map(Number),
    hide: (m.c_hide || '').split(',').filter(Boolean), prices: JSON.parse(m.c_prices || '{}'), isale: Object.fromEntries(Object.entries(JSON.parse(m.c_isale || '{}')).filter(([, v]) => typeof v === 'number' || (v.start <= t && v.end > t)).map(([k, v]) => [k, typeof v === 'number' ? v : v.p])), saleRaw: JSON.parse(m.c_isale || '{}'), share: n('c_share', 150), p2p: m.c_p2p !== 'off', price: Math.min(n('c_price', 50), (v => v && v.start <= t && v.end > t ? v.p : Infinity)(JSON.parse(m.c_isale || '{}')['hint:0'])), fullPrice: n('c_price', 50), shop: m.c_shop !== 'off', rate: n('c_rate', 100), daily: n('c_daily', 1000), streak: n('c_streak', 1000), star: n('c_star', 20) };
}
const fitPrice=v=>{const h=v/2;return Math.max(200,Math.min(12000,Math.floor((h<=4000?h:4000+8000*Math.log(h/4000)/Math.log(122500/4000))/50)*50))};
const clampPrice=v=>Math.max(200,Math.min(12000,Math.round(v)));
const NEW_AT={icon:176,font:125,frame:150};const up20=v=>Math.min(12000,Math.round(v*1.2/10)*10);
const basePrice = item => { const [t, x] = item.split(':'), i = +x; return i >= NEW_AT[t] ? 7000 + 750 * (i - NEW_AT[t]) : up20(fitPrice(rawPrice(item))); };
const rawPrice = item => { const [t, x] = item.split(':'), i = +x;
  if (t === 'icon' && i >= 151) return 15000 + 2500 * (i - 151);
  if (t === 'font' && i >= 105) return 10000 + 2000 * (i - 105);
  if (t === 'frame' && i >= 125) return 20000 + 3000 * (i - 125);
  if (t === 'icon' && i >= 127) return 500 + 50 * (i - 127);
  if (t === 'font' && i >= 90) return 600 + 60 * (i - 90);
  if (t === 'frame' && i >= 110) return 800 + 80 * (i - 110);
  return oldPrice(t, i) / 2; };
const oldPrice = (t, i) => {
  if (t === 'icon' && i >= 87) return 100000 + 10000 * (i - 87);
  if (t === 'font' && i >= 45) return 40000 + 3000 * (i - 45);
  if (t === 'frame' && i >= 65) return 80000 + 8000 * (i - 65);
  if (t === 'icon' && i >= 80) return 50000 + 5000 * (i - 80);
  if (t === 'icon' && i >= 60) return 20000 + 1500 * (i - 60);
  if (t === 'font' && i >= 30) return 15000 + 1000 * (i - 30);
  if (t === 'frame' && i >= 50) return 30000 + 3000 * (i - 50);
  if ((t === 'icon' && i >= 40) || (t === 'frame' && i >= 30)) return 5000 + 1000 * (i - (t === 'icon' ? 40 : 30));
  return { icon: 2000 + 250 * i, font: 2000 + 200 * i, frame: 3000 + 500 * i }[t]; };
const blocks = async (db, uid) => await db.prepare('SELECT gen,red,shop FROM rblock WHERE uid=?').bind(uid).first() || { gen: 0, red: 0, shop: 0 };
// pages this player cannot use: page lock (all or single) and menu lock. Checked on the server, so an old or edited game cannot get past it.
async function lockedFor(db, uid) {
  const rows = (await db.prepare('SELECT v FROM setting WHERE k IN (?,?)').bind('ph_all', 'ph_' + String(uid || '')).all()).results;
  const pages = new Set(rows.map(x => String(x.v).split('|')).filter(v => v[0] && +v[1] > Date.now() - 5184000000).flatMap(v => v[0].split(',')));
  const menu = !!await db.prepare("SELECT 1 FROM game_lock WHERE g='menu' AND (uid='*' OR (uid=? AND at>unixepoch()*1000-5184000000))").bind(String(uid || '')).first();
  return p => menu || pages.has(p);
}
const isItem = s => { const m = /^(icon|font|frame):(\d{1,3})$/.exec(String(s)); return !!m && +m[2] < { icon: 181, font: 130, frame: 155 }[m[1]]; };
const giftAdd = (db, id, uid, amt) => db.prepare('INSERT OR REPLACE INTO gifts (id,uid,amt,at) VALUES (?,?,?,?)').bind(id, uid, amt, Date.now()).run();
const ACH = [
  ["bl0","Legendary Warrior","⚡","Complete 150 Power Connect levels","lb",150],
  ["bl1","Ultimate Champion","⚡","Complete 200 Power Connect levels","lb",200],
  ["bl2","God of War","⚡","Complete 250 Power Connect levels","lb",250],
  ["bl3","Shadow Hunter","⚡","Complete 300 Power Connect levels","lb",300],
  ["bl4","Elite Assassin","⚡","Complete 350 Power Connect levels","lb",350],
  ["bl5","Unstoppable Force","⚡","Complete 400 Power Connect levels","lb",400],
  ["bl6","Golden Legend","⚡","Complete 425 Power Connect levels","lb",425],
  ["bl7","Mastermind","⚡","Complete 450 Power Connect levels","lb",450],
  ["bl8","Fearless Fighter","⚡","Complete 475 Power Connect levels","lb",475],
  ["bl9","Immortal King","⚡","Complete 500 Power Connect levels","lb",500],
  ["bs200","Supreme Conqueror","🌟","Earn 600 stars in Power Connect","sb",600],
  ["bs500","Diamond Soul","🌟","Earn 900 stars in Power Connect","sb",900],
  ["bs800","Royal Blood","🌟","Earn 1100 stars in Power Connect","sb",1100],
  ["bs1100","Silent Killer","🌟","Earn 1300 stars in Power Connect","sb",1300],
  ["bs1500","Battle Master","🌟","Earn 1500 stars in Power Connect","sb",1500],
  ["wl0","Eternal Hero","🧪","Complete 150 Color Pour levels","lw",150],
  ["wl1","Mythic Slayer","🧪","Complete 200 Color Pour levels","lw",200],
  ["wl2","Dark Emperor","🧪","Complete 250 Color Pour levels","lw",250],
  ["wl3","Phoenix Rising","🧪","Complete 300 Color Pour levels","lw",300],
  ["wl4","Infinity Legend","🧪","Complete 350 Color Pour levels","lw",350],
  ["wl5","Grandmaster","🧪","Complete 400 Color Pour levels","lw",400],
  ["wl6","Cosmic Destroyer","🧪","Complete 425 Color Pour levels","lw",425],
  ["wl7","Thunder Lord","🧪","Complete 450 Color Pour levels","lw",450],
  ["wl8","Dragon Slayer","🧪","Complete 475 Color Pour levels","lw",475],
  ["wl9","Victory King","🧪","Complete 500 Color Pour levels","lw",500],
  ["ws200","Platinum Warrior","🌟","Earn 600 stars in Color Pour","sw",600],
  ["ws500","Blood Reaper","🌟","Earn 900 stars in Color Pour","sw",900],
  ["ws800","Night Stalker","🌟","Earn 1100 stars in Color Pour","sw",1100],
  ["ws1100","Savage Legend","🌟","Earn 1300 stars in Color Pour","sw",1300],
  ["ws1500","Iron Will","🌟","Earn 1500 stars in Color Pour","sw",1500],
  ["ol0","Celestial Guardian","🔤","Complete 150 Unlock It levels","lo",150],
  ["ol1","Titan Breaker","🔤","Complete 200 Unlock It levels","lo",200],
  ["ol2","Omega Master","🔤","Complete 250 Unlock It levels","lo",250],
  ["ol3","Royal Assassin","🔤","Complete 300 Unlock It levels","lo",300],
  ["ol4","Divine Power","🔤","Complete 350 Unlock It levels","lo",350],
  ["ol5","Unbreakable","🔤","Complete 400 Unlock It levels","lo",400],
  ["ol6","The Last Standing","🔤","Complete 425 Unlock It levels","lo",425],
  ["ol7","Supreme Shadow","🔤","Complete 450 Unlock It levels","lo",450],
  ["ol8","Godlike Player","🔤","Complete 475 Unlock It levels","lo",475],
  ["ol9","Eternal Champion","🔤","Complete 500 Unlock It levels","lo",500],
  ["os200","Storm Bringer","🌟","Earn 600 stars in Unlock It","so",600],
  ["os500","Crown Collector","🌟","Earn 900 stars in Unlock It","so",900],
  ["os800","Beyond Limits","🌟","Earn 1100 stars in Unlock It","so",1100],
  ["os1100","Master of All","🌟","Earn 1300 stars in Unlock It","so",1300],
  ["os1500","Absolute Dominator","🌟","Earn 1500 stars in Unlock It","so",1500],
  ["t0","Legendary Survivor","🔱","Complete 200 levels in all 3 games","min",200],
  ["t1","Infinite Power","🔱","Complete 300 levels in all 3 games","min",300],
  ["t2","The Chosen One","🔱","Complete 400 levels in all 3 games","min",400],
  ["t3","Apex Predator","🔱","Complete 450 levels in all 3 games","min",450],
  ["t4","The Ultimate Legend","🔱","Complete 500 levels in all 3 games","min",500],
  ["s7","Time Lord","🔥","Play 10 minutes daily for 1 month without a break (30 days)","run",30],
  ["m1","Universe Traveler","📅","Play 10 minutes daily for 2 months without a break (60 days)","run",60],
  ["m2","Flame Emperor","📅","Play 10 minutes daily for 4 months without a break (120 days)","run",120],
  ["m3","Phantom Rogue","📅","Play 10 minutes daily for 6 months without a break (180 days)","run",180],
  ["m4","Dragon Emperor","📅","Play 10 minutes daily for 8 months without a break (240 days)","run",240],
  ["m5","Crystal Guardian","📅","Play 10 minutes daily for 10 months without a break (300 days)","run",300],
  ["m6","Phoenix Emperor","📅","Play 10 minutes daily for 12 months without a break (365 days)","run",365],
  ["c1","Ice Warlord","🪙","Reach 500K coins","bal",500000],
  ["c2","Shadow King","💰","Reach 2M coins","bal",2000000],
  ["oicon","Lionheart","🎭","Own 30 icons from the shop","icon",30],
  ["oframe","Divine Slayer","🖼️","Own 30 frames from the shop","frame",30],
  ["ofont","Void Master","✒️","Own 30 fonts from the shop","font",30],
  ["a30","Alpha Predator","🏛️","Own 40 icons, 40 frames and 40 fonts","all",40],
  ["a50","Demon Slayer","🏛️","Own 60 icons, 60 frames and 60 fonts","all",60],
  ["a75","Angelic Protector","🏛️","Own 80 icons, 80 frames and 80 fonts","all",80],
  ["a100","Trophy Collector","🏛️","Own 100 icons, 100 frames and 100 fonts","all",100],
  ["c3","Battle Legend","💎","Reach 5M coins","bal",5000000],
  ["c5","Supreme Hero","👑","Reach 10M coins","bal",10000000],
  ["x1","Cosmic Overlord","🌌","Complete 600 levels in total","sum",600],
  ["x2","Eternal Sovereign","👑","Complete 900 levels in total","sum",900],
  ["x3","Celestial Emperor","☀️","Complete 1200 levels in total","sum",1200],
  ["x4","God of Puzzles","🔱","Complete all 1500 levels","sum",1500],
  ["x5","Starforged Titan","⭐","Earn 2000 stars in total","ts",2000],
  ["x6","Nebula Archon","💫","Earn 3000 stars in total","ts",3000],
  ["x7","Infinity Seraph","🌠","Earn all 4500 stars","ts",4500],
  ["x8","Undying Phoenix","🔥","Play 10 minutes daily for 500 days without a break","run",500],
  ["x9","Vault Monarch","💎","Reach 25M coins","bal",25000000],
  ["x10","Supreme Immortal","🏆","Reach 50M coins","bal",50000000]
];
async function achState(db, b) {
  await db.prepare('CREATE TABLE IF NOT EXISTS ach (uid TEXT PRIMARY KEY, v TEXT)').run();
  const row = await db.prepare('SELECT v FROM ach WHERE uid=?').bind(b.uid).first();
  const a = row ? JSON.parse(row.v) : { got: {}, use: '', day: 0, run: 0 };
  const day = Math.floor((Date.now() + 19800000) / DAY); // India time
  if (b.play && a.day !== day) { a.run = a.day === day - 1 ? a.run + 1 : 1; a.day = day; }
  const s = await readSave(db, b.uid), lv = GAMES.map(x => (s && s.g[x] || [0])[0]);
  const bal = (await db.prepare('SELECT bal FROM coins WHERE uid=?').bind(b.uid).first())?.bal || 0;
  const own = (await db.prepare("SELECT ref FROM coin_log WHERE uid=? AND substr(ref,1,4)='own:'").bind(b.uid).all()).results.map(x => x.ref.split(':')[1]);
  const n = t => own.filter(x => x === t).length;
  a.peak = Math.max(a.peak || 0, bal);
  const st = x => [...String(s && s.g[x] && s.g[x][1] || '')].reduce((t, c) => t + (+c || 0), 0);
  const now = { lb: lv[GAMES.indexOf('bulb')], lw: lv[GAMES.indexOf('water')], lo: lv[GAMES.indexOf('word')], sb: st('bulb'), sw: st('water'), so: st('word'), sum: lv.reduce((x, y) => x + y, 0), ts: st('bulb') + st('water') + st('word'), min: Math.min(...lv), run: a.day >= day - 1 ? a.run : 0, bal: a.peak, icon: n('icon'), frame: n('frame'), font: n('font'), all: Math.min(n('icon'), n('frame'), n('font')) };
  for (const [id, , , , k, v] of ACH) if (!a.got[id] && now[k] >= v) a.got[id] = Date.now();
  for (const [id, , , , k, v] of ACH) if (['lb', 'lw', 'lo', 'sb', 'sw', 'so', 'sum', 'ts', 'min'].includes(String(k)) && !(a.adm && a.adm[id]) && now[k] < +v) delete a.got[id];
  if (b.use && a.got[b.use]) a.use = b.use;
  if (a.use && !a.got[a.use]) a.use = '';
  await db.prepare('INSERT INTO ach(uid,v) VALUES(?1,?2) ON CONFLICT(uid) DO UPDATE SET v=?2').bind(b.uid, JSON.stringify(a)).run();
  return { list: ACH.map(x => [...x.slice(0, 4), a.got[x[0]] ? x[5] : Math.min(now[x[4]], +x[5]), x[5], x[4]]), got: a.got, use: a.use };
}
async function achGrant(db, uid, pick) {
  await achState(db, { uid });
  if (pick === 'auto') { // drop admin unlocks, recount from real progress
    const s = JSON.parse((await db.prepare('SELECT v FROM ach WHERE uid=?').bind(uid).first()).v), had = s.got; s.got = {}; s.adm = {};
    await db.prepare('UPDATE ach SET v=? WHERE uid=?').bind(JSON.stringify(s), uid).run();
    await achState(db, { uid });
    const n = JSON.parse((await db.prepare('SELECT v FROM ach WHERE uid=?').bind(uid).first()).v);
    for (const id in n.got) if (had[id]) n.got[id] = had[id];
    if (!n.got[n.use]) n.use = '';
    await db.prepare('UPDATE ach SET v=? WHERE uid=?').bind(JSON.stringify(n), uid).run();
    return;
  }
  const a = JSON.parse((await db.prepare('SELECT v FROM ach WHERE uid=?').bind(uid).first()).v);
  for (const [id] of ACH) if (pick === 'all' || pick === id) { (a.adm = a.adm || {})[id] = 1; a.got[id] = a.got[id] || Date.now(); }
  await db.prepare('UPDATE ach SET v=? WHERE uid=?').bind(JSON.stringify(a), uid).run();
}
async function coins(db, b) {
  if (!await owner(db, b)) return fail('owner');
  const blocked = await playerBlocked(db, b.uid); if (blocked) return blocked;
  await expireCodes(db);
  await saveLook(db, b.uid, b.wear);
  const c = await coinCfg(db), today = dayNo(Date.now()), blk = await blocks(db, b.uid);
  if (blk.shop) c.shop = false;
  const lk = new Set((await db.prepare('SELECT k FROM shield WHERE v=1').all()).results.map(x => x.k));
  if (lk.has('noShop')) c.shop = false;
  const shut = await lockedFor(db, b.uid);
  if (shut('store')) c.shop = false;
  if (shut('redeem') && /^(code|pgen)$/.test(String(b.op))) return fail('closed');
  if (lk.has('noRedeem') && /^(code|pgen)$/.test(String(b.op))) return fail('closed'); // the game's two redeem actions
  if (b.op === 'share' && c.share > 0) await coinAdd(db, b.uid, 'share1', c.share);
  if (b.op === 'claim') {
    const g = await db.prepare('SELECT amt FROM gifts WHERE id=? AND uid=?').bind(String(b.gift), b.uid).first();
    if (g) {
      const id = String(b.gift);
      if (id.startsWith('item:')) await db.prepare('INSERT OR IGNORE INTO coin_log (uid,ref,amt,at) VALUES (?,?,0,?)').bind(b.uid, 'own:' + id.split(':').slice(1, 3).join(':'), Date.now()).run();
      else if (!id.startsWith('note:')) await coinAdd(db, b.uid, 'gift:' + id, g.amt); await db.prepare('DELETE FROM gifts WHERE id=? AND uid=?').bind(String(b.gift), b.uid).run(); }
  }
  if (b.op === 'daily') {
    const m = Object.fromEntries((await db.prepare("SELECT k,v FROM setting WHERE substr(k,1,4)='x_dc'").all()).results.map(x => [x.k.slice(2), x.v]));
    const picked = +m.dcday === today && m.dcgame && +m.dclevel > 0;   // admin's challenge is for that day only
    await coinAdd(db, b.uid, 'dc:' + today + (picked ? ':' + m.dcv : ''), c.daily);
  }
  if (b.op === 'buy') {
    if (!c.shop) return fail('shop');
    const [r] = await db.batch([
      db.prepare('UPDATE coins SET bal=bal-?1 WHERE uid=?2 AND bal>=?1').bind(c.price, b.uid),
      db.prepare('INSERT INTO coin_log (uid,ref,amt,at) SELECT ?1,?2,?3,?4 WHERE changes()>0').bind(b.uid, 'hint:' + hex(8), -c.price, Date.now())]);
    if (!r.meta.changes) return fail('low');
  }
  let r7Day = 0, r7Done = false;
  if (c.r7On) {
    // each player's week starts on the first day they see the reward (restarts if admin turns it on again)
    await db.prepare('INSERT OR IGNORE INTO coin_log (uid,ref,amt,at) VALUES (?,?,0,?)').bind(b.uid, 'r7s:' + c.r7On, Date.now()).run();
    const s = await db.prepare('SELECT at FROM coin_log WHERE uid=? AND ref=?').bind(b.uid, 'r7s:' + c.r7On).first();
    r7Day = (today - dayNo(s.at)) % 7 + 1;
    if (b.op === 'r7') await coinAdd(db, b.uid, 'r7:' + today, c.r7[r7Day - 1]);
    r7Done = !!await db.prepare('SELECT ref FROM coin_log WHERE uid=? AND ref=?').bind(b.uid, 'r7:' + today).first();
  }
  if (c.login > 0) await coinAdd(db, b.uid, 'login:' + today, c.login);
  if (c.welcome > 0 && await db.prepare('SELECT uid FROM player_control WHERE uid=? AND first_seen>=?').bind(b.uid, c.welcomeAt).first()) await coinAdd(db, b.uid, 'welcome', c.welcome);
  const gap = Date.now() - 30 * DAY;
  const perm = await db.prepare('SELECT gen,red FROM rperm WHERE uid=?').bind(b.uid).first() || { gen: 0, red: 0 };
  let made = '';
  if (b.op === 'pgen') {
    const amt = Number(b.amt);
    if (!c.p2p) return fail('off');
    if (blk.gen > Date.now()) return fail('closed');
    if (!Number.isInteger(amt) || amt < 100 || amt > 1000000) return fail('amount');
    made = 'PM' + random(10);
    const [ins] = await db.batch([
      db.prepare('INSERT INTO pcodes (code,maker,amt,made,status) SELECT ?1,?2,?3,?4,0 WHERE (?5=1 OR NOT EXISTS (SELECT 1 FROM pcodes WHERE maker=?2 AND made>?6)) AND EXISTS (SELECT 1 FROM coins WHERE uid=?2 AND bal>=?3)').bind(made, b.uid, amt, Date.now(), perm.gen, gap),
      db.prepare('UPDATE coins SET bal=bal-?1 WHERE uid=?2 AND changes()>0').bind(amt, b.uid),
      db.prepare('INSERT INTO coin_log (uid,ref,amt,at) SELECT ?1,?2,?3,?4 WHERE changes()>0').bind(b.uid, 'sent:' + made, -amt, Date.now())]);
    if (!ins.meta.changes) return fail((await db.prepare('SELECT bal FROM coins WHERE uid=?').bind(b.uid).first())?.bal >= amt ? 'wait' : 'low');
    if (perm.gen) await db.prepare('UPDATE rperm SET gen=0 WHERE uid=?').bind(b.uid).run();
  }
  const pc = b.op === 'code' ? await db.prepare('SELECT * FROM pcodes WHERE code=?').bind(clean(b.code)).first() : null;
  if (pc) {
    if (!c.p2p) return fail('off');
    if (blk.red > Date.now()) return fail('closed');
    if (pc.maker === b.uid) return fail('own');
    if (pc.status !== 0) return fail('used');
    const [r] = await db.batch([
      db.prepare('UPDATE pcodes SET user=?1, used_at=?2, status=1 WHERE code=?3 AND status=0 AND (?4=1 OR NOT EXISTS (SELECT 1 FROM pcodes WHERE user=?1 AND used_at>?5))').bind(b.uid, Date.now(), pc.code, perm.red, gap),
      db.prepare('INSERT OR IGNORE INTO coin_log (uid,ref,amt,at) SELECT ?1,?2,?3,?4 WHERE changes()>0').bind(b.uid, 'got:' + pc.code, pc.amt, Date.now()),
      db.prepare('INSERT INTO coins (uid,bal) SELECT ?1,?2 WHERE changes()>0 ON CONFLICT(uid) DO UPDATE SET bal=bal+?2').bind(b.uid, pc.amt)]);
    if (!r.meta.changes) return fail((await db.prepare('SELECT status FROM pcodes WHERE code=?').bind(pc.code).first())?.status === 0 ? 'wait' : 'used'); // someone else was faster
    if (perm.red) await db.prepare('UPDATE rperm SET red=0 WHERE uid=?').bind(b.uid).run();
  } else if (b.op === 'code') {
    if (blk.red > Date.now()) return fail('closed');
    const code = clean(b.code).slice(0, 20), row = await db.prepare('SELECT v FROM setting WHERE k=?').bind('c_code_' + code).first();
    const [amt, until] = row ? row.v.split('|').map(Number) : [0, 0];
    const only = row ? row.v.split('|')[3] : '';
    if (!(amt > 0 && until > Date.now()) || (only && !only.split(',').includes(b.uid))) return fail('code');
    if (await db.prepare('SELECT ref FROM coin_log WHERE uid=? AND ref=?').bind(b.uid, 'code:' + code).first()) return fail('used');
    await coinAdd(db, b.uid, 'code:' + code, amt);
  }
  if (b.op === 'item') {
    if (!c.shop) return fail('shop');
    const m = /^(icon|font|frame):(\d{1,3})$/.exec(String(b.item));
    if (!m || !isItem(b.item) || c.hide.includes(b.item)) return fail('bad');
        const full = clampPrice((c.prices[b.item] ?? basePrice(b.item)) * c.rate / 100), cost = clampPrice(Math.min(full * (100 - c.sale) / 100, c.isale[b.item] ?? full)), ref = 'own:' + b.item;
    const [ins] = await db.batch([
      db.prepare('INSERT OR IGNORE INTO coin_log (uid,ref,amt,at) SELECT ?1,?2,?3,?4 WHERE EXISTS (SELECT 1 FROM coins WHERE uid=?1 AND bal>=?5)').bind(b.uid, ref, -cost, Date.now(), cost),
      db.prepare('UPDATE coins SET bal=bal-?1 WHERE uid=?2 AND changes()>0').bind(cost, b.uid)]);
    if (!ins.meta.changes && !await db.prepare('SELECT ref FROM coin_log WHERE uid=? AND ref=?').bind(b.uid, ref).first()) return fail('low');
  }
  const row = await db.prepare('SELECT bal FROM coins WHERE uid=?').bind(b.uid).first();
  const own = (await db.prepare("SELECT ref FROM coin_log WHERE uid=? AND substr(ref,1,4)='own:' ORDER BY at DESC, rowid DESC").bind(b.uid).all()).results.map(x => x.ref.slice(4));
  const p = await db.prepare('SELECT gen,red FROM rperm WHERE uid=?').bind(b.uid).first() || { gen: 0, red: 0 };
  const last = await db.prepare('SELECT (SELECT MAX(made) FROM pcodes WHERE maker=?1) AS m, (SELECT MAX(used_at) FROM pcodes WHERE user=?1) AS u').bind(b.uid).first();
  const next = (t, ok) => !ok && t && t + 30 * DAY > Date.now() ? t + 30 * DAY : 0;
  const mine = (await db.prepare('SELECT p.code,p.amt,p.made,p.used_at,p.status,p.maker,p.user,a.name AS mn,u.name AS un FROM pcodes p LEFT JOIN owners a ON a.uid=p.maker LEFT JOIN owners u ON u.uid=p.user WHERE p.maker=?1 OR p.user=?1 ORDER BY p.made DESC LIMIT 30').bind(b.uid).all()).results
    .map(({ maker, user, ...x }) => ({ ...x, userId: maker === b.uid ? pid(user) : '', sent: maker === b.uid, expires: x.made + PCODE_LIFE, expired: x.status === 2 && x.used_at - x.made >= PCODE_LIFE }));
  const drop = (await db.prepare("SELECT substr(k,8) AS code, v FROM setting WHERE substr(k,1,7)='c_code_'").all()).results.map(x => { const f = x.v.split('|'); return { code: x.code, amt: +f[0], until: +f[1], only: f[3] }; }).filter(x => x.until > Date.now() && (!x.only || x.only.split(',').includes(b.uid))).map(x => ({ code: x.code, amt: x.amt, until: x.until }));
  const shareDone = !!await db.prepare("SELECT ref FROM coin_log WHERE uid=? AND ref='share1'").bind(b.uid).first();
  const gifts = (await db.prepare('SELECT id,amt FROM gifts WHERE uid=? ORDER BY at LIMIT 20').bind(b.uid).all()).results;
  return reply({ ok: true, ach: await achState(db, b), shareDone, gifts, lock: { gen: blk.gen > Date.now(), red: blk.red > Date.now(), genUntil: blk.gen || 0, redUntil: blk.red || 0, shop: !!blk.shop }, drop, bal: row ? row.bal : 0, own, ...c, r7Day, r7Done, made, genAt: next(last.m, p.gen), redAt: next(last.u, p.red), mine });
}

/* ---------- permanent cloud save ---------- */
async function owner(db, b) {
  if (!isUid(b.uid) || !isUid(b.dk)) return null;
  return db.prepare('SELECT * FROM owners WHERE uid=? AND dk=?').bind(b.uid, await sha(b.dk)).first();
}
async function playerBlocked(db, uid) {
  const inBin = await db.prepare('SELECT reason FROM bin WHERE uid=?').bind(uid).first();
  if (inBin && /^Offline /.test(inBin.reason)) await fromBin(db, uid); // the player came back
  else if (inBin) return fail('deleted'); // the game starts again from zero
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
  { const t = Date.now(); await db.prepare('INSERT INTO player_control (uid,blocked,reason,blocked_at,last_seen,first_seen) VALUES (?,0,NULL,NULL,?,?) ON CONFLICT(uid) DO UPDATE SET last_seen=excluded.last_seen, first_seen=COALESCE(player_control.first_seen,excluded.first_seen)').bind(b.uid, t, t).run(); }
  let g = progress(b.g);
  const prev = await readSave(db, b.uid), extra = Object.assign({}, b.data || {});
  if (!extra.wear && prev && prev.data && prev.data.wear) extra.wear = prev.data.wear;
  const data = JSON.stringify(extra);
  if (data.length <= MAX_SAVE) await saveLook(db, b.uid, extra.wear);
  if (g) {
    const { results: lk } = await db.prepare("SELECT g FROM game_lock WHERE uid=? AND at>unixepoch()*1000-5184000000 UNION SELECT substr(k,3) FROM shield WHERE v=1 AND k LIKE 'g%'").bind(b.uid).all();
    if (lk.length) { const n = JSON.parse(g); for (const x of lk) if (n[x.g]) n[x.g] = (prev && prev.g[x.g]) || [0, '']; g = JSON.stringify(n); }
  }
  if (!g || data.length > MAX_SAVE) return fail('bad');
  const before = await db.prepare('SELECT g FROM cloud WHERE uid=?').bind(b.uid).first();
  const r = await db.prepare(
    'INSERT INTO cloud (uid,g,data,adm,updated) VALUES (?1,?2,?3,0,?4) ON CONFLICT(uid) DO UPDATE SET ' +
    'g=?2, data=?3, updated=?4 WHERE adm<=?5 RETURNING adm, r, p'
  ).bind(b.uid, g, data, Date.now(), b.adm | 0).first();
  if (!r) return fail('admin', { save: await readSave(db, b.uid) });
  if (prev && prev.updated && (b.adm | 0) >= (prev.adm | 0)) {
    const secs = (Date.now() - prev.updated) / 1000, now = JSON.parse(g);
    for (const [id, min] of Object.entries({ bulb: 4, water: 4, word: 3 })) {
      const jump = now[id][0] - (prev.g[id] || [0])[0];
      if (jump >= 5 && secs / jump < min) await db.prepare('INSERT INTO cheat_flag (uid,at,why) VALUES (?,?,?)').bind(b.uid, Date.now(), id + ': ' + jump + ' levels in ' + Math.round(secs) + ' sec').run();
    }
  }
  const cc = await coinCfg(db), star = cc.star * (cc.x2End > Date.now() ? 2 : 1);
  const old = before ? JSON.parse(before.g) : {}, now = JSON.parse(g);
  for (const id of GAMES) for (let l = ((old[id] || [0])[0]) + 1; l <= now[id][0]; l++) {
    const s = +now[id][1][l - 1];
    // time bonus: only 3-star wins, 7 coins for every 5 seconds left
    const bonus = s === 3 ? Math.floor(Math.max(0, Math.min(120, ((b.tb || {})[id + ':' + l]) | 0)) / 5) * 7 : 0;
    if (s) await coinAdd(db, b.uid, 'lv:' + id + ':' + l, star * s + bonus);
  }
  await toBoard(db, b.uid);
  return reply({ wear: extra.wear || null,  ok: true, ...r });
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
  const now = Date.now();
  await db.prepare('DELETE FROM lb_snooze WHERE until_at<=?').bind(now).run();
  const { results } = await db.prepare('SELECT b.uid, b.row, a.hidden, a.pos, a.hidden_at, s.deleted_at AS snoozed_at, s.until_at AS snoozed_until FROM board b LEFT JOIN lb_admin a ON a.wk=b.wk AND a.uid=b.uid LEFT JOIN lb_snooze s ON s.uid=b.uid AND s.until_at>? WHERE b.wk=? AND b.uid IN (SELECT uid FROM owners) AND b.uid NOT IN (SELECT uid FROM bin) AND b.uid NOT IN (SELECT uid FROM deleted_players) AND b.uid NOT IN (SELECT uid FROM retired)').bind(now, wk).all();
  const all = results.map(x => ({ uid: x.uid, hidden: !!x.hidden, hidden_at: x.hidden_at || 0, pos: x.pos || null, snoozed_at: x.snoozed_at || 0, snoozed_until: x.snoozed_until || 0, row: JSON.parse(x.row) }))
    .sort((a, b) => { const x = score(a.row), y = score(b.row); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2] || y[3] - x[3]; });
  const list = all.filter(x => !x.hidden && !x.snoozed_until && !x.pos);
  for (const p of all.filter(x => !x.hidden && !x.snoozed_until && x.pos).sort((a, b) => a.pos - b.pos)) list.splice(p.pos - 1, 0, p);
  return { list, hidden: all.filter(x => x.hidden).map(x => ({ ...x, rank: all.indexOf(x) + 1 })), snoozed: all.filter(x => x.snoozed_until).map(x => ({ ...x, rank: all.indexOf(x) + 1 })) };
}
// all-time board is made from every player's saved progress
async function rebuild(db) {
  const wk = week();
  const { results } = await db.prepare('SELECT o.uid, o.name, c.g, c.r, c.p FROM owners o JOIN cloud c ON c.uid=o.uid LEFT JOIN player_control pc ON pc.uid=o.uid WHERE COALESCE(pc.blocked,0)=0 AND o.uid NOT IN (SELECT uid FROM bin) AND o.uid NOT IN (SELECT uid FROM retired)').all();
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
const lookTable = db => db.prepare('CREATE TABLE IF NOT EXISTS look (uid TEXT PRIMARY KEY, wear TEXT)').run();
async function saveLook(db, uid, x) {
  if (!x || typeof x !== 'object') return;
  const o = {}; for (const t of ['icon', 'font', 'frame']) if (Number.isInteger(x[t]) && isItem(t + ':' + x[t])) o[t] = x[t];
  await lookTable(db);
  await db.prepare('INSERT INTO look(uid,wear) VALUES(?1,?2) ON CONFLICT(uid) DO UPDATE SET wear=?2').bind(uid, JSON.stringify(o)).run();
}
async function withLook(db, x) {
  let l = await db.prepare('SELECT wear FROM look WHERE uid=?').bind(x.uid).first();
  if (!l) { const s = await db.prepare('SELECT data FROM cloud WHERE uid=?').bind(x.uid).first(), w = s && JSON.parse(s.data || '{}').wear; if (w) l = { wear: JSON.stringify(w) }; }
  if (!l) return x.row;
  const own = (await db.prepare("SELECT ref FROM coin_log WHERE uid=? AND substr(ref,1,4)='own:'").bind(x.uid).all()).results.map(r => r.ref);
  const wear = {}; for (const [t, i] of Object.entries(JSON.parse(l.wear))) if (own.includes('own:' + t + ':' + i)) wear[t] = i;
  return { ...x.row, wear };
}
async function top(db, wk) {
  await ensureBoard(db);
  const state = await db.prepare('SELECT off FROM lb_all_state WHERE id=1').first();
  if (state && state.off) return reply({ off: true, rows: [] });
  await lookTable(db);
  return reply({ off: false, rows: await Promise.all((await ranked(db, 0)).list.slice(0, 20).map(x => withLook(db, x))) });
}

/* ---------- notifications + greetings ---------- */
const FESTS = ['newyear', 'holi', 'eidfitr', 'eidadha', 'rakhi', 'janmashtami', 'ganesh', 'dussehra', 'diwali', 'christmas', 'republic', 'independence', 'sankranti', 'shivratri', 'ramadan', 'baisakhi', 'navratri', 'onam', 'gurunanak', 'easter'];
const tidy = (v, max) => String(v || '').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').trim().slice(0, max);
async function liveNotices(db) {
  await db.prepare('DELETE FROM notices WHERE expires>0 AND expires<=?').bind(Date.now()).run();
  const { results } = await db.prepare('SELECT * FROM notices ORDER BY id DESC LIMIT 100').all();
  return results;
}
async function saveNotice(db, n) {
  const kind = n.kind === 'greet' ? 'greet' : 'note';
  const title = tidy(n.title, 60), msg = tidy(n.msg, 400), link = tidy(n.link, 500);
  if (Array.isArray(n.to) && !n.to.some(isUid)) return 'Select at least one player';
  if (!title || !msg) return 'Title and message are required';
  if (link && !/^https?:\/\/[^\s]+$/i.test(link)) return 'Link must start with https://';
  const fest = kind === 'greet' && FESTS.includes(n.fest) ? n.fest : null;
  const start = Math.max(Date.now(), +n.at || 0);
  const expires = n.auto ? start + DAY : 0;
  if (n.id) {
    const r = await db.prepare('UPDATE notices SET title=?, msg=?, link=?, fest=?, expires=CASE WHEN ?=0 THEN 0 WHEN expires>0 THEN expires ELSE ? END WHERE id=?')
      .bind(title, msg, link || null, fest, expires, expires, n.id | 0).run();
    return r.meta.changes ? null : 'This item was already deleted';
  }
  await db.prepare('INSERT INTO notices (kind,title,msg,link,fest,created,expires,target) VALUES (?,?,?,?,?,?,?,?)')
    .bind(kind, title, msg, link || null, fest, start, expires, Array.isArray(n.to) && n.to.length ? ',' + n.to.filter(isUid).slice(0, 500).join(',') + ',' : null).run();
  return null;
}

/* ---------- security + targeted notices ---------- */
const hits = new Map();
async function secLog(db, ip, uid, reason, path) {
  const u = isUid(uid) ? uid : '';
  await db.prepare('INSERT INTO sec_log (k,ip,uid,reason,path,n,at) VALUES (?,?,?,?,?,1,?) ON CONFLICT(k) DO UPDATE SET n=n+1, at=excluded.at, path=excluded.path')
    .bind(ip + '|' + u + '|' + reason, ip, u, reason, path, Date.now()).run();
}
async function guard(db, path, body, ip, cc) {
  if (path === '/bk/admin') return null;
  await lift(db);
  await db.prepare('INSERT INTO traffic (day,cc,n) VALUES (?,?,1) ON CONFLICT(day,cc) DO UPDATE SET n=n+1').bind(dayNo(Date.now()), cc).run();
  if (await db.prepare('SELECT cc FROM cc_block WHERE cc=?').bind(cc).first()) return fail('blocked', { reason: 'The game is not available in your country.' });
  if (await db.prepare('SELECT ip FROM ip_block WHERE ip=?').bind(ip).first()) return fail('blocked', { reason: 'Access restricted by administrator.' });
  const m = Math.floor(Date.now() / 60000), h = hits.get(ip), n = h && h.m === m ? h.n + 1 : 1;
  if (hits.size > 5000) hits.clear();
  hits.set(ip, { m, n });
  if (n > 120) { if (n === 121) await secLog(db, ip, body.uid, 'Too many requests', path); return fail('Too many requests. Wait a minute.'); }
  const { results } = await db.prepare('SELECT k,v FROM shield WHERE v=1').all();
  const on = new Set(results.map(x => x.k));
  if (on.has('noGame') && path !== '/bk/ping') return fail('Game is locked right now.');
  if (on.has('noBackup') && ['/bk/create', '/bk/update', '/bk/key'].includes(path)) return fail('Backup is OFF right now.');
  if (on.has('noRestore') && ['/bk/recover', '/bk/check', '/bk/confirm', '/bk/rel', '/bk/transfer', '/bk/done'].includes(path)) return fail('Restore is OFF right now.');
  if (['/bk/create', '/bk/update', '/bk/key', '/bk/recover', '/bk/transfer'].includes(path) && (await lockedFor(db, body.uid))('backup')) return fail('Backup is locked right now.');
  if (path === '/bk/name' || (path === '/bk/player' && !await db.prepare('SELECT uid FROM owners WHERE uid=?').bind(String(body.uid)).first())) {
    const bad = await db.prepare("SELECT v FROM setting WHERE k='bad'").first(), name = String(body.name || '').toLowerCase();
    if (bad && bad.v.toLowerCase().split(',').map(x => x.trim()).filter(Boolean).some(w => name.includes(w))) return fail('This name is not allowed.');
  }
  if (on.has('noNew') && path === '/bk/player' && !await db.prepare('SELECT uid FROM owners WHERE uid=?').bind(String(body.uid)).first()) return fail('New players are closed right now.');
  return null;
}
async function lift(db) {
  const now = Date.now();
  await db.prepare('UPDATE player_control SET blocked=0, reason=NULL, blocked_at=NULL WHERE uid IN (SELECT uid FROM temp_ban WHERE until<=?)').bind(now).run();
  await db.prepare('DELETE FROM temp_ban WHERE until<=?').bind(now).run();
}
async function publicNotices(db, q) {
  const u = q.get('u'), id = q.get('s') | 0, uid = isUid(u) ? u : '';
  const all = (await liveNotices(db)).filter(n => n.created <= Date.now()).filter(n => !n.target || (uid && n.target.includes(',' + uid + ',')));
  if (uid && all.some(n => n.id === id)) await db.prepare('INSERT OR IGNORE INTO notice_seen (id,uid,at) VALUES (?,?,?)').bind(id, uid, Date.now()).run();
  const { results } = await db.prepare('SELECT id FROM notice_seen WHERE uid=?').bind(uid).all();
  const seen = new Set(results.map(x => x.id));
  return reply({ ok: true, notices: all.reverse().map(({ target, ...n }) => ({ ...n, mine: !!target, seen: seen.has(n.id) })) });
}
async function security(db, a) {
  await lift(db);
  if (a.act === 'bulk' && Array.isArray(a.uids)) for (const uid of a.uids.filter(isUid)) await db.prepare('DELETE FROM temp_ban WHERE uid=?').bind(uid).run();
  if (a.act === 'temp' && isUid(a.uid) && a.hours > 0) {
    await db.prepare('INSERT OR REPLACE INTO temp_ban (uid,until) VALUES (?,?)').bind(a.uid, Date.now() + Math.min(720, +a.hours) * 3600e3).run();
    await db.prepare('INSERT INTO player_control (uid,blocked,reason,blocked_at) VALUES (?,1,?,?) ON CONFLICT(uid) DO UPDATE SET blocked=1, reason=excluded.reason, blocked_at=excluded.blocked_at').bind(a.uid, 'Temporarily blocked by administrator', Date.now()).run();
  }
  if (a.act === 'locks' && a.k === 'game' && !a.on) await db.prepare("DELETE FROM game_lock WHERE g='full'").run();
  if (a.act === 'note' && isUid(a.uid)) await db.prepare('INSERT OR REPLACE INTO pnote (uid,note) VALUES (?,?)').bind(a.uid, tidy(a.note, 300)).run();
  for (const g of (a.act !== 'glock' ? [] : a.g === 'all' ? GAMES : LOCKS.includes(a.g) ? [a.g] : [])) {
  if (a.act === 'glock') for (const uid of (a.all ? ['*'] : (a.uids || []).filter(isUid).slice(0, 200))) {
    if (a.on) await db.prepare('INSERT OR REPLACE INTO game_lock (uid,g,at) VALUES (?,?,?)').bind(uid, g, Date.now()).run();
    else await db.prepare(a.all ? 'DELETE FROM game_lock WHERE g=?' : 'DELETE FROM game_lock WHERE uid=? AND g=?').bind(...(a.all ? [g] : [uid, g])).run();
  }
  if (a.act === 'glock' && a.all && !a.on) await db.prepare('DELETE FROM shield WHERE k=?').bind('g_' + g).run();
  }
  if (a.act === 'streakctl' && ['gift', 'reset'].includes(a.op)) {
    const ids = JSON.stringify((Array.isArray(a.uids) ? a.uids : []).filter(isUid).slice(0, 500));
    const who = a.all ? 'uid NOT IN (SELECT uid FROM bin)' : 'uid IN (SELECT value FROM json_each(?1))';
    const sql = a.op === 'gift'
      ? 'INSERT INTO streak (uid,n,last,box,total) SELECT uid,0,0,1,1 FROM owners WHERE ' + who + ' ON CONFLICT(uid) DO UPDATE SET box=box+1, total=total+1'
      : 'UPDATE streak SET n=0, last=0 WHERE ' + who;
    const q = db.prepare(sql);
    await (a.all ? q : q.bind(ids)).run();
    if (a.op === 'gift') {
      const list = a.all ? (await db.prepare('SELECT uid FROM owners WHERE uid NOT IN (SELECT uid FROM bin)').all()).results.map(x => x.uid) : JSON.parse(ids);
      const id = 'note:box:' + hex(8);
      for (const uid of list) await giftAdd(db, id, uid, 0);
    }
  }
  if (a.act === 'bkcancel') await db.prepare('UPDATE codes SET status=3 WHERE k=? AND status IN (0,1,4,5)').bind(String(a.k)).run();
  if (a.act === 'rkcancel' && isUid(a.uid)) { const r = await db.prepare('DELETE FROM akeys WHERE uid=? RETURNING uid').bind(a.uid).all(); if (r.results.length) await history(db, a.uid, 'rkey', { action: 'Cancelled by admin', status: 'Cancelled', at: Date.now() }); }
  if (a.act === 'coins') {
    const amt = Math.max(-1000000, Math.min(1000000, a.amt | 0));
    if (a.op === 'give' && amt) {
      let ids = (Array.isArray(a.uids) ? a.uids : []).filter(isUid).slice(0, 500);
      if (a.all) ids = (await db.prepare('SELECT uid FROM owners WHERE uid NOT IN (SELECT uid FROM bin)').all()).results.map(x => x.uid);
      const ref = 'admin:' + hex(8);
      for (const uid of ids) { if (amt > 0) await db.prepare('INSERT OR IGNORE INTO gifts (id,uid,amt,at) VALUES (?,?,?,?)').bind(ref, uid, amt, Date.now()).run(); else { await coinAdd(db, uid, ref, amt); await giftAdd(db, 'note:cut:' + ref, uid, amt); } }
    }
    const put = (k, v) => db.prepare('INSERT OR REPLACE INTO setting (k,v) VALUES (?,?)').bind(k, v).run();
    if (a.op === 'price' && (a.price | 0) > 0) await put('c_price', String(a.price | 0));
    if (['rate', 'daily', 'streak', 'star', 'share'].includes(a.op) && a.val >= 0) await put('c_' + a.op, String(Math.min(100000, a.val | 0)));
    if (a.op === 'unown') for (const uid of (a.uids || []).filter(isUid).slice(0, 200)) await db.prepare("DELETE FROM coin_log WHERE uid=? AND substr(ref,1,4)='own:'").bind(uid).run();
    const hours = Math.max(0, Math.min(720, +a.hours || 0)), end = String(Date.now() + hours * 3600e3);
    const some = (Array.isArray(a.uids) ? a.uids : []).filter(isUid).slice(0, 500);
    if (a.op === 'sale') { await put('c_sale', String(Math.max(0, Math.min(90, a.val | 0)))); await put('c_saleend', end); }
    if (a.op === 'x2') await put('c_x2end', end);
    if (a.op === 'r7on') await put('c_r7on', a.on ? String(Date.now()) : '0');
    if (a.op === 'r7amt' && Array.isArray(a.vals) && a.vals.length === 7) await put('c_r7', a.vals.map(v => Math.max(0, Math.min(100000, v | 0))).join(','));
    const gift = a.val | 0;
    if (a.op === 'new5' && gift > 0 && gift <= 100000) {
      const now = Date.now(), who = " FROM player_control p WHERE p.first_seen>=?1 AND p.blocked=0 AND EXISTS(SELECT 1 FROM owners o WHERE o.uid=p.uid) AND NOT EXISTS(SELECT 1 FROM coin_log l WHERE l.uid=p.uid AND l.ref='new5')", since = now - 5 * 3600e3;
      await db.batch([
        db.prepare("INSERT INTO notices (kind,title,msg,created,expires,target) SELECT 'note','🎁 New player gift',?2,?3,?4,','||group_concat(p.uid)||','" + who + ' HAVING COUNT(*)>0').bind(since, 'Claim your ' + gift + ' coins!', now, now + 7 * DAY),
        db.prepare("INSERT OR IGNORE INTO gifts (id,uid,amt,at) SELECT 'new5',p.uid,?2,?3" + who).bind(since, gift, now),
        db.prepare("INSERT OR IGNORE INTO coin_log (uid,ref,amt,at) SELECT p.uid,'new5',0,?2" + who).bind(since, now)]);
    }
    if (a.op === 'login') await put('c_login', String(Math.max(0, Math.min(100000, a.val | 0))));
    if (a.op === 'welcome') { await put('c_welcome', String(Math.max(0, Math.min(100000, a.val | 0)))); await put('c_welcomeat', String(Date.now())); }
    const code = clean(a.code).slice(0, 20);
    const mins = Math.max(0, Math.min(43200, a.mins | 0));
    if (a.op === 'code' && code && amt > 0 && mins) await put('c_code_' + code, [amt, Date.now() + mins * 60000, Date.now(), a.all ? '' : some.join(',')].join('|'));
    if (a.op === 'codestop') { const x = await db.prepare('SELECT v FROM setting WHERE k=?').bind('c_code_' + code).first(); if (x) { const f = x.v.split('|'); f[1] = Date.now(); f[4] = 'x'; await put('c_code_' + code, f.join('|')); } }
    if (a.op === 'gift' && isItem(a.item)) for (const uid of some) await giftAdd(db, 'item:' + a.item, uid, 0);
    if ((a.op === 'hide' || a.op === 'cost') && isItem(a.item)) {
      const c = await coinCfg(db);
      if (a.op === 'hide') await put('c_hide', [...c.hide.filter(x => x !== a.item), ...(a.on ? [a.item] : [])].join(','));
      else { if (a.val > 0) c.prices[a.item] = clampPrice(a.val | 0); else delete c.prices[a.item]; await put('c_prices', JSON.stringify(c.prices)); }
    }
    if (a.op === 'isale' && isItem(a.item)) { const c = await coinCfg(db); if (a.val > 0) c.isale[a.item] = clampPrice(a.val | 0); else delete c.isale[a.item]; await put('c_isale', JSON.stringify(c.isale)); }
    if (a.op === 'p2p') await put('c_p2p', a.on ? 'on' : 'off');
    if (['allowgen', 'allowred'].includes(a.op)) { const k = a.op === 'allowgen' ? 'gen' : 'red'; for (const uid of some) await db.prepare('INSERT INTO rperm (uid,' + k + ') VALUES (?,1) ON CONFLICT(uid) DO UPDATE SET ' + k + '=1').bind(uid).run(); }
    if (a.op === 'cancel' && code) {
      const x = await db.prepare('UPDATE pcodes SET status=2, used_at=? WHERE code=? AND status=0 RETURNING maker, amt').bind(Date.now(), code).first();
      if (x) await coinAdd(db, x.maker, 'refund:' + code, x.amt);
    }
    if (a.op === 'block' && ['gen', 'red', 'shop'].includes(a.kind)) for (const uid of some) await db.prepare('INSERT INTO rblock (uid,' + a.kind + ') VALUES (?1,?2) ON CONFLICT(uid) DO UPDATE SET ' + a.kind + '=?2').bind(uid, !a.on ? 0 : a.kind === 'shop' ? Date.now() : Date.now() + 60 * DAY).run();
    if ((a.op === 'newprice' || a.op === 'newsale' || a.op === 'endsale') && (isItem(a.item) || a.item === 'hint:0')) {
      const c = await coinCfg(db), hint = a.item === 'hint:0', raw = c.saleRaw, now = Date.now();
      const old = hint ? c.fullPrice : c.prices[a.item] ?? basePrice(a.item), val = a.item !== 'hint:0' && a.val > 0 ? clampPrice(a.val | 0) : a.val | 0;
      const log = (kind, v, start, end) => db.prepare('INSERT INTO price_log (item,kind,old,new,at,start,endt) VALUES (?,?,?,?,?,?,?)').bind(a.item, kind, old, v, now, start, end).run();
      if (a.op === 'newprice' && val > 0) { if (hint) await put('c_price', String(val)); else { c.prices[a.item] = val; await put('c_prices', JSON.stringify(c.prices)); } await log('price', val, 0, 0); }
      const start = +a.start || now, end = +a.end || 0;
      if (a.op === 'newsale' && val > 0 && end > start && end > now) { raw[a.item] = { p: val, start, end }; await put('c_isale', JSON.stringify(raw)); await log('sale', val, start, end); }
      if (a.op === 'endsale' && raw[a.item] !== undefined) { delete raw[a.item]; await put('c_isale', JSON.stringify(raw)); await log('sale off', 0, 0, now); }
    }
    if (a.op === 'setbal' && a.amt >= 0) for (const uid of some) {
      const bal = (await db.prepare('SELECT bal FROM coins WHERE uid=?').bind(uid).first())?.bal || 0;
      await db.prepare("DELETE FROM gifts WHERE uid=? AND substr(id,1,4)='set:'").bind(uid).run();
      if (amt > bal) await giftAdd(db, 'set:' + hex(8), uid, amt - bal);
      else if (amt < bal) {
        await db.prepare('INSERT OR REPLACE INTO coins (uid,bal) VALUES (?,?)').bind(uid, amt).run();
        await db.prepare('INSERT INTO coin_log (uid,ref,amt,at) VALUES (?,?,?,?)').bind(uid, 'set:' + hex(8), amt, Date.now()).run();
        await giftAdd(db, 'note:cut:' + hex(8), uid, amt - bal);
      }
    }
    if (a.op === 'active' && amt > 0) { const ref = 'admin:' + hex(8); for (const x of (await db.prepare('SELECT uid FROM player_control WHERE last_seen>?').bind(Date.now() - 7 * DAY).all()).results) await db.prepare('INSERT OR IGNORE INTO gifts (id,uid,amt,at) VALUES (?,?,?,?)').bind(ref, x.uid, amt, Date.now()).run(); }
    if (a.op === 'shop') await put('c_shop', a.on ? 'on' : 'off');
  }
  const LK = { new: ['noNew'], br: ['noBackup', 'noRestore'], redeem: ['noRedeem'], shop: ['noShop'], game: ['noGame'] };
  if (a.act === 'locks' && Object.hasOwn(LK, a.k)) for (const k of LK[a.k]) await db.prepare('INSERT OR REPLACE INTO shield (k,v) VALUES (?,?)').bind(k, a.on ? 1 : 0).run();
  if (a.act === 'lockdown') for (const k of ['noNew', 'noBackup', 'noRestore']) await db.prepare('INSERT OR REPLACE INTO shield (k,v) VALUES (?,?)').bind(k, a.on ? 1 : 0).run();
  if (a.act === 'set' && ['x_dcgame', 'x_dclevel', 'x_feedback'].includes(a.k)) {
    const put = (k, v) => db.prepare('INSERT OR REPLACE INTO setting (k,v) VALUES (?,?)').bind(k, v).run();
    const old = await db.prepare('SELECT v FROM setting WHERE k=?').bind(a.k).first();
    if (a.k === 'x_feedback') { if (tidy(a.v, 300)) await put('x_fbv', String(Date.now())); }
    else if ((old ? old.v : '') !== tidy(a.v, 300)) { await put('x_dcv', String(Date.now())); await put('x_dcday', String(dayNo(Date.now()))); }
  }
  if (a.act === 'pagelock') {
    const pages = String(a.pages || '').replace(/[^a-z,]/g, '').slice(0, 200), ids = a.all ? ['all'] : (Array.isArray(a.uids) ? a.uids : []).filter(isUid).slice(0, 500);
    if (a.all && !pages) await db.prepare("DELETE FROM setting WHERE substr(k,1,3)='ph_'").run();
    else for (const id of ids) await db.prepare('INSERT OR REPLACE INTO setting (k,v) VALUES (?,?)').bind('ph_' + id, pages ? pages + '|' + Date.now() : '').run();
  }
  if (a.act === 'night') for (const k of ['nfrom', 'nto', 'ndfrom', 'ndto', 'noff'])
    await db.prepare('INSERT OR REPLACE INTO setting (k,v) VALUES (?,?)').bind('x_' + k, a.off ? (k === 'noff' ? 'off' : '') : k === 'noff' ? '' : tidy(a[k], 10)).run();
  if (a.act === 'set' && /^(banner|bad|x_[a-z]+)$/.test(a.k)) await db.prepare('INSERT OR REPLACE INTO setting (k,v) VALUES (?,?)').bind(a.k, tidy(a.v, 300)).run();
  if (a.act === 'watch' && isUid(a.uid)) await db.prepare(a.on ? 'INSERT OR IGNORE INTO watch (uid) VALUES (?)' : 'DELETE FROM watch WHERE uid=?').bind(a.uid).run();
  if (a.act === 'clean') { const old = Date.now() - 364 * DAY; await db.prepare('DELETE FROM audit WHERE at<?').bind(old).run(); await db.prepare('DELETE FROM sec_log WHERE at<?').bind(old).run(); await db.prepare('DELETE FROM notice_seen WHERE id NOT IN (SELECT id FROM notices)').run(); }
  if (a.act === 'welcome') {
    if (a.on && tidy(a.title, 60) && tidy(a.msg, 400)) await db.prepare('INSERT OR REPLACE INTO welcome (id,title,msg) VALUES (1,?,?)').bind(tidy(a.title, 60), tidy(a.msg, 400)).run();
    else await db.prepare('DELETE FROM welcome').run();
  }
  if (a.act === 'ip' && a.ip) await db.prepare(a.on ? 'INSERT OR REPLACE INTO ip_block (ip,at) VALUES (?,' + Date.now() + ')' : 'DELETE FROM ip_block WHERE ip=?').bind(String(a.ip)).run();
  if (a.act === 'clear') await db.prepare('DELETE FROM sec_log').run();
  if (a.act === 'shield' && ['noNew', 'noBackup', 'noRestore', 'g_bulb', 'g_water', 'g_word'].includes(a.k)) await db.prepare('INSERT OR REPLACE INTO shield (k,v) VALUES (?,?)').bind(a.k, a.on ? 1 : 0).run();
  if (a.act === 'cc' && /^[A-Z0-9]{2}$/.test(a.cc)) await db.prepare(a.on ? 'INSERT OR IGNORE INTO cc_block (cc) VALUES (?)' : 'DELETE FROM cc_block WHERE cc=?').bind(a.cc).run();
  if (a.act === 'bulk' && Array.isArray(a.uids)) for (const uid of a.uids.filter(isUid).slice(0, 200)) {
    const why = a.on ? tidy(a.reason, 180) || 'Blocked by administrator' : null;
    await db.prepare('INSERT INTO player_control (uid,blocked,reason,blocked_at) VALUES (?,?,?,?) ON CONFLICT(uid) DO UPDATE SET blocked=excluded.blocked, reason=excluded.reason, blocked_at=excluded.blocked_at')
      .bind(uid, a.on ? 1 : 0, why, a.on ? Date.now() : null).run();
  }
  await db.prepare('DELETE FROM player_history WHERE created<?').bind(Date.now() - 364 * DAY).run();
  const rows = async q => (await db.prepare(q).all()).results;
  const players = (await rows(LIST + 'WHERE o.uid NOT IN (SELECT uid FROM bin) ORDER BY o.rowid DESC LIMIT 500')).map(parseRow);
  const days = new Map((await rows('SELECT uid,SUM(n) AS n FROM sessions GROUP BY uid')).map(x => [x.uid, x.n]));
  const flags = await rows('SELECT uid,why FROM cheat_flag WHERE at>' + (Date.now() - 30 * DAY) + ' ORDER BY at DESC LIMIT 1000');
  for (const p of players) {
    p.levels = GAMES.reduce((t, id) => t + (p.g && p.g[id] ? p.g[id][0] | 0 : 0), 0);
    p.sessions = days.get(p.uid) || 0;
    const stars = GAMES.map(id => p.g && p.g[id] ? String(p.g[id][1]) : '').join('');
    const age = Math.max(1, (Date.now() - (p.first_seen || Date.now())) / DAY);
    p.why = [p.levels > 50 && p.levels > 40 * Math.max(1, p.sessions) && ['Too many levels per session', 50],
      p.levels > 100 && p.levels / age > 150 && ['Too many levels per day', 30],
      p.levels > 100 && /^3+$/.test(stars) && ['Every level has 3 stars', 20]].filter(Boolean);
    for (const id of GAMES) { const o = p.g && p.g[id]; if (o && o[0] >= 100 && /^3+$/.test(String(o[1]))) p.why.push([id + ': 100+ levels, all perfect', 15]); }
    const f = flags.filter(x => x.uid === p.uid);
    if (f.length) p.why.push(['Impossible speed ' + f.length + ' time(s), latest ' + f[0].why, Math.min(80, 40 + 10 * f.length)]);
    p.risk = p.why.reduce((t, x) => t + x[1], 0);
    p.sus = p.risk > 0;
    p.per = GAMES.map(id => p.g && p.g[id] ? p.g[id][0] | 0 : 0);
    p.three = GAMES.map(id => p.g && p.g[id] ? String(p.g[id][1]).split('3').length - 1 : 0);
    p.stars = GAMES.map(id => p.g && p.g[id] ? [...String(p.g[id][1])].reduce((t, c) => t + (+c || 0), 0) : 0);
    delete p.g;
  }
  return reply(await allOf({ ok: true, players,
    coinBal: (async () => await rows('SELECT uid,bal FROM coins'))(),
    coinLog: (async () => await rows('SELECT uid,ref,amt,at FROM coin_log WHERE at>' + (Date.now() - 364 * DAY) + ' ORDER BY at DESC LIMIT 20000'))(),
    coinCfg: (async () => await coinCfg(db))(),
    abk: (async () => (await rows('SELECT c.k,c.uid,c.mode,c.created,c.status,o.name FROM codes c LEFT JOIN owners o ON o.uid=c.uid WHERE c.status IN (0,1,4,5) ORDER BY c.created DESC LIMIT 500')).map(x => ({ ...x, until: x.created + lifeOf(x.mode) })).filter(x => x.until > Date.now()))(),
    ark: (async () => (await rows('SELECT a.uid,a.created,o.name FROM akeys a LEFT JOIN owners o ON o.uid=a.uid ORDER BY a.created DESC LIMIT 500')).map(x => ({ ...x, until: x.created + RKEY_LIFE })).filter(x => x.until > Date.now()))(),
    bklog: (async () => (await rows('SELECT c.k,c.uid,c.name,c.mode,c.status,c.created,o.name AS owner FROM codes c LEFT JOIN owners o ON o.uid=c.uid ORDER BY c.created DESC LIMIT 1000')).map(x => ({ ...x, life: lifeOf(x.mode) })))(),
    bkev: (async () => await rows("SELECT h.uid,h.kind,h.detail,h.created,o.name FROM player_history h LEFT JOIN owners o ON o.uid=h.uid WHERE h.kind IN ('backup','restore','restore_try') ORDER BY h.created DESC LIMIT 3000"))(),
    acodes: (async () => await rows("SELECT substr(k,8) AS code, v FROM setting WHERE substr(k,1,7)='c_code_'"))(),
    pcodes: (async () => await rows('SELECT p.*, a.name AS mn, u.name AS un FROM pcodes p LEFT JOIN owners a ON a.uid=p.maker LEFT JOIN owners u ON u.uid=p.user ORDER BY p.made DESC LIMIT 2000'))(),
    rperm: (async () => await rows('SELECT * FROM rperm WHERE gen=1 OR red=1'))(),
    plocks: (async () => await rows("SELECT substr(k,4) AS uid, v FROM setting WHERE substr(k,1,3)='ph_' AND v<>''"))(),
    rblock: (async () => await rows('SELECT * FROM rblock'))(),
    priceLog: (async () => await rows('SELECT * FROM price_log ORDER BY id DESC LIMIT 2000'))(),
    coinTop: (async () => await (async () => { const c = await db.prepare("SELECT v FROM setting WHERE k='top10'").first(); if (c) { const o = JSON.parse(c.v); if (Date.now() - o.at < 43200000) return o.list; } const list = await rows('SELECT uid,bal FROM coins ORDER BY bal DESC LIMIT 10'); await db.prepare("INSERT OR REPLACE INTO setting (k,v) VALUES ('top10',?)").bind(JSON.stringify({ at: Date.now(), list })).run(); return list; })())(),
    coinSales: (async () => (await rows("SELECT COUNT(*) AS n, COALESCE(-SUM(amt),0) AS total FROM coin_log WHERE amt<0 AND (substr(ref,1,4)='own:' OR substr(ref,1,5)='hint:')"))[0])(),
    streaks: (async () => await rows('SELECT uid,n,last,box,total FROM streak ORDER BY total DESC, n DESC'))(),
    today: (async () => dayNo(Date.now()))(),
    answers: (async () => await rows('SELECT uid,q,a,at FROM answer ORDER BY at DESC LIMIT 5000'))(),
    locks: (async () => await rows("SELECT uid,g,at FROM game_lock UNION ALL SELECT '*', substr(k,3), 0 FROM shield WHERE v=1 AND k LIKE 'g%'"))(),
    reads: (async () => await rows('SELECT id,uid,at FROM notice_seen ORDER BY at DESC LIMIT 2000'))(),
    hist: (async () => await rows('SELECT uid,kind,detail,created FROM player_history WHERE created>' + (Date.now() - 364 * DAY) + ' ORDER BY created DESC LIMIT 20000'))(),
    codeList: (async () => await rows('SELECT uid,mode,status,created FROM codes ORDER BY created DESC LIMIT 1000'))(),
    settings: (async () => Object.fromEntries((await rows('SELECT k,v FROM setting')).map(x => [x.k, x.v])))(),
    watch: (async () => (await rows('SELECT uid FROM watch')).map(x => x.uid))(),
    codes: (async () => await rows('SELECT uid, COUNT(*) AS n, MAX(created) AS last FROM codes GROUP BY uid'))(),
    perms: (async () => await rows('SELECT uid,backup_block_until AS b,restore_block_until AS r FROM player_permissions'))(),
    keys: (async () => (await rows('SELECT uid FROM akeys')).map(x => x.uid))(),
    size: (async () => (await rows('SELECT (SELECT COUNT(*) FROM owners) AS players, (SELECT COUNT(*) FROM notices) AS messages, (SELECT COUNT(*) FROM audit) AS admin_logs, (SELECT COUNT(*) FROM sec_log) AS security_logs, (SELECT COUNT(*) FROM codes) AS backup_codes'))[0])(),
    userIps: (async () => await rows('SELECT uid,ip,city,at FROM seen_ip ORDER BY at DESC LIMIT 2000'))(),
    pnotes: (async () => Object.fromEntries((await rows('SELECT uid,note FROM pnote')).map(x => [x.uid, x.note])))(),
    temps: (async () => await rows('SELECT uid,until FROM temp_ban'))(),
    ubBlk: (async () => await rows('SELECT uid,reason,blocked_at AS at FROM player_control WHERE blocked=1'))(),
    ubNames: (async () => await rows('SELECT uid,name FROM owners LIMIT 20000'))(),
    ubLb: (async () => await rows('SELECT uid,hidden_at AS at,0 AS until FROM lb_admin WHERE wk=0 AND hidden=1 UNION ALL SELECT uid,deleted_at,until_at FROM lb_snooze'))(),
    welcome: (async () => (await rows('SELECT title,msg FROM welcome'))[0] || null)(),
    traffic: (async () => await rows('SELECT cc, SUM(n) AS n, SUM(CASE WHEN day=' + (dayNo(Date.now()) | 0) + ' THEN n ELSE 0 END) AS today FROM traffic GROUP BY cc ORDER BY n DESC'))(),
    ccs: (async () => (await rows('SELECT cc FROM cc_block')).map(x => x.cc))(),
    multi: (async () => await rows('SELECT x.ip, x.city, group_concat(x.uid) AS uids FROM seen_ip x JOIN owners o ON o.uid=x.uid WHERE o.uid NOT IN (SELECT uid FROM bin) GROUP BY x.ip, x.city HAVING COUNT(*)>1 LIMIT 100'))(),
    audit: (async () => await rows('SELECT * FROM audit WHERE at>' + (Date.now() - 364 * DAY) + ' ORDER BY id DESC LIMIT 5000'))(),
    maintenance: (async () => (await getMaintenance(db)).maintenance)(),
    logs: (async () => await rows('SELECT s.*, o.name FROM sec_log s LEFT JOIN owners o ON o.uid=s.uid ORDER BY s.at DESC LIMIT 5000'))(),
    ips: (async () => await rows('SELECT * FROM ip_block ORDER BY at DESC'))(),
    shield: (async () => Object.fromEntries((await rows('SELECT k,v FROM shield')).map(x => [x.k, x.v])))(),
    notes: (async () => (await liveNotices(db)).filter(n => n.target !== undefined))(),
    seen: (async () => Object.fromEntries((await rows('SELECT id,COUNT(*) AS n FROM notice_seen GROUP BY id')).map(x => [x.id, x.n])))()
  }));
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
    if (exists && !waiting) { // the owner took this ID back: return this phone's own profile
      const dk = await sha(b.dk);
      const mine = await db.prepare('SELECT o.uid, o.name, o.name_at FROM swap s JOIN owners o ON o.uid=s.old AND o.dk=s.dk JOIN retired r ON r.uid=s.old WHERE s.uid=? AND s.dk=?').bind(b.uid, dk).first();
      if (mine) {
        for (const t of ['retired', 'dropped_temp']) await db.prepare('DELETE FROM ' + t + ' WHERE uid=?').bind(mine.uid).run();
        await db.prepare('DELETE FROM swap WHERE uid=? AND dk=?').bind(b.uid, dk).run();
        return fail('giveback', { uid: mine.uid, name: mine.name, nameAt: mine.name_at || 0, save: await readSave(db, mine.uid) });
      }
    }
    return exists ? fail(waiting ? 'transfer' : 'owner') : reply({ ok: true, fresh: true });
  }
  const now = Date.now(), day = dayNo(now);
  const prev = await db.prepare('SELECT last_seen FROM player_control WHERE uid=?').bind(b.uid).first();
  const newSession = !prev || !prev.last_seen || now - prev.last_seen > 5 * 60e3 || dayNo(prev.last_seen) !== day;
  await db.prepare('INSERT INTO player_control (uid,blocked,reason,blocked_at,last_seen,first_seen) VALUES (?,0,NULL,NULL,?,?) ON CONFLICT(uid) DO UPDATE SET last_seen=excluded.last_seen, first_seen=COALESCE(player_control.first_seen,excluded.first_seen)').bind(b.uid, now, now).run();
  if (newSession) await dropOld(db, b.uid, b.dk);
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
async function maintenanceStatus(db, p) {
  const u = p.get('u'), cfg = Object.fromEntries((await db.prepare("SELECT k,v FROM setting WHERE substr(k,1,2)='x_'").all()).results.map(x => [x.k.slice(2), x.v]));
  cfg.plock = (await db.prepare('SELECT v FROM setting WHERE k IN (?,?)').bind('ph_all', 'ph_' + (u || '')).all()).results.map(x => String(x.v).split('|')).filter(v => v[0] && +v[1] > Date.now() - 60 * DAY).map(v => v[0]).join(',');
  let streak = null, got = 0;
  const days = Math.max(2, Math.min(30, parseInt(cfg.skdays, 10) || 7)), hints = Math.max(1, Math.min(20, parseInt(cfg.skhint, 10) || 5)), today = dayNo(Date.now());
  if (isUid(u) && await db.prepare('SELECT uid FROM owners WHERE uid=?').bind(u).first()) {
    let r = await db.prepare('SELECT * FROM streak WHERE uid=?').bind(u).first() || { n: 0, last: 0, box: 0, total: 0 };
    if (p.get('streak') === 'done' && r.last !== today && String(cfg.skoff || '').trim().toLowerCase() !== 'off') {
      r.n = r.last === today - 1 && r.n < days ? r.n + 1 : 1; r.last = today;
      if (r.n >= days) { r.box++; r.total++; await coinAdd(db, u, 'sk:' + today, (await coinCfg(db)).streak); }
      await db.prepare('INSERT OR REPLACE INTO streak (uid,n,last,box,total) VALUES (?,?,?,?,?)').bind(u, r.n, r.last, r.box, r.total).run();
    }
    if (p.get('streak') === 'claim') {
      const c = await db.prepare('UPDATE streak SET box=box-1 WHERE uid=? AND box>0').bind(u).run();
      if (c.meta.changes) { got = hints; r.box--; await coinAdd(db, u, 'box:' + hex(8), 200); }
    }
    const alive = r.last === today || (r.last === today - 1 && r.n < days);
    streak = { n: alive ? r.n : 0, today: r.last === today, box: r.box };
  }
  if (streak) Object.assign(streak, { days, hints, got, coins: got ? 200 : 0 });
  if (isUid(u) && streak) {
    const save = (q, a) => db.prepare('INSERT OR REPLACE INTO answer (uid,q,a,at) VALUES (?,?,?,?)').bind(u, q, a, Date.now()).run();
    if (cfg.poll && ['Yes', 'No'].includes(p.get('vote'))) await save('poll:' + cfg.poll, p.get('vote'));
    if (cfg.feedback && tidy(p.get('fb'), 200)) await save('fb:' + dayNo(Date.now()), tidy(p.get('fb'), 200));
  }
  const off = Object.fromEntries((await db.prepare('SELECT k,v FROM shield').all()).results.map(x => [x.k, !!x.v]));
  for (const x of (await db.prepare("SELECT g FROM game_lock WHERE uid='*' OR (uid=? AND at>unixepoch()*1000-5184000000)").bind(isUid(u) ? u : '*').all()).results) off['g_' + x.g] = true;
  const banner = await db.prepare("SELECT v FROM setting WHERE k='banner'").first();
  return reply({ ok: true, ...(await getMaintenance(db)), off, banner: banner ? banner.v : '', cfg, day: today, streak });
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
async function tagRows(db, list) { // lock/block tags for each player in a list
  const now = Date.now(), q = async s => (await db.prepare(s).all()).results;
  const [gl, rb, tb, ph] = await Promise.all([q('SELECT uid,g FROM game_lock'), q('SELECT uid,gen,red,shop FROM rblock'), q('SELECT uid,until FROM temp_ban'), q("SELECT substr(k,4) AS uid,v FROM setting WHERE substr(k,1,3)='ph_'")]);
  const live = v => v === 1 || v > now;
  for (const p of list) {
    const t = [], r = rb.find(x => x.uid === p.uid), mine = x => x.uid === p.uid || x.uid === '*' || x.uid === 'all';
    if (p.blocked) t.push('⛔ Blocked');
    if (tb.some(x => x.uid === p.uid && x.until > now)) t.push('⛔ Temp block');
    gl.filter(mine).forEach(x => t.push('🔒 Game lock: ' + x.g));
    if (r && live(r.shop)) t.push('🔒 Shop blocked');
    if (r && live(r.red)) t.push('🔒 Redeem blocked');
    if (r && live(r.gen)) t.push('🔒 Code blocked');
    if (ph.some(x => mine(x) && x.v)) t.push('🔒 Page locked');
    p.tags = t;
  }
  return list;
}
const parseRow = x => ({ ...x, g: x.g ? JSON.parse(x.g) : null });
const LIST = 'SELECT o.uid, o.name, pc.first_seen, c.g, c.updated, COALESCE(pc.blocked,0) AS blocked, pc.reason, pc.blocked_at, pc.last_seen, ge.cc, ge.region, ge.city, (SELECT at FROM retired rt WHERE rt.uid=o.uid) AS retired_at, ' +
  "(SELECT MAX(created) FROM player_history h WHERE h.uid=o.uid AND h.kind='restore') AS access_at " +
  'FROM owners o LEFT JOIN cloud c ON c.uid=o.uid LEFT JOIN player_control pc ON pc.uid=o.uid LEFT JOIN geo ge ON ge.uid=o.uid ';

const allOf = async o => Object.fromEntries(await Promise.all(Object.entries(o).map(async ([k, v]) => [k, await v])));
async function dashboard(db) {
  const now = Date.now(), today = dayNo(now), monday = today - (today + 3) % 7;
  const from = monday - 7 * 7, dayFrom = monday - 9 * 7; // 8 weekly bars, 60+ daily rows
  const q1 = db.prepare(
    'SELECT (SELECT COUNT(*) FROM owners WHERE uid NOT IN (SELECT uid FROM bin)) AS players, ' +
    '(SELECT COUNT(*) FROM player_control WHERE last_seen>?1 AND uid NOT IN (SELECT uid FROM bin)) AS active, ' +
    '(SELECT COUNT(*) FROM player_control WHERE last_seen>?2 AND uid NOT IN (SELECT uid FROM bin)) AS day, ' +
    '(SELECT COUNT(*) FROM player_control WHERE blocked=1 AND uid NOT IN (SELECT uid FROM bin)) AS blocked'
  ).bind(now - 5 * 60e3, now - DAY).first();
  const q2 = db.prepare('SELECT day,COUNT(*) AS users FROM activity WHERE day>=? GROUP BY day').bind(dayFrom);
  const q3 = db.prepare('SELECT day,SUM(n) AS n FROM sessions WHERE day>=? GROUP BY day').bind(dayFrom);
  const q4 = db.prepare('SELECT (day+3)/7 AS w, COUNT(DISTINCT uid) AS users FROM activity WHERE day>=? GROUP BY w').bind(from);
  const [stats, { results: users }, { results: ses }, { results: weeks }, mt] = await Promise.all([q1, q2.all(), q3.all(), q4.all(), getMaintenance(db)]);
  const u = new Map(users.map(x => [x.day, x.users])), s = new Map(ses.map(x => [x.day, x.n])), w = new Map(weeks.map(x => [x.w, x.users]));
  const days = [];
  for (let d = dayFrom; d <= today; d++) days.push({ day: d, users: u.get(d) || 0, sessions: s.has(d) ? s.get(d) : null });
  const weekly = [];
  for (let m = from; m <= monday; m += 7) weekly.push({ day: m, users: w.get((m + 3) / 7) || 0 });
  return reply({ ok: true, now, today, monday, stats, days, weekly, maintenance: mt });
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
  const geo = await db.prepare('SELECT cc,region,city FROM geo WHERE uid=?').bind(uid).first();
  return reply({ ok: true, ...own, geo, rkey: live ? showKey(ak.k) : '', rkeyUntil: live ? ak.created + RKEY_LIFE : 0, rkeyNote, codes, permissions:perm, codeLife: CODE_LIFE, nameGap: NAME_GAP, codeGap: CODE_GAP,
    retiredAt: ((await db.prepare('SELECT at FROM retired WHERE uid=?').bind(uid).first()) || {}).at || 0,
    accessAt: ((await db.prepare("SELECT MAX(created) AS t FROM player_history WHERE uid=? AND kind='restore'").bind(uid).first()) || {}).t || 0,
    control: ctl || { blocked: 0, reason: null, last_seen: null }, save: await readSave(db, uid) });
}

async function removePlayer(db, uid) {
  const q = [db.prepare('INSERT OR REPLACE INTO deleted_players(uid,deleted_at) VALUES (?,?)').bind(uid, Date.now())];
  for (const t of ['board', 'lb_admin', 'lb_snooze', 'codes', 'cloud', 'rkeys', 'akeys', 'coins', 'coin_log', 'player_control', 'player_permissions', 'player_history', 'activity', 'sessions', 'admin_mark', 'retired', 'owners'])
    q.push(db.prepare('DELETE FROM ' + t + ' WHERE uid=?').bind(uid));
  await db.batch(q);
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
  if (e.ach) await achGrant(db, uid, String(e.ach));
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
const BIN_LIFE = 30 * DAY, IDLE_LIFE = 365 * DAY;
let purged = 0;
async function toBin(db, uid, reason) {
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO bin (uid,name,deleted_at,reason) SELECT uid,name,?,? FROM owners WHERE uid=?').bind(Date.now(), reason, uid),
    db.prepare('DELETE FROM board WHERE uid=?').bind(uid),
    db.prepare('DELETE FROM lb_admin WHERE uid=?').bind(uid),
    db.prepare('DELETE FROM lb_snooze WHERE uid=?').bind(uid)]);
}
async function fromBin(db, uid) {
  for (const t of ['retired', 'dropped_temp']) await db.prepare('DELETE FROM ' + t + ' WHERE uid=?').bind(uid).run();
  await db.prepare('DELETE FROM bin WHERE uid=?').bind(uid).run();
  await db.prepare('UPDATE player_control SET last_seen=? WHERE uid=?').bind(Date.now(), uid).run();
  await toBoard(db, uid);
}
async function purge(db) {
  if (Date.now() - purged < 36e5) return;
  purged = Date.now();
  await db.prepare('DELETE FROM player_history WHERE created<?').bind(purged - 365 * DAY).run();
  // accounts binned by the old 6 month rule come back before the 30 day bin can erase them
  for (const p of (await db.prepare("SELECT uid FROM bin WHERE reason='Offline 6 months' LIMIT 200").all()).results) await fromBin(db, p.uid);
  const old = (await db.prepare("SELECT uid FROM bin WHERE deleted_at<? AND reason IS NOT 'Replaced after restore' LIMIT 50").bind(purged - BIN_LIFE).all()).results;
  for (const p of old) { await removePlayer(db, p.uid); await db.prepare('DELETE FROM bin WHERE uid=?').bind(p.uid).run(); }
  const idle = (await db.prepare('SELECT uid FROM player_control WHERE last_seen<? AND uid NOT IN (SELECT uid FROM bin) LIMIT 50').bind(purged - IDLE_LIFE).all()).results;
  for (const p of idle) await toBin(db, p.uid, 'Offline 1 year');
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
const LOCK_NAME = { noGame: 'Game lock (all players)', noNew: 'New player lock', noBackup: 'Backup lock', noRestore: 'Restore lock', noRedeem: 'Redeem lock', noShop: 'Shop lock', g_bulb: 'Power Connect lock', g_water: 'Color Pour lock', g_word: 'Unlock It lock', g_menu: 'Menu lock' };
const GAME_NAME = { bulb: 'Power Connect', water: 'Color Pour', word: 'Unlock It', menu: 'Menu', full: 'Full game' };
// a readable picture of everything the admin can change; two of these are compared for the records
async function snapshot(db) {
  const m = new Map(), names = new Map();
  const seen = new Map(), run = s => db.prepare(s).all().catch(() => ({ results: [] })).then(r => r.results);
  const q = s => { if (!seen.has(s)) seen.set(s, run(s)); return seen.get(s); };
  const until = Date.now();
  // start every read together so a save waits once, not once per table
  ['SELECT uid,name FROM owners','SELECT k,v FROM shield','SELECT k,v FROM setting','SELECT uid,g FROM game_lock','SELECT maintenance,message FROM global_control','SELECT uid,bal FROM coins','SELECT uid,blocked FROM player_control WHERE blocked=1','SELECT uid,gen,red,shop FROM rblock','SELECT ip FROM ip_block','SELECT cc FROM cc_block','SELECT uid FROM watch','SELECT id,title FROM notices'].forEach(q);
  for (const r of await q('SELECT uid,name FROM owners')) names.set(r.uid, r.name);
  const who = u => u === '*' || u === 'all' ? 'All players' : (names.get(u) || 'Player') + ' (PM-' + String(u).slice(0, 12).toUpperCase() + ')';
  const put = (k, v, none) => m.set(k, { v: String(v).slice(0, 80), none });
  for (const [u, n] of names) put('Player name · PM-' + u.slice(0, 12).toUpperCase(), n, 'Removed');
  for (const r of await q('SELECT k,v FROM shield')) if (r.v) put(LOCK_NAME[r.k] || r.k, 'LOCKED', 'OPEN');
  for (const r of await q('SELECT k,v FROM setting')) {
    if (['x_dcv', 'x_fbv', 'x_dcday', 'c_pv2', 'top10'].includes(r.k) || String(r.v).startsWith('{"at":')) continue;
    if (r.k === 'c_prices' || r.k === 'c_isale') { try { for (const [id, v] of Object.entries(JSON.parse(r.v))) put((r.k === 'c_prices' ? 'Price · ' : 'Sale · ') + id.replace(/:(\d+)/, (x, n) => ' #' + (+n + 1)), typeof v === 'number' ? v : v.p + ' coins', 'Normal'); } catch (e) {} }
    else put('Setting · ' + r.k.replace(/^[cx]_/, ''), r.v, 'Default');
  }
  for (const r of await q('SELECT uid,g FROM game_lock')) put((GAME_NAME[r.g] || r.g) + ' lock · ' + who(r.uid), 'LOCKED', 'OPEN');
  for (const r of await q('SELECT maintenance,message FROM global_control')) { put('Maintenance', r.maintenance ? 'ON' : 'OFF', 'OFF'); put('Maintenance message', r.message || '', ''); }
  for (const r of await q('SELECT uid,bal FROM coins')) put('Coins · ' + who(r.uid), r.bal, '0');
  for (const r of await q('SELECT uid,blocked FROM player_control WHERE blocked=1')) put('Block · ' + who(r.uid), 'BLOCKED', 'Not blocked');
  for (const r of await q('SELECT uid,gen,red,shop FROM rblock')) { if (r.shop) put('Shop block · ' + who(r.uid), 'BLOCKED', 'Open'); if (r.red > Date.now()) put('Redeem block · ' + who(r.uid), 'BLOCKED', 'Open'); if (r.gen > Date.now()) put('Code making block · ' + who(r.uid), 'BLOCKED', 'Open'); }
  for (const r of await q('SELECT uid FROM temp_ban WHERE until>' + until)) put('Temporary block · ' + who(r.uid), 'BLOCKED', 'Not blocked');
  for (const r of await q('SELECT ip FROM ip_block')) put('IP ' + r.ip, 'BLOCKED', 'Open');
  for (const r of await q('SELECT cc FROM cc_block')) put('Country ' + r.cc, 'BLOCKED', 'Open');
  for (const r of await q('SELECT uid FROM watch')) put('Watchlist · ' + who(r.uid), 'Added', 'Not added');
  for (const r of await q('SELECT id,title FROM notices')) put('Message #' + r.id, r.title, 'Removed / none');
  return m;
}
function changes(a, b, locks) {
  const out = [], same = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k), y = b.get(k), none = (x || y).none, from = x ? x.v : none, to = y ? y.v : none;
    if (from !== to) out.push(k + ': ' + from + ' → ' + to);
  }
  if (locks) for (const [k, n] of Object.entries(LOCK_NAME)) if (!out.some(t => t.startsWith(n + ':'))) same.push(n + ': ' + (b.has(n) ? 'LOCKED' : 'OPEN'));
  return { changed: out.length > 60 ? out.slice(0, 60).concat('…and ' + (out.length - 60) + ' more') : out, same };
}
let swept = 0, auditColumn = false;
async function admin(db, b, ip, env) {
  const denied = await adminGate(db, b.key, ip, env);
  if (denied) return denied;
  await purge(db);
  if (Date.now() - swept > 60000) { swept = Date.now(); await Promise.all([sweepRetired(db), expireCodes(db)]); }
  if (!auditColumn) { await db.prepare('ALTER TABLE audit ADD COLUMN detail TEXT').run().catch(() => {}); auditColumn = true; }
  if (b.dup) {
    if (b.dup === 'delete' && isUid(b.uid) && ((await duplicates(db)).some(d => d.old.uid === b.uid) || await db.prepare('SELECT 1 FROM seen_ip a JOIN seen_ip x ON x.ip=a.ip AND x.uid<>a.uid WHERE a.uid=? AND x.uid NOT IN (SELECT uid FROM bin)').bind(b.uid).first())) {
      const info = await auditDetail(db, { uid: b.uid });
      await toBin(db, b.uid, 'Duplicate account');
      await db.prepare('INSERT INTO audit (action,ip,place,device,at,detail) VALUES (?,?,?,?,?,?)').bind('duplicate delete', ip, b.place || '', b.dev || '', Date.now(), info).run();
    }
    return reply({ ok: true, items: await duplicates(db) });
  }
  if (b.auditClear) { await db.prepare('DELETE FROM audit').run(); return reply({ ok: true }); }
  const action = b.sec ? b.sec.act && b.sec.act !== 'none' && 'security: ' + b.sec.act : b.act && b.act.type ? 'leaderboard: ' + b.act.type : b.bin && b.bin !== 'list' ? 'bin: ' + b.bin
    : ['maintenance', 'noteSave', 'noteDelete', 'edit', 'block', 'delete', 'permission', 'rkey', 'cancelCodes', 'cancelCode'].find(k => b[k] !== undefined);
  const extra = [b.permission && b.permission.action, b.sec && b.sec.on !== undefined && (b.sec.on ? 'on' : 'off'), b.id && 'player ' + String(b.id).slice(0, 12).toUpperCase(), b.sec && b.sec.uids && b.sec.uids.length + ' players'].filter(Boolean).join(' · ');
  let rec = null, before = null, info = null;
  if (action) { info = await auditDetail(db, b); before = await snapshot(db); rec = await db.prepare('INSERT INTO audit (action,ip,place,device,at,detail) VALUES (?,?,?,?,?,?)').bind((action + (extra ? ' · ' + extra : '')).slice(0, 160), ip, String(b.place || ''), String(b.dev || ''), Date.now(), info).run(); }
  if (b.block !== undefined && b.id) await db.prepare('DELETE FROM temp_ban WHERE uid=?').bind(String(b.id)).run();
  if (b.bin) {
    const id = String(b.uid || '');
    const inBin = await db.prepare('SELECT uid FROM bin WHERE uid=?').bind(id).first();
    if (inBin && b.bin === 'restore') await fromBin(db, id);
    if (inBin && b.bin === 'erase') { await removePlayer(db, id); await db.prepare('DELETE FROM bin WHERE uid=?').bind(id).run(); }
    return reply({ ok: true, items: (await db.prepare('SELECT b.uid,b.name,b.deleted_at,b.reason,c.g FROM bin b LEFT JOIN cloud c ON c.uid=b.uid ORDER BY b.deleted_at DESC LIMIT 500').all()).results, life: BIN_LIFE });
  }
  const res = await adminMain(db, b, ip, env), data = await res.clone().json().catch(() => null);
  let patched = false;
  if (rec) {
    const d = { ...JSON.parse(info), ...changes(before, await snapshot(db), ['locks', 'lockdown', 'shield'].includes(b.sec && b.sec.act)), failed: !res.ok || !!(data && data.ok === false) };
    const id = rec.meta.last_row_id, text = JSON.stringify(d);
    await db.prepare('UPDATE audit SET detail=? WHERE id=?').bind(text, id).run();
    const row = data && Array.isArray(data.audit) && data.audit.find(r => r.id === id);
    if (row) { row.detail = text; patched = true; }
  }
  if (!data) return res;
  const gone = new Set((await db.prepare('SELECT uid FROM bin').all()).results.map(x => x.uid));
  if (!gone.size) return patched ? reply(data, res.status) : res;
  for (const k in data) if (Array.isArray(data[k])) data[k] = data[k].filter(x => !(x && gone.has(x.uid)));
  return reply(data, res.status);
}
// what was changed, and for which players (names are saved now, so they stay even if a player is deleted)
async function auditDetail(db, b) {
  const lines = [], ids = new Set();
  const walk = (v, k) => {
    if (typeof v === 'string' && isUid(v)) ids.add(v);
    else if (v && typeof v === 'object') for (const x in v) walk(v[x], Array.isArray(v) ? k : x);
    else if (v !== undefined && v !== null && v !== '' && lines.length < 30) lines.push(k + ': ' + String(v).slice(0, 100));
  };
  for (const k in b) if (!['key', 'place', 'dev'].includes(k)) walk(b[k], k);
  const players = [];
  for (const id of [...ids].slice(0, 100)) {
    const r = await db.prepare('SELECT name FROM owners WHERE uid=?').bind(id).first() || await db.prepare('SELECT name FROM bin WHERE uid=?').bind(id).first();
    players.push({ id: 'PM-' + id.slice(0, 12).toUpperCase(), name: r ? r.name : 'Unknown' });
  }
  players.sort((x, y) => String(x.name).localeCompare(String(y.name)));
  return JSON.stringify({ lines, players });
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
  if (b.sec) return security(db, b.sec);
  if (b.dashboard) return dashboard(db);
  if (b.graphs) return graphs(db);
  if (b.lb !== undefined) {
    const wk = 0;
    await ensureBoard(db);
    if (b.act && b.act.type === 'save') {
      const changes = Array.isArray(b.act.changes) ? b.act.changes.slice(0, 500) : [];
      for (const a of changes) {
        if (!a || !isUid(a.uid)) continue;
        if (a.type === 'remove') await db.prepare('INSERT INTO lb_admin (wk,uid,hidden,pos,hidden_at) VALUES (0,?,1,NULL,?) ON CONFLICT(wk,uid) DO UPDATE SET hidden=1,pos=NULL,hidden_at=excluded.hidden_at').bind(a.uid,Date.now()).run();
        else if (a.type === 'delete') { const now=Date.now(); await db.prepare('INSERT INTO lb_snooze(uid,deleted_at,until_at) VALUES (?,?,?) ON CONFLICT(uid) DO UPDATE SET deleted_at=excluded.deleted_at,until_at=excluded.until_at').bind(a.uid,now,now+DAY).run(); await db.prepare('DELETE FROM lb_admin WHERE wk=0 AND uid=?').bind(a.uid).run(); }
        else if (a.type === 'pin' && Number.isInteger(a.pos) && a.pos >= 1 && a.pos <= 20) {
          await db.prepare('UPDATE lb_admin SET pos=NULL WHERE wk=0 AND pos=?').bind(a.pos).run();
          await db.prepare('INSERT INTO lb_admin (wk,uid,hidden,pos) VALUES (0,?,0,?) ON CONFLICT(wk,uid) DO UPDATE SET hidden=0,pos=excluded.pos').bind(a.uid,a.pos).run();
        } else if (a.type === 'unhide') await db.prepare('DELETE FROM lb_snooze WHERE uid=?').bind(a.uid).run();
        else if (a.type === 'auto') await db.prepare('DELETE FROM lb_admin WHERE wk=0 AND uid=?').bind(a.uid).run();
      }
      if (typeof b.act.off === 'boolean') await db.prepare('INSERT INTO lb_all_state (id,off) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET off=excluded.off').bind(b.act.off?1:0).run();
    }
    const r = await ranked(db, wk), state = await db.prepare('SELECT off FROM lb_all_state WHERE id=1').first();
    return reply({ ok: true, off: !!(state && state.off), list: r.list.slice(0, 500), hidden: r.hidden, snoozed: r.snoozed });
  }
  if (b.msglog) { await db.prepare('CREATE TABLE IF NOT EXISTS msglog (at INTEGER, msg TEXT, ids TEXT)').run(); const r = await db.prepare('SELECT at,msg,ids FROM msglog WHERE at>? ORDER BY at DESC LIMIT 200').bind(Date.now() - Math.min(365, b.msglog | 0) * 864e5).all(); return reply({ ok: true, log: r.results }); }
  if (b.notes || b.noteSave || b.noteDelete) {
    if (b.noteSave) { const error = await saveNotice(db, b.noteSave); if (error) return fail(error);
      if (Array.isArray(b.noteSave.to)) { await db.prepare('CREATE TABLE IF NOT EXISTS msglog (at INTEGER, msg TEXT, ids TEXT)').run(); await db.prepare('INSERT INTO msglog (at,msg,ids) VALUES (?,?,?)').bind(Date.now(), String(b.noteSave.msg).slice(0, 400), JSON.stringify(b.noteSave.to.slice(0, 500))).run(); } }
    if (b.noteDelete) await db.prepare('DELETE FROM notices WHERE id=?').bind(b.noteDelete | 0).run();
    return reply({ ok: true, notes: await liveNotices(db) });
  }
  if (b.moves && b.moves.cancel) { // stop an active backup code
    const k = String(b.moves.cancel);
    const x = await db.prepare('UPDATE codes SET status=3 WHERE k=? AND status IN (0,1,4,5) RETURNING uid').bind(k).first();
    if (!x) return reply({ ok: true, cancelled: false });
    await db.prepare('UPDATE owners SET code_at=0 WHERE uid=?').bind(x.uid).run();
    await history(db, x.uid, 'codes_cancelled', { count: 1, codeId: k, at: Date.now() });
    return reply({ ok: true, cancelled: true });
  }
  if (b.moves) { // backup / restore history
    const m = b.moves, from = +m.from || 0, to = +m.to || 9e15, off = Math.max(0, m.page | 0) * 5;
    const { results } = await db.prepare("SELECT uid,kind,detail,created FROM player_history WHERE kind IN ('backup','restore') AND kind=? AND created>=? AND created<=? ORDER BY created DESC LIMIT 6 OFFSET ?").bind(m.kind === 'backup' ? 'backup' : 'restore', from, to, off).all();
    const who = async u => { const x = await db.prepare('SELECT name FROM owners WHERE uid=?').bind(u).first(); return (x ? x.name : 'Removed player') + ' · PM-' + u.slice(0, 12).toUpperCase(); };
    const rows = [];
    for (const r of results.slice(0, 5)) {
      const d = JSON.parse(r.detail || '{}'), id = d.codeId || d.backupId || '';
      const rel = id ? (await db.prepare("SELECT kind,detail,created FROM player_history WHERE uid=? AND kind IN ('restore','restore_try') AND instr(detail,?)>0 ORDER BY created DESC").bind(r.uid, id).all()).results : [];
      const all = [d, ...rel.map(x => JSON.parse(x.detail || '{}'))], get = k => (all.find(x => x[k]) || {})[k] || '';
      const code = id ? await db.prepare('SELECT status FROM codes WHERE k=?').bind(id).first() : null;
      const done = rel.find(x => x.kind === 'restore');
      const open = code && [0, 1, 4, 5].includes(code.status) && !(d.expires <= Date.now());
      const status = r.kind === 'restore' || done ? 'Complete' : open ? (code.status === 0 ? 'Active' : 'In progress') : d.expires <= Date.now() ? 'Expired' : code && code.status === 3 ? 'Cancelled' : 'Invalid';
      rows.push({ id: status === 'Active' || status === 'In progress' ? id : '', expires: d.expires || 0, at: r.created, status, from: await who(r.uid), to: get('tempId') ? (get('tempName') || 'New profile') + ' · ' + get('tempId') : '',
        fromDevice: [d.oldDevice || (r.kind === 'backup' ? d.device : ''), d.oldPlace || ''].filter(Boolean).join(' · '),
        toDevice: r.kind === 'restore' ? [get('device'), get('place')].filter(Boolean).join(' · ') : rel.length ? [JSON.parse(rel[0].detail).device, JSON.parse(rel[0].detail).place].filter(Boolean).join(' · ') : '',
        type: d.deviceType === 'same_device' || d.mode === 'self' ? 'Same device' : 'Another device', restoredAt: done ? done.created : 0 });
    }
    return reply({ ok: true, rows, more: results.length > 5 });
  }
  if (b.blockedList) {
    const { results } = await db.prepare(LIST + 'WHERE pc.blocked=1 ORDER BY pc.blocked_at DESC LIMIT 500').all();
    return reply({ ok: true, players: await tagRows(db, results.map(parseRow)) });
  }
  if (b.activeList) {
    const { results } = await db.prepare(LIST + 'WHERE pc.last_seen>=? ORDER BY pc.last_seen DESC LIMIT 500').bind(Date.now() - 5 * 60e3).all();
    return reply({ ok: true, players: await tagRows(db, results.map(parseRow)) });
  }
  if (b.list) {
    const q = String(b.q || '').trim().toLowerCase().slice(0, 40);
    const hexQ = q.replace(/^pm-?/, '').replace(/-/g, '');
    const { results } = await db.prepare(LIST +
      "WHERE ?1='' OR instr(lower(o.name),?1)>0 OR instr(o.uid,?2)>0 ORDER BY CASE WHEN ?4=1 THEN COALESCE(pc.last_seen,c.updated,0) ELSE o.rowid END DESC LIMIT 51 OFFSET ?3"
    ).bind(q, /^[0-9a-f]+$/.test(hexQ) ? hexQ : '-', Math.max(0, b.from | 0), b.sort === 'active' ? 1 : 0).all();
    return reply({ ok: true, today: dayNo(Date.now()), more: results.length > 50, players: await tagRows(db, results.slice(0, 50).map(parseRow)) });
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
    const days=[30,90,180,365].includes(Number(b.history.days))?Number(b.history.days):365;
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
  if (b.rkey === 'new') {
    const secret=random(24), created=Date.now();
    await db.prepare('INSERT OR REPLACE INTO akeys (uid,k,created) VALUES (?,?,?)').bind(own.uid,secret,created).run();
    await history(db,own.uid,'rkey',{action:'Created by admin',status:'Active',name:own.name,at:created,keyRef:(await sha(secret)).slice(-12).toUpperCase(),keyHint:'RK-••••••-••••••-••••••-••••••',device:String(b.dev || '').slice(0,160),place:String(b.place || '').slice(0,160),country:String(b.cc || '').slice(0,3)});
  }
  if (b.rkey === 'cancel') {
    const previous=await db.prepare('SELECT k,created FROM akeys WHERE uid=?').bind(own.uid).first(), cancelledAt=Date.now();
    await history(db,own.uid,'rkey',{action:'Cancelled by admin',status:'Cancelled',name:own.name,at:cancelledAt,keyCreated:previous && previous.created || 0,keyRef:previous ? (await sha(String(previous.k))).slice(-12).toUpperCase() : 'Not available',device:String(b.dev || '').slice(0,160),place:String(b.place || '').slice(0,160),country:String(b.cc || '').slice(0,3)});
    await db.prepare('DELETE FROM akeys WHERE uid=?').bind(own.uid).run();
  }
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
    fetch(url(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (x) {
      if (x.ok && shownHost && !x.notices.some(function (n) { return n.id === shownId; })) { shownHost.remove(); shownHost = null; open = false; }
    }).catch(function () {});
  }, 120000);
  var F = { newyear: ['#1b2a6b', '#7b2ff7', '🎆'], holi: ['#c2187a', '#f7971e', '🎨'], eidfitr: ['#064e3b', '#0f9b76', '🌙'], eidadha: ['#0b3d2e', '#8a6d1d', '🕌'], rakhi: ['#8e1c4a', '#e0699a', '🎁'], janmashtami: ['#0c2d73', '#0e8fb0', '🦚'], ganesh: ['#8a2b06', '#e8820c', '🌺'], dussehra: ['#6d1111', '#d35400', '🏹'], diwali: ['#3b0d5c', '#b45309', '🪔'], christmas: ['#0f4d2a', '#a31621', '🎄'], republic: ['#b45309', '#166534', '🇮🇳'], independence: ['#c2410c', '#14532d', '🕊️'], sankranti: ['#9a3412', '#0369a1', '🪁'], shivratri: ['#1e1b4b', '#4338ca', '🔱'], ramadan: ['#064e3b', '#1e3a8a', '☪️'], baisakhi: ['#854d0e', '#15803d', '🌾'], navratri: ['#9d174d', '#c2410c', '💃'], onam: ['#166534', '#a16207', '🌼'], gurunanak: ['#1e3a8a', '#b45309', '🙏'], easter: ['#6d28d9', '#be185d', '🐣'] };
  function uid() { try { return JSON.parse(localStorage.getItem('puzzleTrio_v2')).uid || ''; } catch (e) { return ''; } }
  function url(s) { return base + '/notices?t=' + Date.now() + '&u=' + uid() + (s ? '&s=' + s : ''); }
  function seen() { try { return JSON.parse(localStorage.getItem(KEY)) || memory; } catch (e) { return memory; } }
  function mark(id) { var s = seen().concat(id).slice(-200); memory = s; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  function add(tag, cls, text, to) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; to.appendChild(e); return e; }
  var CSS = '.bg{position:fixed;inset:0;z-index:2147483647;background:rgba(2,6,16,.72);display:flex;justify-content:center;align-items:flex-start;padding:calc(env(safe-area-inset-top,0px) + 24px) 16px 16px;overflow:auto;font-family:system-ui,Roboto,sans-serif}' +
    '.box{position:relative;width:100%;max-width:360px;margin:auto;border-radius:24px;padding:24px 20px 18px;text-align:center;color:#fff;background:linear-gradient(160deg,var(--a),var(--b));border:2px solid #f5cf6b;box-shadow:0 24px 60px rgba(0,0,0,.6);animation:in .45s cubic-bezier(.2,.9,.3,1.2)}' +
    '.note{margin-top:0;border-color:#14e0e0;background:linear-gradient(180deg,#13213d,#0a1222)}' +
    '.crown{display:inline-block;font-size:.8rem;font-weight:700;color:#3a2500;background:linear-gradient(90deg,#ffe7a0,#f0b93a);border-radius:20px;padding:4px 14px}' +
    '.ico{font-size:3.4rem;line-height:1.2;margin-top:8px}h2{margin:8px 0;font-size:1.5rem;overflow-wrap:anywhere}p{margin:0 0 16px;line-height:1.5;white-space:pre-line;overflow-wrap:anywhere;color:#eef2ff}' +
    'a,button{display:block;box-sizing:border-box;width:100%;border:0;border-radius:30px;padding:13px;margin-top:8px;font:700 1rem system-ui,sans-serif;text-align:center;text-decoration:none;cursor:pointer}' +
    'a{background:#ffd566;color:#2b1c00}button{background:rgba(255,255,255,.16);color:#fff}' +
    '@keyframes in{from{transform:scale(.85);opacity:0}to{transform:none;opacity:1}}@media(prefers-reduced-motion:reduce){.box{animation:none}}';
  function show(n, done) {
    var host = document.createElement('div'), root = host.attachShadow({ mode: 'open' }), greet = n.kind === 'greet', f = F[n.fest] || ['#13213d', '#0a1222', '🔔'];
    ['click', 'touchstart', 'touchend', 'touchmove', 'pointerdown', 'pointerup', 'mousedown', 'mouseup'].forEach(function (t) { host.addEventListener(t, function (e) { e.stopPropagation(); }); });
    add('style', '', CSS, root);
    var box = add('div', greet ? 'box' : 'box note', '', add('div', 'bg', '', root));
    box.setAttribute('role', 'dialog'); box.style.setProperty('--a', f[0]); box.style.setProperty('--b', f[1]);
    if (greet) add('span', 'crown', '👑 Special Greeting', box);
    add('div', 'ico', f[2], box); add('h2', '', n.title, box); add('p', '', n.msg, box);
    if (n.link && /^https?:\/\//i.test(n.link)) { var a = add('a', '', 'Click here', box); a.href = n.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.addEventListener('click',function(e){e.stopPropagation();}); }
    var b = add('button', '', greet ? 'Thank you' : 'Close', box);
    shownHost = host; shownId = n.id;
    b.onclick = function () { shownHost = null; host.remove(); if (done) done(); };
    document.body.appendChild(host);
  }
  function next() { if (open || !queue.length) return; open = true; var n = queue.shift(); mark(n.id); if (!preview) fetch(url(n.id), { cache: 'no-store' }).catch(function () {}); show(n, function () { open = false; next(); }); }
  function busy() { var g = document.getElementById('game'); return !!document.getElementById('boot') || !!(g && !g.hidden); }
  setInterval(function () { if (!preview && !document.hidden && !open && !busy()) check(); }, 600000);
  var seenAt = Date.now(); document.addEventListener('visibilitychange', function () { if (!preview && !document.hidden && !open && !busy() && Date.now() - seenAt > 60000) { seenAt = Date.now(); check(); } });
  function check() {
    if (!preview && (busy() || open)) return;
    fetch(url(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (x) {
      if (!x.ok) return;
      var s = seen();
      queue = x.notices.filter(function (n) { return !n.seen && s.indexOf(n.id) < 0 && (n.mine || !(n.created < join)); }).slice(0, 1);
      next();
    }).catch(function () {});
  }
  window.PMNotice = { preview: show };
  if (preview) return;
  var first = setInterval(function () { if (!document.hidden && !open && !busy()) { clearInterval(first); check(); } }, 1000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
})();`;

const PAGE = String.raw`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#050b16"><title>Game Admin</title>
<style>
:root{color-scheme:dark;--cy:#14e0e0;--ink:#f4f8ff;--mute:#9aa6c8;--line:rgba(120,150,220,.22);--card:linear-gradient(180deg,#0d1628,#09111f)}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}[hidden]{display:none!important}
button{cursor:pointer;transition:filter .15s,transform .1s}button:active{transform:scale(.97)}@media(hover:hover){button:hover{filter:brightness(1.35)}}button:focus-visible{outline:3px solid #ffd23f;outline-offset:2px}#historyRanges button.on{background:#ffd23f;color:#111;border-color:#ffd23f}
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
.row small.seen{margin-top:6px;padding:5px 9px;border-radius:9px;background:#132a44;color:#8ff0ff;font-weight:700}
#info{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:7px;margin:10px 0 0}#info .tile{grid-column:span 3;padding:8px 10px;border-radius:12px;background:#111f38;border:1px solid #27466f;min-width:0}#info .full{grid-column:1/-1}#info .game{grid-column:span 2;background:#3a2a06;border-color:#ffd23f;text-align:center;padding:8px 4px}
#info dt{margin:0;font-size:.75rem;color:#9fb4d6}#info dd{margin:2px 0 0;text-align:inherit;font-weight:800;color:#fff;font-size:.9rem;overflow-wrap:anywhere}#info .game dt{color:#ffe08a}#info .game dd{color:#ffd23f}
#nm{padding:10px;border-radius:14px;background:#14d8d8;color:#04202a;text-align:center}
.row{display:flex;width:100%;justify-content:space-between;align-items:center;gap:10px;text-align:left;margin-top:8px}.row span{min-width:0}.row b,.row small{display:block;overflow-wrap:anywhere}.row small{color:var(--mute);font-weight:400}.row em{font-style:normal;color:var(--cy);white-space:nowrap}
.two{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}.wide{width:100%;margin-top:10px}
.go{background:linear-gradient(180deg,#19e6e0,#0a9fae);color:#021518;border:0}.red{background:#3d1622;border-color:#c2415c}
dl{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:8px 0 0}dt{color:var(--mute)}dd{margin:0;text-align:right;overflow-wrap:anywhere}
#shade{position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:5}
nav{position:fixed;inset:0 auto 0 0;width:min(78vw,300px);background:#0a1222;border-right:2px solid var(--cy);z-index:6;padding:20px 14px;overflow:auto}
nav button{display:block;width:100%;text-align:left;margin-top:10px}#loginBtn{display:block;margin:28px auto 0;min-width:180px;min-height:50px;border-radius:25px;text-align:center}nav button[data-go=abk]:not(.selected){background:#15803d;color:#fff}nav button[data-go=redeem]:not(.selected){background:#7e22ce;color:#fff}*:has(>#del){display:flex!important;flex-direction:column;gap:12px}*:has(>#del)>button{width:100%!important;min-height:54px;margin:0!important;border-radius:16px;font-weight:800;box-shadow:0 8px 20px #0006}nav button.selected{background:#b51f36!important;border-color:#ff6378!important;color:#fff!important;box-shadow:0 0 18px #ff435b55}
.modalShade{position:fixed;inset:0;z-index:20;background:rgba(0,0,0,.72);display:flex;align-items:flex-start;justify-content:center;padding:calc(env(safe-area-inset-top,0px) + 14px) 12px 18px;overflow:auto}.modal{width:100%;max-width:520px;margin:0;border:1px solid #2b7180;border-radius:22px;background:linear-gradient(160deg,#14243a,#081321);box-shadow:0 22px 70px #000b;padding:16px;animation:pop .25s ease-out}.modal h2{margin:2px 0 8px}.modal p{white-space:pre-line}.modal .acts button{min-width:42%}.historyItem{border:1px solid var(--line);background:#0b1728;border-radius:8px;padding:14px;margin:10px 0}.historyItem b{font-size:1rem}.historyItem div{padding:4px 0;border-bottom:1px solid rgba(120,150,220,.12)}.historyItem div:last-child{border-bottom:0}.historyActions button{border-radius:8px!important;min-height:42px}.historyItem b{display:block}.historyItem small{color:var(--mute)}.acts button.active{border-color:var(--cy);background:#123b49;color:#fff}@keyframes pop{from{transform:translateY(-24px);opacity:0}to{transform:none;opacity:1}}#codes td button{width:100%;margin-top:6px;padding:7px 2px;font-size:.75rem}#printCopy{display:none}#printCopy button{display:none!important}table{width:100%;min-width:0!important;table-layout:fixed}th,td{white-space:normal!important;overflow-wrap:anywhere;padding-left:3px!important;padding-right:3px!important}table{font-size:.8rem}#codes th:first-child{width:46%}#codes th:last-child{width:24%}@media print{html,body{background:#fff!important;color:#111!important;height:auto!important}body>*:not(#printCopy){display:none!important}#printCopy{display:block!important;padding:12px}#printCopy *{color:#111!important;background:#fff!important;overflow-wrap:anywhere}#printCopy .historyItem{border:1px solid #bbb;break-inside:avoid}}
#msg{position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 10px);bottom:auto;margin:auto;max-width:480px;background:#10304a;border:1px solid var(--cy);border-radius:12px;padding:12px;text-align:center;z-index:30;box-shadow:0 12px 32px #0009;animation:pop .22s ease-out}
#term{position:fixed;inset:0;background:#020806;z-index:7;display:flex;flex-direction:column;padding:12px;font:13px/1.5 ui-monospace,Menlo,monospace}
#out{flex:1;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;color:#7dffb0;margin:10px 0}
#cmd{display:flex;gap:8px}#cmd input{font-family:inherit}
textarea{width:100%;font:inherit;color:var(--ink);border:1.5px solid var(--line);border-radius:14px;background:#0b1424;padding:12px;min-height:96px;resize:vertical;margin-top:4px}
.acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.acts button,.acts select{width:auto;flex:1;padding:9px 8px;font-size:.85rem;border-radius:30px}
.lbacts{min-width:0;flex-wrap:wrap}.lbBlockedInfo{margin-top:12px;padding:10px;border:1px solid var(--line);border-radius:12px;background:#091426}.lbBlockedInfo>div{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid #ffffff12}.lbBlockedInfo span{color:var(--mute);flex:1}.lbBlockedInfo b{max-width:58%;text-align:right;overflow-wrap:anywhere;word-break:break-word}.lb1{border-color:#f5cf6b;box-shadow:0 0 18px -6px #f5cf6b}
.check{display:flex;align-items:center;gap:10px;margin-top:14px;color:var(--ink)}.check input{width:22px;height:22px;margin:0}
.tag{display:inline-block;background:#2fe38f;color:#04140d;border-radius:20px;font-size:.7rem;padding:1px 8px;margin-left:6px}.activeTag{background:#123f34;color:#69f0ae;border:1px solid #24b879}
footer{text-align:center;color:var(--mute);letter-spacing:3px;margin-top:22px;border-top:2px solid var(--cy);padding-top:14px}
@media(max-width:370px){.stats{grid-template-columns:1fr 1fr}header b{font-size:1.15rem}}
body.loginMode{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center}body.loginMode main{width:100%;max-width:400px;padding:16px}body.loginMode #login{margin:0;text-align:center}body.loginMode #loginBtn{display:block;margin:14px auto 0;min-width:70%}#loginBtn.loading{background:#ffd566;color:#2b1c00;opacity:1}.loginPop{align-items:center}.loginPop .modal{max-width:340px;text-align:center}
body button[data-st]{position:relative;overflow:visible;color:#fff!important}body button[data-st][data-st][data-st=on],body button[data-st][data-st][data-st=open]{background:#16a34a!important}body button[data-st][data-st][data-st=off],body button[data-st][data-st][data-st=blocked]{background:#dc2626!important}
button[data-st]::after{position:absolute;top:-9px;right:-4px;padding:1px 9px;border:2px solid #fff;border-radius:99px;font-size:.7rem;font-weight:800;background:inherit;content:'ON'}button[data-st=off]::after{content:'OFF'}button[data-st=blocked]::after{content:'BLOCKED'}button[data-st=open]::after{content:'OPEN'}
.stag{display:inline-block;margin-left:8px;padding:1px 9px;border-radius:99px;font-size:.7rem;color:#fff}.stag.red{background:#dc2626}
body button[data-lk][data-lk]{background:#3b4560!important;color:#fff!important}body button[data-lk=lock].tagon{background:#dc2626!important}body button[data-lk=unlock].tagon{background:#16a34a!important}
button{border-radius:10px!important;transition:background .15s,box-shadow .15s}
button:hover,button:focus-visible,button:active{background:#d92f45!important;color:#fff!important;border-color:#ff7182!important;box-shadow:0 0 16px #ff435b88}
.modalShade{padding-top:calc(env(safe-area-inset-top,0px) + 10px)}.modal{max-width:600px;padding:26px 20px;border-radius:18px;animation:drop .25s ease-out}.modal h2{font-size:1.45rem}.modal p{font-size:1.05rem;line-height:1.55}.modal .acts button{min-height:50px}
@keyframes drop{from{transform:translateY(-60px);opacity:0}to{transform:none;opacity:1}}
.modalShade.mid{align-items:center}
.lbsw{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0}.lbsw button{display:flex;align-items:center;justify-content:center;gap:10px;min-height:56px;font-weight:700}
.lbsw i{width:16px;height:16px;border-radius:50%;background:#44546a}#lbOn.live{background:#9b1c31}#lbOff.live{background:#12733b}
#lbOn.live i{background:#39ff7a;box-shadow:0 0 14px 4px #39ff7a}#lbOff.live i{background:#ff3b4f;box-shadow:0 0 14px 4px #ff3b4f}.lbsw .staged{outline:3px dashed #ffd566}
.lbacts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}.lbacts select{grid-column:1/-1}.lbacts button{min-height:40px;padding:6px;font-size:.85rem;min-width:0}
/* ===== v2 design ===== */
html,body{overflow-x:hidden}main{overflow-x:hidden}.card{min-width:0;overflow:hidden}
.legend,.card .legend,.card p{white-space:normal;overflow-wrap:anywhere;word-break:break-word}
.linkbox{display:block;margin-top:8px;padding:8px 10px;border-radius:10px;background:#0b1728;border:1px dashed #27466f;color:#8ff0ff;font-size:.82rem;overflow-wrap:anywhere;word-break:break-all}
.modalShade{align-items:flex-start}.modal{margin:auto!important;animation:pop2 .22s ease-out!important}@keyframes pop2{from{transform:scale(.92);opacity:0}to{transform:none;opacity:1}}
.prow:hover,.prow:active,.prow:focus-visible{background:#12315a!important;border-color:#14e0e0!important;box-shadow:0 0 14px #14e0e044!important;color:#fff!important}
.prow{display:flex;align-items:center;gap:10px;width:100%;margin-top:8px;padding:10px 12px;text-align:left;border-radius:16px!important;background:linear-gradient(180deg,#0f1b33,#0a1324);border:1px solid #27466f}
.pav{flex:none;width:42px;height:42px;border-radius:50%;display:grid;place-items:center;font-weight:800;background:linear-gradient(135deg,#14e0e0,#6d8bff);color:#04202a;position:relative}
.pav.on::after{content:"";position:absolute;right:-1px;bottom:-1px;width:12px;height:12px;border-radius:50%;background:#22d36b;border:2px solid #0a1324;box-shadow:0 0 8px #22d36b}
.pmain{flex:1;min-width:0}.pmain b{display:flex;align-items:center;flex-wrap:wrap;gap:4px;overflow-wrap:anywhere}.pmain small{display:block;color:var(--mute);overflow-wrap:anywhere}
.seenchip{display:inline-block;margin-top:4px;padding:3px 9px;border-radius:9px;background:#132a44;color:#8ff0ff;font-size:.74rem;font-weight:700}.seenchip.live{background:#0d4a2c;color:#5dffa6}
.plv{flex:none;text-align:center;padding:6px 10px;border-radius:12px;background:#0d2c33;color:var(--cy);font-weight:800;line-height:1.1}.plv small{display:block;font-size:.62rem;color:var(--mute);font-weight:600}
.activeBar{display:flex;align-items:center;gap:8px;margin:10px 0 0;padding:10px 12px;border-radius:14px;background:#0d2a22;border:1px solid #24b879;color:#69f0ae;font-weight:700}
.activeBar::before{content:"";width:10px;height:10px;border-radius:50%;background:#22d36b;box-shadow:0 0 10px #22d36b;animation:blink 1.4s infinite}@keyframes blink{50%{opacity:.35}}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.chip{display:inline-flex;align-items:center;gap:6px;padding:4px 11px;border-radius:99px;font-size:.78rem;font-weight:800;color:#06101c;background:var(--c,#14e0e0)}
.chip.dim{background:#1b2742;color:#9aa6c8}
#info{grid-template-columns:repeat(6,minmax(0,1fr))}#info .tile{grid-column:span 3}#info dd{font-size:.82rem;font-variant-numeric:tabular-nums}
#info .tile.full{grid-column:1/-1}#info .tile.game{grid-column:span 2;text-align:center;padding:8px 4px;background:color-mix(in srgb,var(--c) 14%,#0b1424);border-color:var(--c)}#info .game dt{color:var(--c);font-weight:800;font-size:.7rem;white-space:nowrap}#info .game dd{color:#fff;font-size:1.15rem}#info .game .gs{display:block;font-size:.7rem;color:#cfd8f5;margin-top:2px}
.eg{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.8fr) minmax(0,1.05fr);gap:7px 8px;align-items:center;margin-top:8px}
.eg .eh{font-size:.68rem;letter-spacing:.08em;text-transform:uppercase;color:var(--mute);padding:0 4px}
.eg .el{display:block;padding:8px 10px;border-radius:10px;font-weight:800;font-size:.8rem;color:var(--c,#8ff0ff);background:color-mix(in srgb,var(--c,#8ff0ff) 13%,#0b1424);border:1px solid color-mix(in srgb,var(--c,#8ff0ff) 45%,transparent);overflow-wrap:anywhere;line-height:1.15}
.eg input,.eg select{width:100%;min-width:0;height:36px;padding:0 9px;border-radius:10px;font-size:.85rem;font-weight:700;background:#0f1c33;color:#e9f4ff;border:1px solid #2b4a78}
.eg .span2{grid-column:span 2}.row2{display:contents}
/* player page: compact + tap-to-open cards */
#v-one .card{padding:10px 12px;margin-top:8px;border-radius:14px}
#v-one button{min-height:0;padding:8px 10px;margin:0;font-size:.85rem;border-radius:10px}
#v-one button.wide{margin-top:6px}
#v-one #back{margin:0}
#v-one input,#v-one select{padding:7px 8px;min-height:0;font-size:.85rem}
#v-one h2,#v-one .card>b{font-size:1rem;margin:0}
#v-one dl{gap:5px;margin:6px 0 0}
#v-one p{margin:4px 0}
#v-one .two{gap:6px;margin-top:6px}
#v-one .fold>:first-child{display:flex;justify-content:space-between;align-items:center;cursor:pointer;min-height:30px}
#v-one .fold>:first-child::after{content:"▲";font-size:.7rem;opacity:.7;margin-left:auto;padding-left:8px}
#v-one .fold.closed>:first-child::after{content:"▼"}
#v-one .fold.closed>:not(:first-child){display:none!important}
#v-one .rk{display:grid;grid-template-columns:1fr 1fr;column-gap:6px}
#v-one .rk>:not(button){grid-column:1/-1}
#v-one .rk.closed{display:block}
#v-one .historyActions{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:4px 0}
#v-one .historyActions h2{font-size:.95rem}
#v-one .acts2{display:grid;grid-template-columns:1fr 1fr;gap:6px}
#v-one .acts2 button{margin:0}
#menu{overflow-y:auto}
#menu button,.card button,button.wide,.two button,.acts button{padding:9px 12px!important;font-size:.88rem!important;min-height:0!important;border-radius:12px!important}
.card,.card div,.card b,button,p,h2{overflow-wrap:anywhere}input,select,textarea{max-width:100%;box-sizing:border-box}[id^="v-"] select,[id^="v-"] input[type=search]{width:100%}
button.wide{min-height:40px!important;padding:8px 10px!important;font-size:.85rem!important}@media screen{body{font-size:14px}h2{font-size:1.1rem}h3{font-size:.98rem;margin:8px 0}.card{padding:10px!important;margin-top:8px!important;border-radius:12px!important;box-shadow:none}button{min-height:36px!important;padding:6px 10px!important;font-size:.82rem!important;margin-top:6px;border-radius:10px!important;box-shadow:none!important}input,select,textarea{min-height:38px!important;padding:7px 10px!important;font-size:.9rem!important;border-radius:10px!important;margin-top:6px}.legend{font-size:.8rem;margin:2px 0}.row{padding:8px 10px!important;margin-top:6px!important;border-radius:12px!important;font-size:.82rem}.row small.seen{padding:2px 6px;margin-top:3px}#menu:not([hidden]){display:grid;grid-template-columns:1fr 1fr;gap:6px;align-content:start}#menu>b,#menu>input,#menu>div{grid-column:1/-1;margin:4px 0 0!important}#menu button{margin:0!important;text-align:left;font-size:.76rem!important;line-height:1.2}}@media screen{#menu:not([hidden]){grid-auto-rows:max-content}#menu button{height:auto!important;min-height:46px!important;display:flex;align-items:center;gap:5px;white-space:normal;overflow-wrap:anywhere}.card>button.wide,.card>details>button.wide{display:inline-flex!important;justify-content:center;align-items:center;width:calc(50% - 4px)!important;margin:6px 4px 0 0!important;vertical-align:top;border-radius:10px!important}#historyRanges{display:grid!important;grid-template-columns:repeat(4,1fr);gap:6px}#historyRanges button{margin:0;padding:6px 2px!important;font-size:.75rem!important;white-space:nowrap}}#report{display:none}#report table{width:100%;border-collapse:collapse;margin:6px 0}#report td,#report th{border:1px solid #888;padding:3px 5px;text-align:left;overflow-wrap:anywhere}@media print{html,body{height:auto!important;min-height:0!important;margin:0!important;padding:0!important}body::before,body::after{display:none!important}body>*:not(#report):not(#prArea):not(#printCopy){display:none!important}body{background:#fff!important;color:#000!important}#report{display:block;font:12px sans-serif;color:#000}#report section{border-top:1px solid #999;padding:6px 0}#report tr{break-inside:avoid}#report h3{break-after:avoid}#report h2,#report h3{color:#000}html,body{height:auto!important;min-height:0!important;overflow:visible!important}#report,#report *{color:#000!important;visibility:visible!important;opacity:1!important;animation:none!important}}
html body #rkeyId,html body #rkeyCopy,html body #rkeyHistory,html body #rkeyNew,html body #rkeyCancel{width:100%!important;min-height:54px!important;margin:8px 0 0!important;font-size:1rem!important;white-space:nowrap}
html body #rkeyCancel{grid-column:1/-1}
html body #rkeyCopy[hidden],html body #rkeyCancel[hidden]{display:none!important}
.tiles,.lbacts{grid-template-columns:1fr 1fr!important;gap:8px!important}.tiles button{padding:9px 6px!important;font-size:.85rem!important;border-radius:12px!important}.tiles i{font-size:1.3rem!important}
#msg{position:fixed!important;top:calc(env(safe-area-inset-top,0px) + 10px)!important;bottom:auto!important;left:12px;right:12px;z-index:99;margin:0!important}
button.selected:nth-of-type(6n+1){background:#2563eb!important;border-color:#fff8!important;box-shadow:0 0 12px #2563eb!important}
button.selected:nth-of-type(6n+2){background:#16a34a!important;border-color:#fff8!important;box-shadow:0 0 12px #16a34a!important}
button.selected:nth-of-type(6n+3){background:#d97706!important;border-color:#fff8!important;box-shadow:0 0 12px #d97706!important}
button.selected:nth-of-type(6n+4){background:#9333ea!important;border-color:#fff8!important;box-shadow:0 0 12px #9333ea!important}
button.selected:nth-of-type(6n+5){background:#db2777!important;border-color:#fff8!important;box-shadow:0 0 12px #db2777!important}
button.selected:nth-of-type(6n+0){background:#0891b2!important;border-color:#fff8!important;box-shadow:0 0 12px #0891b2!important}
/* Slate Medium */
html:root{--ink:#f1f4fa;--mute:#c3cbdc;--line:#8591ae;--card:#667290;--cy:#8db0ff}
html body,html #term{background:#56617c!important;color:#f1f4fa!important}
html body header,html body #menu{background:#4b5670!important;box-shadow:none!important}
html body .card{background:#667290!important;border:1px solid #8591ae!important;border-radius:10px!important;box-shadow:none!important}
html body input,html body select,html body textarea,html body #out{background:#47516a!important;color:#f1f4fa!important;border:1px solid #8591ae!important;border-radius:10px!important}
html body button{background:#4f7df3!important;color:#fff!important;border:1px solid transparent!important;border-radius:10px!important;box-shadow:none!important;font-size:13px!important;min-height:34px!important;padding:6px 12px!important}
html body button.red{background:transparent!important;border-color:#ff8a8e!important;color:#ffb3b5!important}
html body button:hover,html body button:active{background:#e5484d!important;color:#fff!important}
html body button:disabled{opacity:.45}
html body .tiles button{min-height:44px!important;height:auto!important;display:flex;flex-direction:row;gap:6px;align-items:center;justify-content:center}
html body button.selected,html body button.selected:nth-of-type(n),html body button.selected:hover,html body button.live,html body button.live:nth-of-type(n),html body button.live:hover,html body button.active,html body button.active:nth-of-type(n),html body button.active:hover,html body button.on,html body button.on:nth-of-type(n),html body button.on:hover,html body button.sel,html body button.sel:nth-of-type(n),html body button.sel:hover{background:#f5b942!important;border-color:#ffe2a3!important;color:#222838!important;font-weight:700!important;box-shadow:0 0 0 2px #f5b94255!important}
html body #menu .mh{margin:14px 2px 6px;color:#ffd47a;font-size:12px;letter-spacing:.08em;text-transform:uppercase;border-bottom:1px solid #8591ae;padding-bottom:4px}
html body #menu [data-go]{display:block;width:100%;text-align:left;background:#667290!important;margin:4px 0!important}
html body #menu [data-go]:hover{background:#e5484d!important}
html body #pdfOne,html body #back{display:block;width:100%!important;min-height:40px!important;margin:0 0 10px!important}
html body #pdfOne{background:#2f9e78!important}
html body #back{background:transparent!important;border-color:#c6d0ea!important}
html body #pdfOne:hover,html body #back:hover{background:#e5484d!important}
html body #v-one .tile{background:#56617c!important;border-color:#8591ae!important}
html body #v-one .tile *{color:#f6f8fd}
html body #menu .mh{grid-column:1/-1;width:100%}
html body #menu>*{order:0!important}
.pgg{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:10px 0}html body .pgt{display:flex;align-items:center;justify-content:center;margin:0;min-height:42px;padding:4px;border-radius:12px;border:1px solid #7c6cf0;background:#1b1868;color:#fff;font-size:.82rem;cursor:pointer}html body .pgt input{position:absolute;opacity:0;width:1px;height:1px}html body .pgt:has(input:checked){background:linear-gradient(90deg,#f000b8,#ff5d8f);border-color:#fff;font-weight:800}.pga{display:grid;grid-template-columns:1fr 1fr;gap:8px}html body .pga button{margin:0;width:100%;padding:10px 4px;font-size:.85rem}
html body .modal p{white-space:pre-line;text-align:left;max-height:45vh;overflow:auto}
html body .modalShade{z-index:99999!important}
html body .modal{background:#4d5875!important;color:#fff!important;border:1px solid #9aa6c4;border-radius:14px}
html body .modalShade{background:rgba(40,52,96,.38)!important;backdrop-filter:blur(3px)}
html body .modal{background:linear-gradient(160deg,#35447a,#2a3158)!important;border:1px solid #9fb0ff;box-shadow:0 18px 50px #0006}
html body .modal .acts button:first-child{background:transparent;border:2px solid #ffb4b4;color:#ffd0d0}
html body header{border-radius:14px;background:linear-gradient(135deg,#3b4cb8,#6d3fc4)}
html body .dbar{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}html body .dbar input{flex:1;min-width:130px}
/* polish */
html body{background:linear-gradient(180deg,#4d5874,#5b6682) fixed!important}
html body header{background:linear-gradient(135deg,#4a5578,#5563a0)!important;border:0!important;border-radius:14px!important;padding:10px!important;gap:8px;box-shadow:0 6px 18px #0003!important}
html body header h1,html body header h2,html body header b{font-size:18px!important;white-space:nowrap}
html body header button{min-width:38px!important;width:auto!important}
html body .card{border-radius:14px!important;box-shadow:0 4px 14px #0002!important;border-color:#8591ae66!important}
html body .tiles button{background:linear-gradient(160deg,#6c779a,#5f6a8c)!important;border:1px solid #ffffff22!important;border-left:4px solid #8db0ff!important;justify-content:flex-start!important;font-weight:700}
html body .tiles button:nth-child(3n+2){border-left-color:#5ee0b5!important}html body .tiles button:nth-child(3n){border-left-color:#f5b942!important}
html body .tiles button:hover,html body .tiles button:active{background:#e5484d!important}
html body .dbar button{border-radius:10px!important;flex:1}
html body #menu [data-go]{border-left:3px solid #8db0ff!important}
html body #menu [data-go].selected{border-left-color:#222838!important}
/* neon theme */
html body{background:radial-gradient(120% 60% at 0 0,#4c1d95 0,transparent 60%),radial-gradient(100% 50% at 100% 30%,#1e3a8a 0,transparent 60%),#07063a!important;background-attachment:fixed!important;color:#fff!important}
html body header{background:linear-gradient(#17136b,#110e55) padding-box,linear-gradient(135deg,#22d3ee,#a855f7,#ec4899) border-box!important;border:2px solid transparent!important;border-radius:16px!important;box-shadow:0 0 18px #7c3aed66}
html body .card,html body #info{background:linear-gradient(#14115e,#0e0c48) padding-box,linear-gradient(135deg,#a855f7,#3b82f6,#22d3ee) border-box!important;border:2px solid transparent!important;border-radius:16px!important;box-shadow:0 0 16px #6d28d955;color:#fff!important;padding:14px!important}
html body .card>h2,html body .card>h3{display:inline-block;margin:0 0 10px;padding:8px 18px 8px 12px;border-radius:0 99px 99px 0;background:linear-gradient(90deg,#4c1d95,#7c3aed);font-size:1.05rem}
html body .row,html body #info .tile,html body #info .game,html body .historyItem{background:#1b1868!important;border:1px solid #6d5ce7!important;border-radius:12px!important;color:#fff!important}
html body input:not([type=checkbox]):not([type=radio]),html body select,html body textarea{background:#12105a!important;border:1px solid #7c6cf0!important;border-radius:12px!important;color:#fff!important}
html body input::placeholder,html body textarea::placeholder{color:#b9b4ee}
html body button{background:linear-gradient(90deg,#2563ff,#4f2df5);border:1px solid #7dd3fc99;border-radius:12px;color:#fff;font-weight:700}
html body button.red,html body .pga button.red{background:linear-gradient(90deg,#a3149f,#e11d74)!important;border:1px solid #f9a8d4!important;color:#fff!important}
html body button.go{background:linear-gradient(90deg,#2563ff,#06a3e0)!important;color:#fff!important}
html body .modal .acts button:first-child{background:transparent!important;border:2px solid #f9a8d4!important}
html body button:focus-visible,html body input:focus-visible{outline:2px solid #22d3ee;outline-offset:2px}
html body #menu{background:#0d0b45!important}
html body #menu [data-go],html body .tiles button{background:linear-gradient(135deg,#1e1a78,#2b1a86)!important;border:1px solid #8b7cf6!important}
html body #menu [data-go].selected{background:linear-gradient(90deg,#f000b8,#7c3aed)!important}
/* calm modern */
html body header,html body .card,html body #info{background:#15134f!important;border:1px solid #34317f!important;box-shadow:0 4px 14px #0004!important}
html body .card>h2,html body .card>h3{background:none;padding:0;border-radius:0}
html body header button:first-of-type{font-size:2rem!important;min-width:56px!important;min-height:56px}
html body button.rec{background:#15803d!important;border:1px solid #4ade80!important;color:#fff!important}
html body button.on{background:#facc15!important;border:2px solid #fff!important;color:#1f1300!important}
html body button.on::after{content:' · Active'}
html body button.tagon{position:relative;overflow:visible!important;box-shadow:0 0 0 3px #4ade80!important}
html body button.tagon::after{content:'ON';position:absolute;top:-9px;right:-4px;background:#22c55e;color:#04240f;border:2px solid #fff;border-radius:999px;padding:1px 8px;font-size:.68rem;font-weight:900;line-height:1.3;letter-spacing:.04em}
html body #info .tile,html body #info .game{min-width:0;padding:8px 4px!important}
html body #info .game dt{font-size:.78rem!important;white-space:normal!important;overflow-wrap:anywhere;line-height:1.2}
html body header>div{flex:1;min-width:0}
html body header>div b{overflow:hidden;text-overflow:ellipsis;font-size:16px!important}
html body header #termBtn{position:static!important;flex:none;margin:0 0 0 auto;min-width:0!important;min-height:32px;padding:6px 9px!important;font-size:12px!important;line-height:1.2;border-radius:10px!important}
html body button.sel{background:linear-gradient(135deg,#f59e0b,#ea580c)!important;border:2px solid #fff!important;color:#fff!important}
.pg{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center;text-align:center;margin:8px 0}.pg input{grid-column:1/-1;width:100%;box-sizing:border-box;padding:11px}.pg button{width:100%;margin:0;padding:10px}
</style>
<main>
<form id="login" class="card"><h2>Game Admin</h2><label>Admin key<input id="key" type="password" required autocomplete="current-password"></label><p style="margin:14px 0 0;padding:10px;border:1px solid #e11d48;border-radius:10px;color:#ff8095;text-align:center">⚠️ Private area. Do not use it if you are not the admin.</p><button id="loginBtn" class="go wide" type="submit">Sign in</button></form>
<div id="app" hidden>
<header><button class="icon" id="menuBtn" aria-label="Menu">☰</button><div><b>🎮 Game Admin</b><small id="title">Live Dashboard</small></div><button id="termBtn">&gt;_ Terminal</button></header>

<section id="v-home">
<div class="card" id="global"><div><b>Global Game Control</b><small id="mtText"></small></div><button id="mtBtn">…</button></div>
<div class="tiles" style="margin-top:12px"><button data-go="lock"><i>🔒</i>Lock Center</button><button data-go="players"><i>👥</i>Players</button><button data-go="blocked"><i>🛡️</i>Blocked Users</button><button data-go="activity"><i>📊</i>Activity</button><button data-go="board"><i>🏆</i>Leaderboard</button><button data-go="notes"><i>🔔</i>Notifications</button><button data-go="greet"><i>🎉</i>Greetings</button></div>
<div class="stats"><div style="--c:#2b8cff"><i>👥</i><b id="s1">–</b>Total Players</div><div style="--c:#1fe08a"><i>📡</i><b id="s2">–</b>Live Active</div><div style="--c:#ff9416"><i>🕒</i><b id="s3">–</b>Active 24h</div><div style="--c:#b449f5"><i>🚫</i><b id="s4">–</b>Blocked</div></div>
<div class="card"><div class="head"><h2>Player Activity</h2><select id="range1" aria-label="Range"><option value="7">Last 7 Days</option><option value="14">Last 14 Days</option><option value="30">Last 30 Days</option></select></div><div id="c1"></div></div>
<div class="card"><div class="head"><h2>Comparison</h2><span class="legend"><i style="background:#14e0e0"></i>This Week<i style="background:#9d6bff"></i>Last Week</span></div><div id="c2"></div></div>
<div class="card"><div class="head"><h2>Detailed Activity</h2><select id="range3" aria-label="Range"><option value="7">7 Days</option><option value="30">30 Days</option></select></div><div class="wrap" id="t1"></div></div>
</section>

<section id="v-players" hidden><input id="q" type="search" placeholder="Search name or Game ID" aria-label="Search players"><select id="sort" aria-label="Sort players" style="margin-top:8px"><option value="new">Newest players first</option><option value="active">Recently active first</option></select><div id="list"></div><button id="more" class="go wide" hidden>Load more</button></section>
<section id="v-active" hidden><button type="button" class="wide" id="activeRefresh">Refresh list</button><p id="activeCount" class="activeBar"></p><div id="alist"></div></section>
<section id="v-blocked" hidden><input id="bq" type="search" placeholder="Search blocked users" aria-label="Search blocked users"><div id="blist"></div></section>

<section id="v-activity" hidden>
<div class="card"><div class="head"><h2>Daily Unique Users</h2><select id="range2" aria-label="Range"><option value="7">7 Days</option><option value="14">14 Days</option><option value="30" selected>30 Days</option><option value="60">60 Days</option></select></div><div id="c3"></div></div>
<div class="card"><div class="head"><h2>Weekly Activity</h2><span class="legend">Unique users, 8 weeks</span></div><div id="c4"></div></div>
<div class="card"><div class="head"><h2>This Week vs Last</h2><span class="legend"><i style="background:#14e0e0"></i>This<i style="background:#9d6bff"></i>Last</span></div><div id="c5"></div><div id="sum"></div></div>
<div class="card"><div class="head"><h2>Daily Statistics</h2><select id="range4" aria-label="Range"><option value="7">7 Days</option><option value="30">30 Days</option><option value="60">60 Days</option></select></div><div class="wrap" id="t2"></div></div>
</section>

<section id="v-board" hidden>
<div class="card"><div class="head"><h2>All-time Leaderboard</h2></div><div class="lbsw"><button type="button" id="lbOn"><i></i>ON</button><button type="button" id="lbOff"><i></i>OFF</button></div><small id="lbInfo">Top 20 · All-time · Open leaderboard checks every 6 hours.</small><input id="lbSearch" type="search" placeholder="Search leaderboard users" aria-label="Search leaderboard users"><div class="acts"><button type="button" id="lbHidBtn" class="go">Hidden for 24 hours</button><button type="button" id="lbShowHidden" class="go">Blocked users</button></div><p class="legend">Every action here asks for confirmation and saves immediately.</p></div>
<div id="lbList"></div></section>
<section id="v-lbblock" hidden><div class="card"><h2>Blocked leaderboard users</h2><input id="lbBSearch" type="search" placeholder="Search by name or ID" aria-label="Search blocked users by name or ID"><div class="acts"><button type="button" id="lbBack">Back</button></div><p class="legend">Unblock a player with Confirm. The change is saved immediately.</p></div><div id="lbBList"></div></section>

<section id="v-lbhidden" hidden><div class="card"><h2>Hidden for 24 hours</h2><input id="lbHSearch" type="search" placeholder="Search by name or Game ID" aria-label="Search hidden players by name or ID"><div class="acts"><button type="button" id="lbHBack">Back</button></div><p class="legend">These players return to the leaderboard automatically after 24 hours. Unhide brings one back now.</p></div><div id="lbHList"></div></section>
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

<section id="v-one" hidden><button type="button" class="wide go" id="pdfOne">📄 Player PDF (all details)</button>
<button id="back" class="wide">← Back</button>
<div class="card"><h2 id="nm" style="margin:0;overflow-wrap:anywhere"></h2><div class="chips" id="chips"></div><dl id="info"></dl></div>
<form id="edit" class="card">
<div class="head"><h2>Edit player</h2></div>
<div class="eg"><span class="el" style="--c:#8ff0ff">Player name</span><input id="e-name" class="span2" maxlength="20" required></div>
<div id="gameFields">
<div class="eg" id="levels"><span class="eh">Game</span><span class="eh">Level</span><span class="eh">Stars</span></div>
<div class="eg">
<div class="row2" id="hintBox"><span class="el" style="--c:#ffb454">Hints left</span><input id="e-hints" class="span2" type="number" min="0" max="9999"></div>
<div class="row2"><span class="el" style="--c:#b48cff">Rank</span><select id="r" class="span2"></select></div>
<div class="row2"><span class="el" style="--c:#ff7ac6">Global rank</span><select id="p" class="span2"></select></div>
</div></div>
<button class="go wide" style="margin-top:12px">Save changes</button></form>
<div class="card"><b>Backup & Restore Control</b><p class="legend">Allow actions immediately or block them for 60 days.</p><button type="button" class="go wide" id="freeName">Allow name change now</button><div class="two"><button type="button" class="go" id="allowBackup">Allow backup now</button><button type="button" class="red" id="blockBackup">Block backup · 60 days</button></div><div class="two"><button type="button" class="go" id="allowRestore">Allow restore now</button><button type="button" class="red" id="blockRestore">Block restore · 60 days</button></div><dl id="permInfo"></dl></div>
<div class="card"><b>Recovery key</b><p class="pid" id="rkeyText"></p><button type="button" class="go wide" id="rkeyId">Copy ID</button><button type="button" class="go wide" id="rkeyCopy">Copy R key</button><button type="button" class="wide" id="rkeyHistory">Key records</button><button type="button" class="wide" id="rkeyNew">Create R key</button><button type="button" class="red wide" id="rkeyCancel">Cancel R key</button></div><div class="card"><b>Backup codes</b><div class="wrap" id="codes"></div><button class="wide" id="cancelCodes">Cancel all open codes</button><button type="button" class="wide" id="codesHistoryBtn">View details</button></div>
<div class="card"><div class="head historyActions"><h2>Name change history</h2><button type="button" id="nameHistoryBtn">View details</button></div><div class="head historyActions"><h2>Restore history</h2><button type="button" id="restoreHistoryBtn">View details</button></div><div id="historyPreview"></div></div>
<div class="card acts2"><button id="block" class="go wide">Block player</button><button id="del" class="red wide">Delete player permanently</button></div>
</section>
<section id="v-history" hidden><button id="historyBack" class="wide">← Back to player</button><div class="card"><div class="head"><h2 id="historyTitle">Player history</h2><button id="printHistory" class="go">Print / PDF</button></div><div class="acts" id="historyRanges"><button data-days="30">30 days</button><button data-days="90">90 days</button><button data-days="180">6 months</button><button data-days="365">1 year</button></div><div id="printArea"><h2 id="printTitle">Player history</h2><div id="historyMeta"></div><div id="historyRows"></div></div></div></section>
 <section id="v-graphs" hidden><button type="button" id="gRefresh" class="go wide">🔄 Refresh graphs</button><div id="gBox"></div></section>
<section id="v-bin" hidden><input id="binq" type="search" placeholder="Search deleted name or Game ID" aria-label="Search deleted players"><p id="binCount" class="legend"></p><div id="binList"></div></section>
<section id="v-binone" hidden></section>
<section id="v-adv" hidden></section>
<section id="v-fake" hidden></section>
<section id="v-ipx" hidden></section>
<section id="v-cheat" hidden></section>
<section id="v-shield" hidden></section>
<section id="v-bulk" hidden></section>
<section id="v-geo" hidden></section>
<section id="v-health" hidden></section>
<section id="v-ccb" hidden></section>
<section id="v-multi" hidden></section>
<section id="v-audit" hidden></section>
<section id="v-top" hidden></section>
<section id="v-idle" hidden></section>
<section id="v-fresh" hidden></section>
<section id="v-stats" hidden></section>
<section id="v-maint" hidden></section>
<section id="v-welcome" hidden></section>
<section id="v-temp" hidden></section>
<section id="v-later" hidden></section>
<section id="v-pnote" hidden></section>
<section id="v-export" hidden></section>
<section id="v-glock" hidden></section>
<section id="v-banner" hidden></section>
<section id="v-names" hidden></section>
<section id="v-warn" hidden></section>
<section id="v-unblock" hidden></section>
<section id="v-today" hidden></section>
<section id="v-alerts" hidden></section>
<section id="v-db" hidden></section>
<section id="v-lock" hidden></section>
<section id="v-moves" hidden></section>
<section id="v-watch" hidden></section>
<section id="v-levels" hidden></section>
<section id="v-starm" hidden></section>
<section id="v-towns" hidden></section>
<section id="v-keep" hidden></section>
<section id="v-zero" hidden></section>
<section id="v-bkrep" hidden></section>
<section id="v-locked" hidden></section>
<section id="v-sess" hidden></section>
<section id="v-reads" hidden></section>
<section id="v-feed" hidden></section>
<section id="v-limit" hidden></section>
<section id="v-night" hidden></section>
<section id="v-theme" hidden></section>
<section id="v-party" hidden></section>
<section id="v-update" hidden></section>
<section id="v-rules" hidden></section>
<section id="v-count" hidden></section>
<section id="v-hide" hidden></section>
<section id="v-poll" hidden></section>
<section id="v-feedback" hidden></section>
<section id="v-challenge" hidden></section>
<section id="v-streak" hidden></section>
<section id="v-mlock" hidden></section>
<section id="v-control" hidden></section>
<section id="v-test" hidden></section>
<section id="v-gift" hidden></section>
<section id="v-streakctl" hidden></section>
<section id="v-coins" hidden></section>
<section id="v-redeem" hidden></section><section id="v-abk" hidden></section><section id="v-ark" hidden></section>
<section id="v-store" hidden></section>
<section id="v-streakrank" hidden></section><section id="v-r7" hidden></section>
<section id="v-remind" hidden></section>
<section id="v-filter" hidden></section>
<section id="v-funnel" hidden></section>
<section id="v-nobackup" hidden></section>
<section id="v-summary" hidden></section>
<footer>Game Admin Panel</footer>
</div>
</main>
<div id="shade" hidden></div>
<nav id="menu" hidden><b>🎮 Game Admin</b><input id="menuQ" type="search" placeholder="Search menu" aria-label="Search menu" style="margin-top:10px"><button data-go="home">🏠 Dashboard</button><button data-go="lock">🔒 Lock Center</button><button data-go="moves">🔁 Backup / Restore History</button><button data-go="players">👥 Players</button><button data-go="active">🟢 Active Players</button><button data-go="blocked">🛡️ Blocked Users</button><button data-go="activity">📊 Activity</button><button data-go="board">🏆 Leaderboard</button><button data-go="notes">🔔 Notifications</button><button data-go="greet">🎉 Greetings</button><button data-go="graphs">📈 Graphs</button><button data-go="bin">♻️ Recycle bin</button><button data-go="abk">💾 Backup Codes</button><button data-go="ark">🔑 R Keys</button><button id="logout">🔒 Sign out</button><button data-go="adv">📣 Advanced Notification</button><button data-go="fake">🕵️ Fake Requests</button><button data-go="ipx">🚫 IP Firewall</button><button data-go="cheat">🚨 Cheat Detector</button><button data-go="shield">🛡️ Protection Shield</button><button data-go="bulk">🧰 Bulk Block</button><button data-go="geo">🌍 Countries & Cities</button><button data-go="health">🩺 Security Check</button><button data-go="ccb">🌐 Country Block</button><button data-go="multi">👥 Duplicate Accounts</button><button data-go="audit">📜 Admin Activity</button><button data-go="top">🏅 Top Players</button><button data-go="idle">💤 Inactive Players</button><button data-go="fresh">🆕 New Players</button><button data-go="stats">📈 Game Stats</button><button data-go="maint">🛠 Game Maintenance</button><button data-go="welcome">👋 Auto Welcome</button><button data-go="temp">⏱ Temporary Block</button><button data-go="later">⏰ Scheduled Message</button><button data-go="pnote">📝 Player Notes</button><button data-go="export">⬇️ Export Data</button><button data-go="glock">🎮 Game Locks</button><button data-go="banner">📌 Home Banner</button><button data-go="names">🔤 Name Filter</button><button data-go="warn">⚠️ Warn Player</button><button data-go="unblock">🔓 Unblock Center</button><button data-go="today">📅 Today Report</button><button data-go="alerts">🔐 Admin Login Alerts</button><button data-go="db">💾 Database Health</button><button data-go="watch">👁 Watchlist</button><button data-go="levels">📊 Level Spread</button><button data-go="starm">⭐ Star Masters</button><button data-go="towns">🏙 Town Report</button><button data-go="keep">📶 Retention</button><button data-go="zero">🧊 Never Played</button><button data-go="bkrep">🔑 Backup Report</button><button data-go="locked">🔒 Locked Players</button><button data-go="sess">⏱ Session Leaders</button><button data-go="reads">📬 Message Receipts</button><button data-go="feed">🕒 Activity Feed</button><button data-go="limit">⏳ Health Reminder</button><button data-go="night">🌙 Night Lock</button><button data-go="theme">🎨 Game Theme</button><button data-go="party">🎉 Celebration</button><button data-go="update">🔗 Update Popup</button><button data-go="rules">📋 Rules Popup</button><button data-go="count">⏰ Event Countdown</button><button data-go="hide">🙈 Hide Menu Pages</button><button data-go="poll">🗳 Player Poll</button><button data-go="feedback">💬 Player Feedback</button><button data-go="challenge">📅 Daily Challenge</button><button data-go="streak">🔥 Streak & Reward Box</button><button data-go="mlock">🔐 Menu Lock</button><button data-go="control">🎛 Control Center</button><button data-go="test">🧪 Live Server Test</button><button data-go="gift">🎁 Gift Reward Box</button><button data-go="store">🛒 Store &amp; Prices</button><button data-go="redeem">🎟️ Redeem</button><button data-go="coins">🪙 Coins &amp; Shop</button><button data-go="streakctl">♻️ Streak Reset</button><button data-go="streakrank">🥇 Streak Ranking</button><button data-go="r7">🎁 7 Day Login Reward</button><button data-go="remind">🔔 Streak Reminder</button><button data-go="filter">🔎 Smart Filter</button><button data-go="funnel">🪜 Player Funnel</button><button data-go="nobackup">💾 Backup Reminder</button><button data-go="summary">📋 Quick Summary</button></nav>
<div id="term" hidden><button id="termClose">✕ Close terminal</button><div id="out" role="log"></div><form id="cmd"><input id="in" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="help" aria-label="Command"><button class="go">Run</button></form></div>
<div id="msg" role="status" hidden></div>
<script>
document.body.classList.add('loginMode');
const $=i=>document.getElementById(i),G=['bulb','water','word'],NAMES=['Power Connect','Color Pour','Unlock It'];
const RANKS=['Unranked','Bronze','Silver','Gold','Platinum','Diamond','Crown','Ace','Ace Master','Ace Dominator','Conqueror','Shadow Monarch'],PREM=['Mythic Vanguard','Arcane Sovereign','Celestial Overlord','Eternal Monarch','Absolute Legend'];
const XT={r7:'7 Day Login Reward',abk:'Active Backup Codes',ark:'Active R Keys',mlock:'Menu Lock',control:'Control Center',test:'Live Server Test',gift:'Gift Reward Box',streakctl:'Streak Reset',coins:'Coins & Shop',redeem:'Redeem Records',store:'Store & Prices',streakrank:'Streak Ranking',remind:'Streak Reminder',filter:'Smart Filter',funnel:'Player Funnel',nobackup:'Backup Reminder',summary:'Quick Summary',streak:'Streak & Reward Box',challenge:'Daily Challenge',limit:'Health Reminder',night:'Night Lock',theme:'Game Theme',party:'Celebration',update:'Update Popup',rules:'Rules Popup',count:'Event Countdown',hide:'Hide Menu Pages',poll:'Player Poll',feedback:'Player Feedback',levels:'Level Spread',starm:'Star Masters',towns:'Town Report',keep:'Retention',zero:'Never Played',bkrep:'Backup Report',locked:'Locked Players',sess:'Session Leaders',reads:'Message Receipts',feed:'Activity Feed',adv:'Advanced Notification',fake:'Fake Requests',ipx:'IP Firewall',cheat:'Cheat Detector',shield:'Protection Shield',bulk:'Bulk Block',geo:'Countries & Cities',health:'Security Check',ccb:'Country Block',multi:'Duplicate Accounts',audit:'Admin Activity',top:'Top Players',idle:'Inactive Players',fresh:'New Players',stats:'Game Stats',maint:'Game Maintenance',welcome:'Auto Welcome',temp:'Temporary Block',later:'Scheduled Message',pnote:'Player Notes',export:'Export Data',glock:'Game Locks',banner:'Home Banner',names:'Name Filter',warn:'Warn Player',unblock:'Unblock Center',today:'Today Report',alerts:'Admin Login Alerts',db:'Database Health',lock:'Lock Center',moves:'Backup / Restore History',watch:'Watchlist'};
const DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],TITLES={home:'Live Dashboard',players:'Players',active:'Active Players',blocked:'Blocked Users',activity:'Activity',board:'Leaderboard',lbblock:'Leaderboard blocked',lbhidden:'Hidden for 24 hours',notes:'Notifications',greet:'Greetings',one:'Player control',history:'Player history',graphs:'Graphs',bin:'Recycle bin',binone:'Deleted player'};
const RAT=[0,0,10,25,50,100,150,200,250,300,375,450],PAT=[100,200,300,400,450],RC=['#9a97b5','#e0924a','#c8cfdd','#ffc933','#6fe3e0','#59a8ff','#ff8a3d','#ff4d8d','#b455ff','#ff3b30','#ffd700','#a78bfa'],GC=['#2fe3d6','#ff7ac6','#ffd23f'],rankAt=n=>RAT.reduce((r,v,i)=>n>=v?i:r,0),premAt=n=>PAT.reduce((r,v,i)=>n>=v?i:r,-1);
let key='',view='home',back='home',historyBackView='one',dash=null,cur=null,blocked=[],from=0,seq=0,timer,toast,shown={},adminLoginAt=0;
const el=(t,x,c)=>{const e=document.createElement(t);if(x!==undefined)e.textContent=x;if(c)e.className=c;return e};
const say=t=>{$('msg').textContent=t;$('msg').hidden=!t;clearTimeout(toast);if(t)toast=setTimeout(()=>$('msg').hidden=true,3500)};
const gid=u=>'PM-'+u.slice(0,12).toUpperCase().match(/.{4}/g).join('-');
const when=t=>t?new Date(t).toLocaleString('en-IN'):'Never';
const dayText=(d,o)=>new Date(d*864e5).toLocaleDateString('en-GB',Object.assign({timeZone:'UTC'},o));
// reads are kept for 60 seconds; any change clears them, so fewer requests and instant screens
const memo=new Map();
let okAt=0,done=[],doneTimer;const NAME=new Map();
const LABEL={dup:'Duplicate account',id:'Player',uid:'Player',uids:'Players',act:'Action',block:'Block player',delete:'Delete player',reason:'Reason',permission:'Permission',action:'Action',rkey:'R key',edit:'Edit player',name:'Name',levels:'Levels',stars:'Stars',bulb:'Power Connect',water:'Color Pour',word:'Unlock It',maintenance:'Maintenance',message:'Message',noteSave:'Send / save message',noteDelete:'Delete message number',title:'Title',msg:'Message',kind:'Type',cancelCodes:'Cancel all backup codes',cancelCode:'Cancel backup code',cancel:'Cancel backup code',bin:'Recycle bin',on:'Turn on',k:'Setting',v:'Value',cc:'Country',ip:'IP address',item:'Item',changes:'Leaderboard changes',off:'Leaderboard off'};
function who(u){const n=NAME.get(u);return (n?n+' · ':'')+gid(u)}
function describe(b,pad){pad=pad||'';return Object.entries(b).filter(([k,v])=>k!=='key'&&v!==undefined&&v!=='').map(([k,v])=>{const l=pad+(LABEL[k]||k);
  if(v&&typeof v==='object'){if(k==='sec')return describe(v,pad);const inner=Array.isArray(v)&&typeof v[0]!=='object'?pad+'  '+v.map(x=>/^[0-9a-f]{32}$/.test(x)?who(x):x).join(', '):describe(v,pad+'  ');return l+':\n'+inner}
  return l+': '+(typeof v==='boolean'?(v?'Yes':'No'):/^[0-9a-f]{32}$/.test(v)?who(v):({bulk:'Block / unblock players',coins:'Coins change',locks:'Lock / unlock for everyone',pagelock:'Menu page lock / unlock',set:'Change setting',clean:'Delete old logs',clear:'Clear',bkcancel:'Backup code cancel',rkcancel:'Key cancel',watch:'Watchlist',allow_name:'Name change allow',allow_backup:'Allow backup',block_backup:'Block backup for 60 days',allow_restore:'Allow restore',block_restore:'Block restore for 60 days',pagelock:'Menu page lock / unlock'})[v]||String(v).slice(0,120))}).join('\n')}
function report(info){done.push(info);clearTimeout(doneTimer);doneTimer=setTimeout(()=>{const t=done.join('\n\n');done=[];modal('✅ Change saved',t.slice(0,900),[['OK',()=>{},'go']])},80)}
const isRead=b=>!b.act&&!(b.sec&&b.sec.act&&b.sec.act!=='none')&&!(b.moves&&b.moves.cancel)&&!!(b.dashboard||b.sec||b.list||b.find!==undefined||b.history||b.moves||b.graphs||b.notes===true||b.activeList||b.blockedList||b.msglog||b.lb!==undefined||b.bin==='list'||b.dup==='list'||Object.keys(b).join()==='id');
async function api(body,quiet){
  if(!isRead(body)){const info=describe(body);
    if(Date.now()-okAt>3000){if(!await sure('Confirm this change?',info)){say('Cancelled. Nothing changed.');return null}}
    okAt=Date.now();memo.clear();const t0=Date.now(),x=await send(body,quiet);memo.clear();if(x){okAt=Date.now();report(info.replace('x_feedback','Feedback question').replace('x_poll','Quick question')+String.fromCharCode(10)+'Done by: Admin'+String.fromCharCode(10)+'Saved on: '+new Date().toLocaleString('en-IN')+' ('+((Date.now()-t0)/1000).toFixed(1)+' sec)')}return x}
  const k=JSON.stringify([key,body]);let m=memo.get(k);
  if(!m||Date.now()-m.at>60000){m={at:Date.now(),p:send(body,quiet)};memo.set(k,m)}
  const x=await m.p;if(!x){memo.delete(k);return null}(x.players||[]).concat(x).forEach(p=>{if(p&&p.uid&&p.name)NAME.set(p.uid,p.name)});return structuredClone(x)}
async function send(body,quiet){
  const wait=isRead(body)?null:el('div','⏳ Saving...','busy');if(wait)document.body.append(wait);
  try{const x=await(await fetch('/bk/admin',{method:'POST',body:JSON.stringify(Object.assign({key:key},body))})).json();
    if(!x.ok){if(!quiet)say(x.error==='denied'?'Wrong admin key':x.error);return null}return x}
  catch(e){if(!quiet)say('No connection. Try again.');return null}
  finally{if(wait)wait.remove()}}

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
let popping=false;const scrollPos={};history.scrollRestoration='manual';
addEventListener('popstate',e=>{const open=document.querySelector('.modalShade');if(open){open.remove();history.pushState({v:view},'');return}
  let v=(e.state&&e.state.v)||'home';if((v==='one'||v==='history')&&(!cur||cur.gone))v='players';if(v==='binone'&&!binSel)v='bin';if(!TITLES[v])v='home';popping=true;go(v);popping=false});
let mv={kind:'restore',page:0,day1:'',day2:''};
async function drawMoves(box){
  const x=await api({moves:{kind:mv.kind,page:mv.page,from:mv.day1?new Date(mv.day1+'T00:00:00').getTime():0,to:mv.day2?new Date(mv.day2+'T23:59:59').getTime():0}});
  if(!x||view!=='moves')return;box.textContent='';
  const again=()=>drawMoves(box),top=el('div');top.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:8px';box.append(top);
  [['backup','💾 Backup','#2563eb'],['restore','📥 Restore','#16a34a']].forEach(([k,n,c])=>{const b=xBtn(n,'wide',()=>{mv.kind=k;mv.page=0;again()});
    if(mv.kind===k)b.style.cssText='background:'+c+'!important;border-color:#fff!important;color:#fff!important;box-shadow:0 0 18px '+c+',0 0 6px #fff!important';top.append(b)});
  const flt=xCard(box,'Date filter',[]),head=mv.kind==='backup'?'Backup details':'Restore details';
  [['day1','From date'],['day2','To date']].forEach(([k,n])=>{const i=el('input');i.type='date';i.value=mv[k];i.onchange=()=>{mv[k]=i.value;mv.page=0;again()};flt.append(el('div',n,'legend'),i)});
  box.append(el('h3',head));;
  if(!x.rows.length)box.append(el('p','No records.'));
  const TAG={Active:['🟢 ACTIVE','#22c55e'],'In progress':['🟡 IN PROGRESS','#eab308'],Complete:['✅ COMPLETE','#38bdf8'],Expired:['⌛ EXPIRED','#f97316'],Cancelled:['✖ CANCELLED','#ef4444'],Invalid:['⚠ INVALID','#a855f7']};
  x.rows.forEach(r=>{const [t,c]=TAG[r.status]||[r.status,'#888'],card=xCard(box,t,[(mv.kind==='backup'?'Backup':'Restore')+' · '+r.type,'Created by: '+r.from,'Used by: '+(r.to||(r.status==='Complete'?'Not recorded':'Not used yet')),'From device: '+(r.fromDevice||'Not recorded'),'To device: '+(r.toDevice||'Not recorded'),'Date: '+when(r.at)]
      .concat(r.restoredAt&&r.restoredAt!==r.at?['Restored on: '+when(r.restoredAt)]:[],r.expires?['Code expiry: '+when(r.expires)]:[]));
    card.style.borderColor=c;card.firstChild.style.color=c;
    if(r.id)card.append(xBtn('✖ Cancel code','wide red',()=>askAction('Cancel this code?','It cannot be used after this.',async()=>{const y=await api({moves:{cancel:r.id}});if(y){say(y.cancelled?'Cancelled':'Already closed');again()}})))});
  if(mv.page||x.more){const nav=el('div');nav.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0';
    if(mv.page)nav.append(xBtn('⬅ Newer records','wide',()=>{mv.page--;again()}));
    if(x.more){const n=xBtn('Older records ➡','wide go',()=>{mv.page++;again()});if(!mv.page)n.style.gridColumn='1/-1';nav.append(n)}
    box.append(nav)}}
async function msgRecords(out){out.textContent='';const s=el('select'),list=el('div');[7,30,365].forEach(d=>{const o=el('option','Last '+d+' days');o.value=d;s.append(o)});out.append(s,list);
  const load=async()=>{const x=await api({msglog:+s.value});if(!x)return;list.textContent='';if(!x.log.length)list.append(el('p','No messages sent in this period.'));
    x.log.forEach(r=>{const ids=JSON.parse(r.ids),c=xCard(list,when(r.at),[ids.length+' players']);c.append(xBtn('View record','wide rec',()=>modal('Message record',when(r.at)+String.fromCharCode(10,10)+r.msg+String.fromCharCode(10,10)+ids.map(who).join(String.fromCharCode(10)),[['Close',()=>{}]])))})};
  s.onchange=load;load()}
// lists show 5 at a time with search, and active blocks turn yellow
function pager(box){const items=[...box.children].filter(e=>e.matches('.card,.row,.historyItem')&&!e.querySelector('input,textarea,select'));
  let nav=box.querySelector(':scope>.pg');if(!items.length||items.length<=5&&!items.some(e=>e.textContent.includes('Joined:'))){if(nav)nav.remove();return}if(nav&&nav.n===items.length)return;if(nav)nav.remove();
  nav=el('div',undefined,'pg');nav.n=items.length;const q=el('input'),info=el('span');q.placeholder='Search this list';let page=0;
  const draw=()=>{const t=q.value.trim().toLowerCase(),m=items.filter(e=>e.textContent.toLowerCase().includes(t)),max=Math.max(1,Math.ceil(m.length/5));page=Math.min(Math.max(page,0),max-1);
    items.forEach(e=>e.style.display='none');m.slice(page*5,page*5+5).forEach(e=>e.style.display='');info.textContent=(page+1)+' / '+max};
  q.oninput=()=>{page=0;draw()};nav.append(q,xBtn('← Back','',()=>{page--;draw()}),info,xBtn('Next →','',()=>{page++;draw()}));box.insertBefore(nav,items[0]);draw()}
function tagState(btns,locked){btns[0].dataset.on=locked?'1':'0';btns[1].dataset.on=locked?'0':'1';return btns}
function selState(btns,locked){const st=()=>{const l=[...picked];if(!l.length)return null;const n=l.filter(locked).length;return n===l.length?true:n?null:false};
  btns.forEach((b,i)=>{b.dataset.lk=i?'unlock':'lock';b.st=()=>{const v=st();return v===null?false:i?!v:v}});return btns}
function paintActive(){const mark=(b,on)=>{if(b&&b.classList.contains('on')!==on)b.classList.toggle('on',on)};
  document.querySelectorAll('#permInfo dt').forEach(d=>{const on=d.nextSibling.textContent.startsWith('Blocked');if(d.textContent==='Backup')mark($('blockBackup'),on);if(d.textContent==='Restore')mark($('blockRestore'),on)});
  document.querySelectorAll('.card button').forEach(b=>{const t=b.textContent,c=b.closest('.card').textContent;if(t==='Unblock')mark(b,true);
    // ON tag on whichever lock button matches the current state
    let on=null;if(t==='🔒 Lock all')on=c.includes('· 🔒 LOCKED');else if(t==='🔓 Unlock all')on=!c.includes('· 🔒 LOCKED');
    else if(b.st)on=b.st();else if(b.dataset.on!==undefined)on=b.dataset.on==='1';
    if(on===null&&!b.dataset.lk){const m=/^(?:Turn .*?\b(ON|OFF)|(Unblock IP)|(Block IP))$/i.exec(t),v=m?(m[1]?(m[1].toUpperCase()==='OFF'?'on':'off'):m[2]?'blocked':'open'):'';if((b.dataset.st||'')!==v){if(v)b.dataset.st=v;else delete b.dataset.st}}
    if(on!==null&&!b.dataset.lk&&/lock/i.test(t))b.dataset.lk=/unlock/i.test(t)?'unlock':'lock';
    if(on!==null&&b.classList.contains('tagon')!==on)b.classList.toggle('tagon',on)})}
setTimeout(()=>{let busy=0;new MutationObserver(()=>{if(busy)return;busy=1;requestAnimationFrame(()=>{busy=0;paintActive();document.querySelectorAll('[id^=v-]:not(#v-one), [id^=v-]:not(#v-one) div:not(.card):not(.pg), .modal div:not(.acts):not(.pg), #report div:not(.pg)').forEach(pager)})}).observe(document.body,{childList:true,subtree:true})},0);
function go(v){
  const goingBack=popping;scrollPos[view]=scrollY;
  if(!popping){if(!history.state)history.replaceState({v:view||'home'},'');if(v!==view)history.pushState({v:v},'')}
  menu(false);view=v;Object.keys(TITLES).forEach(k=>$('v-'+k).hidden=k!==v);document.querySelectorAll('[data-go]').forEach(b=>b.classList.toggle('selected',b.dataset.go===v));$('title').textContent=TITLES[v];scrollTo(0,goingBack?scrollPos[v]||0:0);
  const nv=v==='notes'||v==='greet';$('nform').hidden=$('nlist').hidden=!nv;if(nv){resetForm();loadNotes()}if(v==='board'||v==='lbblock'||v==='lbhidden')loadBoard();if(v==='home'||v==='activity')refresh();if(v==='players')load();if(v==='active')loadActive();if(v==='blocked')loadBlocked();if(v==='graphs')loadGraphs();if(v==='bin')loadBin()}
function ccName(c){try{return c&&c!=='XX'&&c!=='T1'?new Intl.DisplayNames(['en'],{type:'region'}).of(c):'Unknown'}catch(e){return c}}
function placeText(p){return p&&p.cc?[p.city,p.region,ccName(p.cc)].filter(Boolean).join(', '):'Location not yet known'}
function playerRow(p,extra,live){
  const b=el('button',undefined,'prow'),av=el('span',(String(p.name||'?').trim().charAt(0)||'?').toUpperCase(),'pav'+(live?' on':'')),m=el('span',undefined,'pmain');
  m.append(el('b',p.name),el('small',(p.tags||[]).join(' · ')),el('small',gid(p.uid)),el('small',' 📍 '+placeText(p)),el('span',extra,'seenchip'+(live?' live':'')));
  const n=el('span',String(p.g?G.reduce((t,k)=>t+(p.g[k]?p.g[k][0]:0),0):0),'plv');n.append(el('small','levels'));
  b.append(av,m,n);b.onclick=()=>open1(p.uid);return b}
function seenText(t,live){if(!t)return 'Last seen: never';const m=Math.max(0,Math.floor((Date.now()-t)/60000)),ago=m<1?'just now':m<60?m+' min ago':m<1440?Math.floor(m/60)+' h ago':Math.floor(m/1440)+' d ago';return (live?'Active now · ':'Last seen: ')+short(t)+' ('+ago+')'}
const short=t=>t?new Date(t).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'}):'Never';
// auto refresh off: setInterval(()=>{if(key&&view==='active'&&!document.hidden&&!$('app').hidden)loadActive()},15000);
function taggedRow(p){
  const live=!!(p.last_seen&&Date.now()-p.last_seen<=5*60*1000),row=playerRow(p,seenText(p.last_seen||p.updated,live),live),name=row.querySelector('.pmain b');
  if(live)name.append(el('span','ACTIVE','tag activeTag'));
  if(p.first_seen&&Date.now()-p.first_seen<6*60*60*1000)name.append(el('span','NEW','tag'));
  accessTags(name,p.access_at,p.retired_at);
  if(p.retired_at){const d=el('span','Delete now','tag');d.style.cssText='background:#c2263f;color:#fff;cursor:pointer';d.onclick=e=>{e.preventDefault();e.stopPropagation();askAction('Delete '+p.name+'?','This deactivated profile goes to the Recycle bin.',async()=>{if(await api({id:p.uid,delete:true})){row.remove();say('Profile deleted')}})};name.append(d)}
  return row}
function accessTags(box,access,retired){
  const tag=(t,c)=>{const e=el('span',t,'tag');e.style.cssText='background:'+c+';color:#fff';box.append(e)};
  if(retired)tag('DEACTIVATED · deletes in '+Math.max(1,Math.ceil((retired+3*864e5-Date.now())/36e5))+'h','#8a1f35');
  else if(access&&Date.now()-access<5*36e5)tag('DATA ACCESS','#0d8a4a')}
async function loadActive(){const x=await api({activeList:true});if(!x)return;const box=$('alist');box.textContent='';$('activeCount').textContent=x.players.length+(x.players.length===1?' player is':' players are')+' active right now (last 5 minutes). Updates every 15 seconds.';x.players.forEach(p=>box.append(taggedRow(p)));if(!x.players.length)box.append(el('p','No active players right now. Players appear here while the game is open.'))}
$('activeRefresh').onclick=loadActive;
setTimeout(()=>{pageIt($('list'),$('q'));pageIt($('blist'),$('bq'));pageIt($('alist'))});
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
  cur=x;const s=x.save;$('nm').textContent=x.name;{const o=$('coinCtl');if(o)o.remove()}setTimeout(()=>playerCoins(x.uid));const d=$('info');d.textContent='';
  const add=(k,v,c)=>{const t=el('div',undefined,'tile'+(c?' '+c:''));t.append(el('dt',k),el('dd',v));d.append(t)},next=(t,gap)=>t&&t+gap>Date.now()?short(t+gap):'Now';
  const live=!x.control.blocked&&x.control.last_seen&&Date.now()-x.control.last_seen<=5*60*1000,chips=$('chips');chips.textContent='';add('Location',placeText(x.geo));
  const chip=(t,c,dim)=>{const e=el('span',t,'chip'+(dim?' dim':''));if(c)e.style.setProperty('--c',c);chips.append(e)};
  accessTags(chips,x.accessAt,x.retiredAt);
  chip(x.control.blocked?'● Blocked':live?'● Active now':'● Offline',x.control.blocked?'#ff5d73':live?'#2fe38f':'',!x.control.blocked&&!live);
  const lv=G.map(k=>s?(s.g[k]||[0])[0]:0),rk=s&&s.r!==null?s.r:Math.max(...lv.map(rankAt)),pr=s&&s.p!==null?s.p:premAt(Math.min(...lv));
  if(s){chip('Rank: '+RANKS[rk],RC[rk]);if(pr>=0)chip('★ '+PREM[pr],'#ffd23f')}
  add('Game ID',gid(x.uid),'full');add('Last active',short(x.control.last_seen));add('Last saved',s?short(s.updated):'No game data yet');
  add('Next name change',next(x.name_at,x.nameGap));add('Next backup code',next(x.code_at,x.codeGap));
  if(s)G.forEach((k,i)=>{const g=s.g[k]||[0,''],t=el('div',undefined,'tile game');t.style.setProperty('--c',GC[i]);t.append(el('dt',NAMES[i]),el('dd','Lv '+g[0]),el('small','★ '+g[1].split('').reduce((a,c)=>a+Number(c),0)+' · '+RANKS[rankAt(g[0])],'gs'));d.append(t)});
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
  G.forEach((k,i)=>{const a=el('span',NAMES[i],'el'),n=el('input'),st=el('select');a.style.setProperty('--c',GC[i]);
    n.id='l-'+k;n.type='number';n.min=0;n.max=5000;n.style.color=GC[i];n.setAttribute('aria-label',NAMES[i]+' level');st.id='st-'+k;st.setAttribute('aria-label',NAMES[i]+' stars');
    [['','Keep'],['321','3-2-1'],['222','2-2-2'],['111','1-1-1'],['333','3-3-3']].forEach(o=>st.append(new Option(o[1],o[0])));
    $('levels').append(a,n,st)});
  [['r',RANKS,false],['p',PREM,true]].forEach(a=>{const s=$(a[0]);s.append(new Option('Automatic',''));if(a[2])s.append(new Option('None','-1'));a[1].forEach((n,i)=>s.append(new Option(n,i)))})}
setup();
document.querySelectorAll('#v-one>.card,#v-one>form').forEach((c,i)=>{const h=c.firstElementChild,t=h&&h.textContent;if(!/Edit player|Backup & Restore|Recovery key|Backup codes/.test(t||''))return;
  c.classList.add('fold','closed');if(/Recovery key/.test(t))c.classList.add('rk');h.setAttribute('role','button');h.tabIndex=0;
  h.onclick=()=>c.classList.toggle('closed');h.onkeydown=e=>{if(e.key==='Enter')h.click()}});
const achSel=document.createElement('select');achSel.id='e-ach';[['','No change'],['auto','Automatic (by progress, lock the rest)'],['all','All achievements']].concat([
  ["bl0","Legendary Warrior"],
  ["bl1","Ultimate Champion"],
  ["bl2","God of War"],
  ["bl3","Shadow Hunter"],
  ["bl4","Elite Assassin"],
  ["bl5","Unstoppable Force"],
  ["bl6","Golden Legend"],
  ["bl7","Mastermind"],
  ["bl8","Fearless Fighter"],
  ["bl9","Immortal King"],
  ["bs200","Supreme Conqueror"],
  ["bs500","Diamond Soul"],
  ["bs800","Royal Blood"],
  ["bs1100","Silent Killer"],
  ["bs1500","Battle Master"],
  ["wl0","Eternal Hero"],
  ["wl1","Mythic Slayer"],
  ["wl2","Dark Emperor"],
  ["wl3","Phoenix Rising"],
  ["wl4","Infinity Legend"],
  ["wl5","Grandmaster"],
  ["wl6","Cosmic Destroyer"],
  ["wl7","Thunder Lord"],
  ["wl8","Dragon Slayer"],
  ["wl9","Victory King"],
  ["ws200","Platinum Warrior"],
  ["ws500","Blood Reaper"],
  ["ws800","Night Stalker"],
  ["ws1100","Savage Legend"],
  ["ws1500","Iron Will"],
  ["ol0","Celestial Guardian"],
  ["ol1","Titan Breaker"],
  ["ol2","Omega Master"],
  ["ol3","Royal Assassin"],
  ["ol4","Divine Power"],
  ["ol5","Unbreakable"],
  ["ol6","The Last Standing"],
  ["ol7","Supreme Shadow"],
  ["ol8","Godlike Player"],
  ["ol9","Eternal Champion"],
  ["os200","Storm Bringer"],
  ["os500","Crown Collector"],
  ["os800","Beyond Limits"],
  ["os1100","Master of All"],
  ["os1500","Absolute Dominator"],
  ["t0","Legendary Survivor"],
  ["t1","Infinite Power"],
  ["t2","The Chosen One"],
  ["t3","Apex Predator"],
  ["t4","The Ultimate Legend"],
  ["s7","Time Lord"],
  ["m1","Universe Traveler"],
  ["m2","Flame Emperor"],
  ["m3","Phantom Rogue"],
  ["m4","Dragon Emperor"],
  ["m5","Crystal Guardian"],
  ["m6","Phoenix Emperor"],
  ["c1","Ice Warlord"],
  ["c2","Shadow King"],
  ["oicon","Lionheart"],
  ["oframe","Divine Slayer"],
  ["ofont","Void Master"],
  ["a30","Alpha Predator"],
  ["a50","Demon Slayer"],
  ["a75","Angelic Protector"],
  ["a100","Trophy Collector"],
  ["c3","Battle Legend"],
  ["c5","Supreme Hero"]
,['x1','Cosmic Overlord'],['x2','Eternal Sovereign'],['x3','Celestial Emperor'],['x4','God of Puzzles'],['x5','Starforged Titan'],['x6','Nebula Archon'],['x7','Infinity Seraph'],['x8','Undying Phoenix'],['x9','Vault Monarch'],['x10','Supreme Immortal']]).forEach(o=>achSel.add(new Option(o[1],o[0])));{const l=document.createElement('label');l.textContent='Achievements ';l.append(achSel);const bt=$('edit').querySelector('button:not([type=button])');if(bt)bt.before(l);else $('edit').append(l)}
$('edit').onsubmit=e=>{e.preventDefault();
  const edit={},s=cur.save,name=$('e-name').value.trim();if(name!==cur.name)edit.name=name;
  if(s){const lv={},st={};G.forEach(k=>{const n=$('l-'+k).value;if(n!==''&&Number(n)!==(s.g[k]||[0])[0])lv[k]=Number(n);if($('st-'+k).value)st[k]=$('st-'+k).value});
    if(Object.keys(lv).length)edit.levels=lv;if(Object.keys(st).length)edit.stars=st;
    const h=$('e-hints').value;if(h!==''&&h!==shown.hints)edit.hints=Number(h);
    const r=$('r').value===''?null:Number($('r').value),p=$('p').value===''?null:Number($('p').value);if(r!==s.r)edit.r=r;if(p!==s.p)edit.p=p}
  if(achSel.value)edit.ach=achSel.value;if(!Object.keys(edit).length)return say('Nothing changed');askAction('Save player changes?','The selected player details and game progress will be updated.',()=>{change({edit:edit},'Saved');achSel.value=''})};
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
function askAction(title,detail,run){modal(title,(cur&&/name|backup|restore/i.test(title)?'Player: '+who(cur.uid)+'\n':'')+detail,[['Cancel',()=>{}],['Confirm',()=>{okAt=Date.now();return run()},'go']])}
function modal(title,detail,buttons){const shade=el('div',undefined,'modalShade'),box=el('div',undefined,'modal');box.append(el('h2',title),el('p',detail));const acts=el('div',undefined,'acts');buttons.forEach(([label,fn,cls])=>{const b=el('button',label,cls||'');b.onclick=()=>{shade.remove();fn()};acts.append(b)});box.append(acts);shade.append(box);document.body.append(shade)}
const sure=(title,detail)=>new Promise(done=>modal(title,detail||'Please confirm.',[['Cancel',()=>done(false)],['Confirm',()=>{okAt=Date.now();done(true)},'go']]));
function askReason(title,detail,done){const shade=el('div',undefined,'modalShade'),box=el('div',undefined,'modal');box.append(el('h2',title),el('p',detail));const field=el('input');field.maxLength=180;field.value='Access restricted by administrator.';field.setAttribute('aria-label','Block reason');box.append(field);const acts=el('div',undefined,'acts'),cancel=el('button','Cancel'),ok=el('button','Continue','go');cancel.onclick=()=>shade.remove();ok.onclick=()=>{const value=field.value.trim()||'Access restricted by administrator.';shade.remove();done(value)};acts.append(cancel,ok);box.append(acts);shade.append(box);document.body.append(shade);field.focus()}
$('cancelCodes').onclick=()=>askAction('Cancel all open backup codes?','Any unused backup codes for this player will stop working.',()=>change({cancelCodes:true},'Open codes cancelled'));
$('block').onclick=()=>{const on=!cur.control.blocked;if(on){askReason('Block this player?','Add a reason. The player will lose access to game services.',reason=>askAction('Confirm player block?','The access restriction will take effect immediately.',()=>change({block:true,reason:reason},'Player blocked')))}else askAction('Unblock this player?','The player will regain access immediately.',()=>change({block:false,reason:''},'Player unblocked'))};
$('del').onclick=()=>askAction('Permanently delete '+cur.name+'?','This removes the player, cloud save, leaderboard rows and history cannot be recovered.',async()=>{if(await api({id:cur.uid,delete:true})){cur.gone=true;say('Player deleted');go('players')}});

/* player history with date filters and print-to-PDF */
let historyKind='name_change',historyDays=365;
async function openHistory(kind){historyKind=kind;historyBackView='one';$('historyTitle').textContent=kind==='name_change'?'Name change details':kind==='codes'?'Backup code details':kind==='rkey'?'Recovery key records':kind==='backup'?'Backup code details':'Restore details';$('printTitle').textContent=$('historyTitle').textContent;$('historyMeta').textContent=cur.name+' · '+gid(cur.uid)+' · Last '+historyDays+' days · Generated '+when(Date.now());go('history');await loadHistory()}
function cancelOne(k){const b=el('button','Cancel this code','red wide');b.type='button';b.onclick=()=>askAction('Cancel this code?','It will expire now and cannot be used for restore.',async()=>{const x=await api({id:cur.uid,cancelCode:k});if(x){show(x);say('Code cancelled');if(view==='history')loadHistory()}});return b}
async function loadHistory(){const x=await api({id:cur.uid,history:{kind:historyKind,days:historyDays}});if(!x)return;const box=$('historyRows');box.textContent='';if(historyKind==='rkey'&&x.active){const it=el('div',undefined,'historyItem liveKey');const stop=el('button','Cancel R key','red wide');stop.type='button';stop.onclick=()=>askAction('Cancel this R key?','It can no longer be used.',async()=>{const y=await api({id:cur.uid,rkey:'cancel'});if(y){show(y);say('R key cancelled');loadHistory()}});it.append(el('b','Status: Active'),el('div',x.active),stop);box.append(it)}if(historyKind==='codes'){if(!x.codes.length){box.append(el('p','No backup codes in this period.'));return}box.append(el('p','Total codes: '+x.codes.length));x.codes.forEach(c=>{const it=el('div',undefined,'historyItem');it.append(el('b',when(c.created)),el('div','Type: '+(c.mode==='self'?'Same phone':'Other phone')),el('div','State: '+codeState(c,x.codeLife)),el('div','Expiry: '+when(c.created+lifeFor(c,x.codeLife))),el('div','Code ID: '+c.k));if(codeState(c,x.codeLife)==='Active')it.append(cancelOne(c.k));box.append(it)});return}if(!x.history.length){box.append(el('p','No records in this period.'));return}box.append(el('p','Total records: '+x.history.length));x.history.forEach(h=>{const c=el('div',undefined,'historyItem'),d=h.detail||{};let title='',lines=[];if(h.kind==='name_change'){title='Name changed';lines=['Old name: '+(d.oldName||'—'),'New name: '+(d.newName||'—'),'Changed by: '+(d.source||'—')]}else if(h.kind==='backup'){title='Backup created';lines=['Backup type: '+(d.mode==='self'?'Same device':'Device to device'),'Created: '+when(d.created||h.created),'Expiry: '+when(d.expires),'Backup code ID: '+(d.codeId||'—'),'Result: '+(d.result||'—')];if(d.usedAt)lines.push('Used on: '+when(d.usedAt),'Used how: '+(d.usedOn==='same_device'?'Same device':'Another device'));if(d.cancelledAt)lines.push('Cancelled on: '+when(d.cancelledAt))}else if(h.kind==='restore'){title=d.incomplete?'Restore not completed':'Backup restored';const sec=d.backupCreated?Math.max(0,Math.round(((d.restoredAt||h.created)-d.backupCreated)/1000)):null;lines=['Restored on: '+when(d.restoredAt||h.created),'Restore type: '+(d.deviceType==='same_device'?'Same device':'Device to device'),'Backup type: '+(d.mode==='self'?'Same device':d.mode==='key'?'Recovery key':'Device to device'),'Backup created: '+when(d.backupCreated),'Used after: '+(sec===null?'—':Math.floor(sec/60)+' min '+sec%60+' sec'),'Backup code ID: '+(d.backupId||'—'),'Recovery key reference: '+(d.keyRef||'—'),'Restored profile: '+(d.tempName||'—'),'Restored from player ID: '+(d.tempId||'—'),'Device / OS: '+(d.device||'—'),'City / Region / Postal code / Country: '+(d.place||'—')]}else if(h.kind==='rkey'){title=d.action||'Recovery key';lines=['Profile name: '+(d.name||'—'),'Event time: '+when(d.at||h.created),'Recovery key reference: '+(d.keyRef||'Not recorded'),'Key value: '+(d.keyHint||'Not stored for security')];if(d.status)lines.push('Status: '+d.status);if(d.keyCreated)lines.push('Original key created: '+when(d.keyCreated));if(d.tempName)lines.push('Restore started from profile: '+d.tempName+' ('+(d.tempId||'ID not saved')+')');if(d.device)lines.push('Device / OS: '+d.device);if(d.place)lines.push('City / Region / Postal code / Country: '+d.place);if(d.country&&!d.place)lines.push('Country: '+d.country)}else if(h.kind==='codes_cancelled'){title='Open backup codes cancelled';lines=['Codes invalidated: '+(d.count||0),'Action time: '+when(d.at||h.created)]}else if(h.kind==='block'||h.kind==='unblock'){title=h.kind==='block'?'Player blocked':'Player unblocked';lines=['Reason: '+(d.reason||'—')]}else{title='Permission changed';lines=['Action: '+(d.action||'—'),'Until: '+(d.until?when(d.until):'Immediate')]}(d.info||[]).forEach(l=>lines.push(l));if(h.kind==='name_change'&&d.place)lines.push('Device: '+(d.device||'—'),'City / State / PIN / Country: '+d.place);c.append(el('b',title),el('small',when(h.created)));lines.forEach(v=>c.append(el('div',v)));if(h.kind==='backup'&&d.result==='Active, not used yet')c.append(cancelOne(d.codeId));box.append(c)})}
const rkeyDo=async(v,msg)=>{const x=await api({id:cur.uid,rkey:v});if(x){show(x);say(msg)}};
$('rkeyNew').onclick=()=>askAction('Create a new R key?','Any older R key stops working.',()=>rkeyDo('new','R key created'));
$('rkeyCancel').onclick=()=>askAction('Cancel this R key?','It can no longer be used.',()=>rkeyDo('cancel','R key cancelled'));
const copyOnly=v=>navigator.clipboard.writeText(v).then(()=>say('Copied'),()=>say('Could not copy'));
$('rkeyId').onclick=()=>copyOnly('PM-'+cur.uid.slice(0,12).toUpperCase().match(/.{4}/g).join('-'));
$('rkeyCopy').onclick=()=>copyOnly(cur.rkey);
$('rkeyHistory').onclick=()=>openHistory('rkey');
$('codesHistoryBtn').onclick=()=>openHistory('backup');
$('nameHistoryBtn').onclick=()=>openHistory('name_change');$('restoreHistoryBtn').onclick=()=>openHistory('restore');
$('historyRanges').querySelectorAll('button').forEach(b=>{if(Number(b.dataset.days)===365)b.classList.add('active');b.onclick=()=>{historyDays=Number(b.dataset.days);$('historyRanges').querySelectorAll('button').forEach(x=>x.classList.toggle('active',x===b));$('historyMeta').textContent=cur.name+' · '+gid(cur.uid)+' · Last '+historyDays+' days · Generated '+when(Date.now());loadHistory()}});
$('historyBack').onclick=()=>history.back();
$('historyRanges').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;for(const x of $('historyRanges').children)x.classList.toggle('on',x===b)});$('printHistory').onclick=()=>{['report','prArea','printCopy'].forEach(i=>{const e=$(i);if(e)e.remove()});const copy=$('printArea').cloneNode(true);copy.id='printCopy';savePdf(copy,'history')};
/* global ON/OFF */
async function setGame(on){const x=await api({maintenance:!on});if(x){await refresh();say(on?'Game is ON':'Game is OFF')}return !!x}
$('mtBtn').onclick=()=>{if(!dash)return;const on=dash.maintenance.maintenance;askAction(on?'Turn the game ON?':'Turn the game OFF for everyone?',on?'Players will be able to access the game.':'All players will temporarily lose access.',()=>setGame(on))};

/* terminal */
let pending=null;
const print=t=>{$('out').textContent+=t+'\n';$('out').scrollTop=1e9};
const HELP='edit <name or ID>    open player editor\ndelete <name or ID>  delete player (asks yes)\nblock <name or ID>   block player\nunblock <name or ID> unblock player\nfind <text>          search players\nstats                live numbers\ngame on | game off   global control\ninfo <name or ID>      player details\nallow restore|backup|name <name or ID>\nlock restore|backup <name or ID>  (60 days)\nrkey <name or ID>      new R key (10 min)\ncancelkey <name or ID>\ncancelcodes <name or ID>\nbin                    deleted / replaced players\nrevive <ID>            bring back from Bin\nclear | exit';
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
  else if(c==='block'||c==='unblock'){const p=await one(q);if(p){print(c+' '+p.name+' ('+gid(p.uid)+')? Type yes.');pending=async()=>print(await api({id:p.uid,block:c==='block'})?p.name+' '+c+'ed.':'Failed.')}}
  else if(c==='bin'){const x=await api({bin:'list'});if(x){x.items.forEach(p=>print(gid(p.uid)+'  '+p.name+'  ['+p.reason+']'));print(x.items.length+' in Bin')}}
  else if(c==='revive'){const x=await api({bin:'list'}),p=x&&x.items.find(p=>gid(p.uid).toUpperCase()===q.toUpperCase());if(!p)print('Not in Bin. Type bin.');else print(await api({bin:'restore',uid:p.uid})?p.name+' is back.':'Failed.')}
  else if(c==='allow'||c==='lock'){const [kind,...rest]=q.split(' ');if(!(c==='allow'?['restore','backup','name']:['restore','backup']).includes(kind))return print('Type help.');const p=await one(rest.join(' '));if(p){const action=(c==='allow'?'allow_':'block_')+kind;print(c+' '+kind+' for '+p.name+'? Type yes.');pending=async()=>print(await api({id:p.uid,permission:{action}})?'Done.':'Failed.')}}
  else if(['info','rkey','cancelkey','cancelcodes'].includes(c)){const p=await one(q);if(!p)return;
    if(c==='info'){const x=await api({id:p.uid});print(p.name+'  '+gid(p.uid)+(p.blocked?'  [BLOCKED]':''));if(x&&x.permissions){const u=x.permissions.restore_block_until;print('Restore: '+(u>Date.now()?'locked until '+when(u):'open'))}print('R key: '+(x&&x.rkey||x&&x.rkeyNote||'none'))}
    else{print(c+' for '+p.name+'? Type yes.');pending=async()=>{const x=await api(Object.assign({id:p.uid},c==='cancelcodes'?{cancelCodes:true}:{rkey:c==='rkey'?'new':'cancel'}));print(!x?'Failed.':c==='rkey'?'R key: '+x.rkey:'Done.')}}}
  else print('Unknown command. Type help.')}
$('cmd').onsubmit=async e=>{e.preventDefault();const v=$('in').value.trim();$('in').value='';if(v){await run(v);$('in').focus()}};
$('termBtn').onclick=()=>{$('term').hidden=false;if(!$('out').textContent)print(HELP);$('in').focus()};
$('termClose').onclick=()=>{$('term').hidden=true;pending=null;go(view==='one'?back:view)};

/* all-time leaderboard: rank edits/deletes stay staged; confirmations publish immediately */
let lbDraft=[],lbOff=false,lbSaved=false,lbDirty=false;
function lbPaint(){
  $('lbOn').classList.toggle('live',!lbSaved);$('lbOff').classList.toggle('live',lbSaved);
}
async function lbPublish(changes,off){
  const x=await api({lb:0,act:{type:'save',changes:changes||[],off:!!off}});if(!x)return false;
  lbDraft=[];lbDirty=false;lbSaved=!!x.off;lbOff=lbSaved;lbPaint();say('Saved. Open games update on their next leaderboard check.');await loadBoard();return true;
}
function paintHidden(rows){
  const box=$('lbHList'),list=rows.filter(p=>p.snoozed_until>Date.now());
  $('lbHidBtn').textContent='Hidden for 24 hours ('+list.length+')';box.textContent='';
  if(!list.length)box.append(el('p','No player is hidden right now.'));
  list.forEach(p=>{const r=p.row,c=el('div',undefined,'card'),info=el('div',undefined,'lbBlockedInfo'),m=Math.ceil((p.snoozed_until-Date.now())/60000);
    c.dataset.lbSearch=(r.name+' '+gid(p.uid)+' '+p.uid).toLowerCase();
    const n=[r.power_levels,r.color_levels,r.word_levels].map(v=>Number(v)||0);
    [['Player name',r.name],['Game ID',gid(p.uid)],['Hidden on',when(p.snoozed_at)],['Comes back on',when(p.snoozed_until)],['Time left',Math.floor(m/60)+' h '+(m%60)+' min'],['Rank',p.rank?'#'+p.rank:'Automatic'],['Power Connect',n[0]],['Color Pour',n[1]],['Unlock It',n[2]],['Total levels',n[0]+n[1]+n[2]],['Stars',Number(r.stars)||0]].forEach(([k,v])=>{const line=el('div');line.append(el('span',k),el('b',String(v)));info.append(line)});
    const u=el('button','Unhide now','go wide');u.type='button';u.onclick=()=>askAction('Unhide '+r.name+'?','Game ID: '+gid(p.uid)+'\nThe player returns to the leaderboard now. Confirm saves immediately.',async()=>{await lbPublish([{uid:p.uid,type:'unhide'}],lbOff)});
    c.append(info,u);box.append(c)});filterLbUsers()}
async function loadBoard(){
  const x=await api({lb:0});if(!x)return;
  lbSaved=!!x.off;if(!lbDirty)lbOff=lbSaved;
  $('lbShowHidden').textContent='Blocked users ('+x.hidden.length+')';
  const fill=(box,rows,blocked,empty)=>{box.textContent='';if(!rows.length)box.append(el('p',empty));
    rows.forEach((p,i)=>{const r=p.row,rank=i+1,c=el('div',undefined,'card'+(!blocked&&rank===1?' lb1':'')),acts=el('div',undefined,'lbacts');
      const staged=lbDraft.find(v=>v.uid===p.uid),id=gid(p.uid),levels=(Number(r.power_levels)||0)+(Number(r.color_levels)||0)+(Number(r.word_levels)||0);
      c.dataset.lbSearch=(r.name+' '+id+' '+p.uid).toLowerCase();
      c.append(el('b',(blocked?'':'#'+rank+' ')+r.name+(p.pos?' 📌':'')),el('div',levels+' levels · '+(Number(r.stars)||0)+' stars · '+id,'legend'));
      if(blocked){
        const info=el('div',undefined,'lbBlockedInfo');
        [['Player name',r.name],['Game ID',id],['Blocked on',p.hidden_at?when(p.hidden_at):'Date not recorded'],['Leaderboard rank before block',p.pos?'Pinned #'+p.pos:(p.rank?'#'+p.rank:'Automatic')],['Power Connect',Number(r.power_levels)||0],['Color Pour',Number(r.color_levels)||0],['Unlock It',Number(r.word_levels)||0],['Total levels',levels],['Stars',Number(r.stars)||0]].forEach(([k,v])=>{const line=el('div');line.append(el('span',k),el('b',String(v)));info.append(line)});
        c.append(info);
      }
      c.append(acts);
      const btn=(t,f,k)=>{const b=el('button',t,k);b.type='button';b.onclick=f;acts.append(b)};
      if(!blocked){const s=el('select');s.setAttribute('aria-label','Set place for '+r.name);s.append(new Option('Set place',''));for(let n=1;n<=20;n++)s.append(new Option('Place #'+n,n));s.onchange=()=>{if(!s.value)return;const pos=Number(s.value);modal('Pin '+r.name+' at place #'+pos+'?','Game ID: '+id+'\nConfirm saves immediately.',[['Cancel',()=>{s.value=''}],['Confirm',async()=>{await lbPublish([{uid:p.uid,type:'pin',pos:pos}],lbOff)},'go']])};acts.append(s)}
      btn('Edit',()=>open1(p.uid),'go');
      btn('Hide 24 hours',()=>askAction('Hide '+r.name+' from leaderboard for 24 hours?' ,'Game ID: '+id+'\n'+levels+' total levels · '+(Number(r.stars)||0)+' stars.\nThe leaderboard entry is hidden for 24 hours only. The game account and progress stay unchanged, and the player returns automatically. You can also unhide from the "Hidden for 24 hours" page. Confirm saves immediately.',async()=>{await lbPublish(lbDraft.filter(v=>v.uid!==p.uid).concat([{uid:p.uid,type:'delete'}]),lbOff)}),'red');
      if(blocked)btn('Unblock',()=>askAction('Unblock '+r.name+'?','Player: '+r.name+'\nGame ID: '+id+'\nBlocked on: '+(p.hidden_at?when(p.hidden_at):'Date not recorded')+'\nLevels: '+levels+' · Stars: '+(Number(r.stars)||0)+'\n\nConfirm will save immediately. The player returns at the rank their levels earn.',async()=>{const changes=lbDraft.filter(v=>v.uid!==p.uid).concat([{uid:p.uid,type:'auto'}]);await lbPublish(changes,lbOff)}),'go');
      else btn('Block',()=>{const now=when(Date.now());askAction('Block '+r.name+' from leaderboard?','Player: '+r.name+'\nGame ID: '+id+'\nAction time: '+now+'\nCurrent rank: #'+rank+'\nLevels: '+levels+' · Stars: '+(Number(r.stars)||0)+'\nPower Connect: '+(Number(r.power_levels)||0)+'\nColor Pour: '+(Number(r.color_levels)||0)+'\nUnlock It: '+(Number(r.word_levels)||0)+'\n\nConfirm will save immediately. The player stays off the leaderboard until unblocked.',async()=>{const changes=lbDraft.filter(v=>v.uid!==p.uid).concat([{uid:p.uid,type:'remove'}]);await lbPublish(changes,lbOff)})},'red');
      box.append(c)})};
  fill($('lbList'),x.list,false,'No players on this leaderboard yet.');
  fill($('lbBList'),x.hidden,true,'No blocked leaderboard users.');lbPaint();paintHidden(x.snoozed||[]);filterLbUsers();
}
function filterLbUsers(){[['lbSearch','lbList'],['lbBSearch','lbBList'],['lbHSearch','lbHList']].forEach(([s,l])=>{const q=$(s).value.trim().toLowerCase();$(l).querySelectorAll('[data-lb-search]').forEach(c=>c.hidden=!!q&&!c.dataset.lbSearch.includes(q))})}
$('lbSearch').oninput=$('lbBSearch').oninput=$('lbHSearch').oninput=filterLbUsers;
$('lbShowHidden').onclick=()=>go('lbblock');$('lbBack').onclick=()=>go('board');$('lbHidBtn').onclick=()=>go('lbhidden');$('lbHBack').onclick=()=>go('board');
function lbAsk(off){const title=off?'Turn the leaderboard OFF?':'Turn the leaderboard ON?';const detail=off?'Players will not see the leaderboard. The game will show: “Leaderboard off by the developers right now”. Confirm saves immediately.':'The all-time Top 20 leaderboard will become visible again. Confirm saves immediately.';askAction(title,detail,async()=>{await lbPublish(lbDraft,off)})}
$('lbOn').onclick=()=>lbAsk(false);$('lbOff').onclick=()=>lbAsk(true);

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
['christmas','Christmas','Merry Christmas','Wishing you a season full of warmth, smiles and happy surprises.'],
['republic','Republic Day','Happy Republic Day','Proud to celebrate our Republic. Wishing you a day full of pride, unity and joy!'],
['independence','Independence Day','Happy Independence Day','Celebrate freedom, courage and togetherness. Jai Hind! Enjoy the day and keep playing.'],
['sankranti','Makar Sankranti / Pongal','Happy Makar Sankranti','May the kites of joy fly high and the harvest bring you happiness and success.'],
['shivratri','Maha Shivratri','Happy Maha Shivratri','May Lord Shiva bless you with strength, peace and happiness on this holy night.'],
['ramadan','Ramadan','Ramadan Mubarak','Wishing you a blessed month of peace, prayer and kindness. Ramadan Mubarak!'],
['baisakhi','Baisakhi','Happy Baisakhi','May this harvest festival bring you new hope, prosperity and lots of happy moments.'],
['navratri','Navratri','Happy Navratri','May the nine nights of Navratri fill your life with energy, devotion and joy.'],
['onam','Onam','Happy Onam','Wishing you a colourful Onam full of flowers, feasts and happiness.'],
['gurunanak','Guru Nanak Jayanti','Happy Guru Nanak Jayanti','May the teachings of Guru Nanak Dev Ji bring you peace, light and blessings.'],
['easter','Easter','Happy Easter','Wishing you a joyful Easter filled with new beginnings, love and sweet surprises.']];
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
    c.append(el('b',n.title),el('p',n.msg));if(n.link){const l=el('a',n.link,'linkbox');l.href=n.link;l.target='_blank';l.rel='noopener noreferrer';c.append(el('div','Link','legend'),l)}
    c.append(el('div',n.expires?'Auto deletes '+when(n.expires):'Stays until you delete it','legend'),two);two.append(ed,del);
    ed.onclick=()=>{editing=n.id;$('fest').value=n.fest||'newyear';$('ntitle').value=n.title;$('nmsg').value=n.msg;$('nlink').value=n.link||'';$('nauto').checked=!!n.expires;
      $('nhead').textContent='Edit';$('nsave').textContent='Save changes';$('ncancel').hidden=false;$('nform').scrollIntoView()};
    del.onclick=()=>askAction('Delete this notification?','This item will be removed for everyone.',async()=>{const x=await api({noteDelete:n.id});if(x){notes=x.notes;if(editing===n.id)resetForm();drawNotes();say('Deleted')}});
    box.append(c)})}
$('fest').onchange=fill;$('ncancel').onclick=resetForm;
$('npreview').onclick=()=>{if(window.PMNotice)PMNotice.preview(formData());else say('Preview is still loading')};
$('nform').onsubmit=async e=>{e.preventDefault();const was=editing;if(!await sure(was?'Save changes?':view==='greet'?'Send this greeting to everyone?':'Send this notification to everyone?',$('ntitle').value))return;$('nsave').disabled=true;const x=await api({noteSave:formData()});$('nsave').disabled=false;
  if(x){notes=x.notes;resetForm();drawNotes();say(was?'Saved':'Sent')}};
$('sort').onchange=()=>load();

/* wiring */
function loginPopup(title,text){const shade=document.createElement('div');shade.className='modalShade loginPop';const box=document.createElement('div');box.className='modal';const h=document.createElement('h2'),p=document.createElement('p'),b=document.createElement('button');h.textContent=title;p.textContent=text;b.type='button';b.className='go wide';b.textContent='OK';b.onclick=()=>{shade.remove();$('key').focus()};box.append(h,p,b);shade.append(box);document.body.append(shade);b.focus()}
$('login').onsubmit=async e=>{e.preventDefault();const btn=$('loginBtn');if(btn.disabled)return;key=$('key').value.trim();btn.disabled=true;btn.classList.add('loading');btn.textContent='Signing in…';$('key').disabled=true;
let error='network';try{const x=await(await fetch('/bk/admin',{method:'POST',body:JSON.stringify({key:key,dashboard:true})})).json();if(x.ok){error='';dash=x}else error=x.error||'server'}catch(_){}
btn.disabled=false;btn.classList.remove('loading');btn.textContent='Sign in';$('key').disabled=false;
if(!error){adminLoginAt=Date.now();document.body.classList.remove('loginMode');$('key').value='';$('login').hidden=true;$('app').hidden=false;draw();xLoad();return}
key='';if(error==='denied')loginPopup('Wrong admin key','Please enter the correct admin key and try again.');else if(error==='network')loginPopup('Connection problem','Please check your internet and try again.');else if(error==='server')loginPopup('Server error','Please check the D1 database binding named DB.');else loginPopup('Sign in is closed',error)};

const GATE_CSS=[':host{all:initial}*{margin:0;padding:0;box-sizing:border-box}','.root{position:fixed;inset:0;z-index:999990;background:#050711;color:#fff;font-family:Arial,sans-serif}','.screen{display:none;height:100%;overflow-y:auto;position:relative;flex-direction:column;align-items:center;padding:22px 20px;background:radial-gradient(ellipse at 5% 10%,#35105d,transparent 45%),radial-gradient(ellipse at 95% 40%,#063a73,transparent 48%),#050711}.screen.active{display:flex}','.grid{position:absolute;inset:0;opacity:.12;background-image:linear-gradient(#4773ff 1px,transparent 1px),linear-gradient(90deg,#4773ff 1px,transparent 1px);background-size:38px 38px;pointer-events:none}','.content{width:100%;max-width:430px;position:relative;z-index:2;text-align:center;margin:auto}','.security{color:#ff547b;font-size:10px;letter-spacing:4px;margin-bottom:17px}.fp-title{font-size:32px;font-weight:900}h1 span,h2 span{color:#42baff}.fp-sub{color:#8b9ac3;font-size:11px;letter-spacing:2px;margin-top:10px}','.danger{margin-top:21px;padding:14px;border:1px solid #ff386a88;border-radius:14px;background:linear-gradient(120deg,#35132b99,#17102a99);color:#e8a0b8;font-size:11px;line-height:1.75;text-align:left}.danger strong{display:block;color:#ff547b;font-size:12px;margin-bottom:4px}','.scan-panel{margin-top:19px;padding:15px 14px 14px;border:1px solid #31578b;border-radius:15px;background:linear-gradient(130deg,#0d1635dd,#0a1028ee);position:relative;overflow:hidden}','.scan-panel:before,.card:before{content:"";position:absolute;top:0;left:-100%;width:100%;height:2px;background:linear-gradient(90deg,transparent,#00e8ff,#a66bff,transparent);animation:sweep 3s linear infinite}@keyframes sweep{to{left:100%}}','.row{display:flex;justify-content:space-between;align-items:center;gap:7px}.cap{color:#9aaed0;font-size:9px;letter-spacing:2px}.dot{display:inline-block;width:7px;height:7px;margin-right:7px;background:#53617d;border-radius:50%}.scanning .dot{background:#00f5c8;box-shadow:0 0 10px #00f5c8}','.pct{font-size:24px;font-weight:900;color:#8b9fc7}.scanning .pct{color:#00f5c8}','.track{height:12px;margin-top:13px;background:#080e25;border:1px solid #304875;border-radius:20px;overflow:hidden}.fill{width:0;height:100%;background:linear-gradient(90deg,#285aff,#008bff,#00c9e9,#00f5c8);box-shadow:0 0 15px #00e9c9}','.ticks{display:flex;justify-content:space-between;margin-top:9px}.ticks i{width:3px;height:4px;background:#31466b}.ticks i.on,.seg i.on{background:#00e8d0;box-shadow:0 0 7px #00e8d0}','.small{margin-top:11px;color:#61789e;font-size:8px;letter-spacing:1.5px}.scanning .st{color:#00e8d0}','.fp{width:190px;height:190px;margin:48px auto 18px;border-radius:50%;border:1px solid #536eff77;background:radial-gradient(circle,#17285c,#090e28 72%);display:grid;place-items:center;position:relative;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}','.fp:before{content:"";position:absolute;inset:-10px;border:1px dashed #6484ff77;border-radius:50%;animation:rotate 15s linear infinite}.fp:after{content:"";position:absolute;inset:-18px;border:1px solid #3d69ff35;border-radius:50%}@keyframes rotate{to{transform:rotate(360deg)}}','.fp.scanning{border-color:#00f4cf;box-shadow:0 0 45px #00e9c455,inset 0 0 35px #00e9c422}','svg{width:105px;height:105px;fill:none;stroke:#8096ff;stroke-width:1.5;stroke-linecap:round}.scanning svg{stroke:#00f5c8;filter:drop-shadow(0 0 7px #00f5c8)}','.ring{position:absolute;inset:-6px;border-radius:50%;background:conic-gradient(#00e9c9 var(--p,0%),transparent var(--p,0%));mask:radial-gradient(farthest-side,transparent 96%,#000 98%);-webkit-mask:radial-gradient(farthest-side,transparent 96%,#000 98%)}','.line{position:absolute;width:120px;height:3px;top:30px;opacity:0;background:#00f5c8;box-shadow:0 0 15px #00f5c8}.scanning .line{opacity:1;animation:scan 1s linear infinite}@keyframes scan{to{top:155px}}','.label{position:absolute;bottom:21px;width:100%;color:#00e9c9;font-size:10px;letter-spacing:2px;font-weight:700}.msg{font-size:11px;color:#9daed1;min-height:20px}','.splash{width:100%;max-width:420px;position:relative;text-align:center;margin:auto;animation:enter .8s ease}@keyframes enter{from{opacity:0;transform:translateY(25px) scale(.95)}}','.logo{width:125px;height:125px;margin:auto;position:relative;display:grid;place-items:center;font:italic 900 76px Arial;color:#00e8d0;text-shadow:0 0 25px #00e8d088}','.logo:before,.logo:after{content:"";position:absolute;inset:5px;border:1px solid #00d9d0;border-radius:35px;transform:rotate(45deg);animation:spin 12s linear infinite}.logo:after{inset:-10px;border:1px dashed #4779ff88;border-radius:42px;animation:spin 18s linear infinite reverse}@keyframes spin{to{transform:rotate(405deg)}}','.stitle{font-size:39px;letter-spacing:3px;margin-top:45px}.ssub{font-size:10px;letter-spacing:4px;color:#8d9bc3;margin-top:16px}','.proc{margin-top:70px;text-align:left}.head{font-size:10px;letter-spacing:2px;color:#8b9fc7;margin-bottom:17px}.head span+span,.teal{color:#00e8d0}.proc .track{border-radius:3px;margin:0}.seg{display:flex;gap:5px;margin-top:10px}.seg i{flex:1;height:3px;background:#263759}.bot{margin-top:15px;color:#667da9;font-size:9px;letter-spacing:2px}','.footer{font-size:10px;letter-spacing:5px;color:#8a9ab9}.footer span{color:#00e8d0}','.card{margin:auto;width:100%;max-width:430px;flex-shrink:0;padding:32px 23px 28px;border-radius:23px;background:rgba(17,19,62,.9);border:1px solid #6464b7;position:relative;overflow:hidden;box-shadow:0 20px 70px #0008;animation:cin .9s cubic-bezier(.2,.8,.2,1)}@keyframes cin{from{opacity:0;transform:translateY(60px) scale(.94)}}','.title{justify-content:center;gap:11px;margin-bottom:40px}.icon{width:36px;height:36px;border:1px solid #438bff;border-radius:11px;display:grid;place-items:center;color:#00e8d0;font-size:20px}h2{font-size:25px}','label{display:block;color:#c0c7e8;font-size:13px;margin-bottom:12px}input{width:100%;height:59px;border:1.5px solid #7767ef;border-radius:16px;background:#101345;color:#fff;padding:0 17px;font-size:16px;outline:0}input:focus{border-color:#00d9ed;box-shadow:0 0 20px #268fff35}','.warn{display:flex;gap:11px;margin:23px 0;padding:16px 13px;border:1px solid #ff386a;border-radius:15px;background:linear-gradient(120deg,#42152e,#211438);color:#e8a0b8;font-size:11px;line-height:1.8}.warn b{width:30px;height:30px;flex-shrink:0;border-radius:9px;background:#ff244022;color:#ff547a;display:grid;place-items:center}.warn strong{display:block;color:#ff577c;font-size:12px;margin-bottom:5px}','button.signin{display:flex;justify-content:center;align-items:center;gap:10px;margin:auto;width:80%;height:59px;border:1px solid #6fbdff55;border-radius:17px;color:#fff;font-size:16px;font-weight:700;letter-spacing:1px;background:linear-gradient(110deg,#285aff,#087eea,#00c6d9,#6047ff);background-size:300% 100%;animation:grad 5s ease infinite;cursor:pointer;position:relative;overflow:hidden;box-shadow:0 8px 30px #167bff45}@keyframes grad{50%{background-position:100%}}','.signin:before{content:"";position:absolute;left:-60%;top:-50%;width:30%;height:200%;background:#ffffff55;transform:rotate(25deg);animation:light 3s linear infinite}@keyframes light{to{left:150%}}.signin:active{transform:scale(.95)}','.spinner{width:19px;height:19px;border:2px solid #ffffff55;border-top-color:#fff;border-radius:50%;display:none;animation:rotate .7s linear infinite}.loading .spinner{display:block}','.card.verifying{border-color:#00dfff;box-shadow:0 0 40px #00dfff40}.card.denied{border-color:#ff315f;animation:denied .45s}@keyframes denied{25%{transform:translateX(-7px)}75%{transform:translateX(7px)}}','.err{min-height:20px;margin-top:15px;font-size:11px;text-align:center;color:#8cbded}','@media(max-height:740px){.screen{padding:12px 20px}.security{margin-bottom:10px}.danger{margin-top:15px;padding:11px}.scan-panel{margin-top:12px;padding:11px}.fp{margin:35px auto 15px;width:170px;height:170px}.fp-title{font-size:29px}}','@media(max-width:380px){.fp-title{font-size:28px}.card{padding:27px 18px}.stitle{font-size:32px}}'].join(String.fromCharCode(10));
const GATE_HTML=['<div class="root">','<section class="screen active" id="s1"><div class="grid"></div><div class="content"><div class="security">⚠ RESTRICTED SECURITY ZONE</div><h1 class="fp-title">IDENTITY <span>SCAN</span></h1><p class="fp-sub">GAME ADMIN / ACCESS CONTROL</p>','<div class="danger"><strong>⚠ CYBER SECURITY WARNING</strong>Do not access unknown or unauthorized systems. Your device or network information may be exposed. Unauthorized access attempts may be recorded and may lead to legal action.</div>','<div class="scan-panel" id="panel"><div class="row"><div class="cap"><span class="dot"></span>BIOMETRIC SCAN PROCESS</div><div class="pct" id="pct">00%</div></div><div class="track"><div class="fill" id="fill"></div></div><div class="ticks" id="ticks"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="row small"><span class="st" id="st">WAITING FOR TOUCH</span><span>SECURE CORE</span></div></div>','<button type="button" class="fp" id="fp"><div class="ring" id="ring"></div><svg viewBox="0 0 100 100"><path d="M50 12C25 12 12 30 12 53"/><path d="M50 20C30 20 20 35 20 54"/><path d="M50 28C35 28 28 39 28 56"/><path d="M50 36C40 36 36 44 36 57"/><path d="M50 12C75 12 88 30 88 53"/><path d="M50 20C70 20 80 35 80 54"/><path d="M50 28C65 28 72 39 72 56"/><path d="M50 36C60 36 64 44 64 57"/><path d="M12 58C12 78 25 91 40 94"/><path d="M20 59C20 76 30 86 43 90"/><path d="M80 59C80 76 70 86 57 90"/><path d="M88 58C88 78 75 91 60 94"/><path d="M44 48C40 68 46 83 50 94"/><path d="M56 48C60 68 54 83 50 94"/></svg><div class="line"></div><div class="label" id="lab">TOUCH &amp; HOLD</div></button><div class="msg" id="msg">Hold your finger on the fingerprint for 5 seconds.</div></div></section>','<section class="screen" id="s2"><div class="grid"></div><div class="splash"><div class="logo">S</div><h1 class="stitle">GAME <span>ADMIN</span></h1><p class="ssub">COMMAND &amp; CONTROL CENTER</p><div class="proc"><div class="row head"><span id="pt"></span><span id="pp">00%</span></div><div class="track"><div class="fill" id="cf"></div></div><div class="seg" id="seg"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="row bot"><span class="teal" id="ps"></span><span>SECURE / SYS</span></div></div></div><div class="footer">POWERED BY <span>SAMIR</span></div></section>','<section class="screen" id="s3"><div class="grid"></div><div class="card" id="card"><div class="row title"><div class="icon">⌘</div><h2>GAME <span>ADMIN</span></h2></div><form id="form"><label for="k">Admin key</label><input id="k" type="password" placeholder="Enter your admin key" autocomplete="current-password" required>','<div class="warn"><b>⚠</b><div><strong>UNAUTHORIZED ACCESS PROHIBITED</strong>This is a private administrator area. If you are not the authorized admin, do not attempt to access this panel. Your network/device information and access attempts may be logged. Unauthorized access may lead to legal action. Proceed with caution.</div></div>','<button class="signin" id="go" type="submit"><span id="bt">SIGN IN</span><span class="spinner"></span></button><div class="err" id="err"></div></form></div></section></div>'].join('');
// entry gate: identity scan, splash, sign in. Shadow DOM keeps its styles apart from the dashboard.
(function(){
const host=el('div');document.body.append(host);const R=host.attachShadow({mode:'open'});
R.innerHTML='<style>'+GATE_CSS+'</style>'+GATE_HTML;
const q=id=>R.getElementById(id),pad=v=>String(v).padStart(2,'0')+'%';
const show=id=>R.querySelectorAll('.screen').forEach(s=>s.classList.toggle('active',s.id===id));
const light=(id,p)=>[...q(id).children].forEach((t,i,a)=>t.classList.toggle('on',i<Math.ceil(p*a.length)));
let holding=false,done=false,start=0,frame=0;
const set=p=>{q('fill').style.width=p*100+'%';q('pct').textContent=pad(Math.floor(p*100));q('ring').style.setProperty('--p',p*100+'%');light('ticks',p);q('lab').textContent=p>=1?'VERIFIED ✓':pad(Math.floor(p*100))};
const scanning=on=>{q('fp').classList.toggle('scanning',on);q('panel').classList.toggle('scanning',on)};
const cancel=()=>{if(!holding)return;holding=false;cancelAnimationFrame(frame);scanning(false);set(0);q('st').textContent='SCAN CANCELLED';q('msg').textContent='Scan cancelled. Keep your finger on the fingerprint.'};
const tick=()=>{if(!holding)return;const p=Math.min((performance.now()-start)/5000,1);set(p);if(p<1){frame=requestAnimationFrame(tick);return}
  holding=false;done=true;scanning(false);q('st').textContent='IDENTITY VERIFIED';q('msg').textContent='Scan completed successfully.';setTimeout(splash,900)};
// only a touch on the fingerprint drawing counts, not the rest of the circle
const onPrint=e=>{const r=R.querySelector('svg').getBoundingClientRect();return Math.hypot(e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)<=r.width/2};
q('fp').onpointermove=e=>{if(holding&&!onPrint(e))cancel()};
q('fp').onpointerdown=e=>{if(done||holding||!onPrint(e)||(e.pointerType==='mouse'&&e.button!==0))return;e.preventDefault();holding=true;start=performance.now();try{q('fp').setPointerCapture(e.pointerId)}catch(_){}
  scanning(true);q('st').textContent='SCANNING IN PROGRESS';q('msg').textContent='Keep holding. Do not release your finger.';tick()};
q('fp').oncontextmenu=e=>e.preventDefault();
['pointerup','pointercancel','blur'].forEach(n=>window.addEventListener(n,cancel));
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()});
function splash(){show('s2');const t0=performance.now();
  const L=[['SYSTEM INITIALIZATION','ESTABLISHING SECURE CORE'],['LOADING MODULES','SCANNING COMPONENTS'],['VERIFYING SYSTEM','CHECKING DATA INTEGRITY'],['SECURING INTERFACE','FINALIZING CONTROL SYSTEM'],['SYSTEM READY','ACCESS INTERFACE PREPARED']];
  const up=()=>{const p=Math.min((performance.now()-t0)/4000,1),v=Math.floor(p*100),c=L[Math.floor(v/25)];q('cf').style.width=v+'%';q('pp').textContent=pad(v);q('pt').textContent=c[0];q('ps').textContent=c[1];light('seg',p);
    if(p<1)requestAnimationFrame(up);else setTimeout(()=>show('s3'),300)};up()}
q('form').onsubmit=async e=>{e.preventDefault();const btn=q('go'),card=q('card'),err=q('err');if(btn.disabled)return;key=q('k').value.trim();
  btn.disabled=true;btn.classList.add('loading');card.classList.remove('denied');card.classList.add('verifying');q('bt').textContent='SIGNING IN';err.style.color='#8cbded';err.textContent='VERIFYING ADMIN CREDENTIALS...';
  let error='network';try{const x=await(await fetch('/bk/admin',{method:'POST',body:JSON.stringify({key:key,dashboard:true})})).json();if(x.ok){error='';dash=x}else error=x.error||'server'}catch(_){}
  btn.disabled=false;btn.classList.remove('loading');card.classList.remove('verifying');q('bt').textContent='SIGN IN';
  if(!error){adminLoginAt=Date.now();document.body.classList.remove('loginMode');q('k').value='';$('login').hidden=true;$('app').hidden=false;host.remove();draw();xLoad();return}
  key='';card.classList.add('denied');err.style.color='#ff6687';
  err.textContent=error==='denied'?'Wrong admin key. Please try again.':error==='network'?'Connection problem. Check your internet.':error==='server'?'Server error. Check the D1 binding named DB.':error};
})();

/* advanced tools */
Object.assign(TITLES,XT);
let X=null;const picked=new Set();
const goBase=go;go=function(v){goBase(v);if(XT[v]){picked.clear();if(X)xDraw();if(!X||Date.now()-xAt>60000)xLoad()}};
let xAt=0;
async function xLoad(a){const clr=X&&X.clearHide&&a&&a.act==='pagelock';const x=await api({sec:a||{}});if(x&&clr)await api({sec:{act:'set',k:'x_hide',v:''}});if(x){X=x;xAt=Date.now();if(XT[view])xDraw()}return x}
function xBtn(t,c,fn){const b=el('button',t,c);b.type='button';b.onclick=fn;return b}
// one flow for every dated list: 7 / 30 / 90 / 364 days, latest first, 100 at a time
function xRange(box,all,key,item,text){const bar=el('div',undefined,'dbar'),out=el('div'),q=text?el('input'):null;
  const day=t=>{const d=new Date(t);d.setHours(0,0,0,0);return d.getTime()},val=t=>{const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
  let from=day(Date.now()),to=from,list=[];
  const btn=(t,f)=>{const b=el('button',t);b.type='button';b.onclick=f;bar.append(b);return b},date=()=>{const i=el('input');i.type='date';bar.append(i);return i};
  const set=(f,t)=>{from=Math.min(f,t);to=Math.max(f,t);show()},move=n=>{const d=new Date(from);d.setDate(d.getDate()+n);set(d.getTime(),d.getTime())};
  btn('‹ Back',()=>move(-1));const d1=date(),d2=date(),next=btn('Next ›',()=>move(1));
  btn('Today',()=>set(day(Date.now()),day(Date.now())));[7,30].forEach(n=>btn(n+' days',()=>set(day(Date.now()-(n-1)*864e5),day(Date.now()))));btn('All',()=>set(0,day(Date.now())));
  d1.onchange=()=>{if(d1.value){const t=day(d1.value+'T12:00');set(t,from===to?t:to)}};d2.onchange=()=>{if(d2.value)set(from,day(d2.value+'T12:00'))};
  const show=()=>{out.textContent='';const now=day(Date.now());[...bar.querySelectorAll('button')].forEach(b=>{const t=b.textContent,n=parseInt(t);b.classList.toggle('selected',t==='All'?from===0:to===now&&(t==='Today'?from===now:n>0&&from===day(Date.now()-(n-1)*864e5)))});d1.value=val(from);d2.value=val(to);next.disabled=to>=day(Date.now());const s=q?q.value.toLowerCase():'',end=new Date(to);end.setHours(23,59,59,999);
    list=all.filter(r=>r[key]>=from&&r[key]<=end.getTime()&&(!s||text(r).toLowerCase().includes(s))).sort((a,b)=>b[key]-a[key]);
    out.append(el('p',list.length?list.length+' records · latest first':'No records on these dates'));const inner=el('div');out.append(inner);list.forEach(r=>item(inner,r));pageIt(inner)};
  box.append(bar);if(q){q.type='search';q.placeholder='Search';q.oninput=show;box.append(q)}box.append(out);show();return()=>list}
const NL=String.fromCharCode(10),full=t=>t?new Date(t).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}):'Not saved';
document.head.append(el('style','.pl input{width:100%;margin:5px 0;box-sizing:border-box}.pl .r{display:flex;gap:8px;align-items:center;margin:8px 0}.pl .r>*{flex:1;white-space:nowrap}.pl .c{border:1px solid #7c6cff66;border-left:5px solid #ffb938;border-radius:14px;padding:12px;margin:10px 0;background:#1b1752;white-space:pre-line;line-height:1.55;overflow-wrap:anywhere}.pgx{position:fixed;inset:0;z-index:15;overflow:auto;background:#0b0a33;padding:16px}.busy{position:fixed;inset:0;z-index:999999;background:#000b;display:flex;align-items:center;justify-content:center;font:800 22px sans-serif;color:#fff}.dbar{flex-wrap:wrap}.dbar button{white-space:nowrap}'));
function pagedList(box,items,text,at,card){
  const w=el('div',undefined,'pl'),q=el('input'),dr=el('div',undefined,'r'),a=el('input'),b=el('input'),out=el('div');let page=0;
  q.type='search';q.placeholder='Search name, ID or text';a.type=b.type='date';a.title='From date';b.title='To date';dr.append(a,b);w.append(q,dr,out);box.append(w);
  const draw=()=>{const s=q.value.trim().toLowerCase(),f=a.value?new Date(a.value+'T00:00').getTime():0,t=b.value?new Date(b.value+'T23:59:59').getTime():Infinity;
    const l=items.filter(x=>at(x)>=f&&at(x)<=t&&text(x).toLowerCase().includes(s)),n=Math.max(1,Math.ceil(l.length/5));page=Math.min(page,n-1);out.textContent='';
    l.slice(page*5,page*5+5).forEach(x=>{const c=el('div',undefined,'c');card(c,x);out.append(c)});if(!l.length)out.append(el('div','No records found','c'));
    const r=el('div',undefined,'r'),back=xBtn('‹ Back','',()=>{page--;draw()}),next=xBtn('Next ›','',()=>{page++;draw()});back.disabled=!page;next.disabled=page>=n-1;r.append(back,el('span',(page+1)+' / '+n+' ('+l.length+')'),next);out.append(r)};
  q.oninput=a.onchange=b.onchange=()=>{page=0;draw()};draw()}
const acc=p=>['Name: '+p.name,'Player ID (UID): '+gid(p.uid),'Created: '+full(p.first_seen),'Last used: '+full(p.last_seen),'Coins: '+p.coins,'Status: '+(p.blocked?'BLOCKED':'Open')].join(NL);
async function dupPage(del){
  const x=await api(del?{dup:'delete',uid:del}:{dup:'list'});if(!x)return;
  const old=document.querySelector('.pgx');if(old)old.remove();const s=el('div',undefined,'pgx');
  s.append(xBtn('‹ Close','wide',()=>s.remove()),el('h2','👥 Duplicate accounts ('+x.items.length+')'),el('p','Two accounts on one phone. The old one is listed after 1 day without use and moves to the Bin after 30 days.'));
  pagedList(s,x.items,d=>[d.old.name,gid(d.old.uid),d.now.name,gid(d.now.uid)].join(' '),d=>d.old.last_seen,(c,d)=>{
    c.append(el('b','🏷️ DUPLICATE'),el('div',NL+'OLD ACCOUNT'+NL+acc(d.old)+NL+NL+'NEW ACCOUNT'+NL+acc(d.now)+NL+NL+'Auto delete: '+(d.old.blocked?'Off (blocked)':full(d.old.last_seen+3*86400000))),
      xBtn('🗑 Delete old account','wide red',()=>dupPage(d.old.uid)))});
  document.body.append(s)}
$('menu').append(Object.assign(xBtn('👥 Duplicate Accounts','',()=>{menu(false);dupPage()}),{id:'dupBtn'}));
// Active settings: 5 per page. Clear only hides a row on this screen, the setting stays on.
let xsPage=0;
function xSettings(box,on){
  const c=el('div',undefined,'card xs'),key=e=>e[0]+'='+e[1];box.append(c);
  const gone=()=>{try{return JSON.parse(localStorage.getItem('xs_gone'))||[]}catch(_){return[]}},keep=a=>{try{localStorage.setItem('xs_gone',JSON.stringify(a))}catch(_){}};
  let hidden=gone();
  const nice=v=>String(v).replace(/1[6-9][0-9]{11}/g,t=>new Date(+t).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})).split('|').filter(Boolean).join(' | ');
  const draw=()=>{c.textContent='';const l=on.filter(e=>!hidden.includes(key(e))),n=Math.max(1,Math.ceil(l.length/5));xsPage=Math.min(Math.max(0,xsPage),n-1);
    c.append(el('b','⚙️ Active settings ('+l.length+')'));
    l.slice(xsPage*5,xsPage*5+5).forEach(e=>{const r=el('div',undefined,'xsr'),t=el('div');let v=nice(e[1]);
      if(e[0]==='top10'){try{v=JSON.parse(e[1]).list.length+' players saved'}catch(_){}}
      t.append(el('small',e[0].replace('x_','')),el('div',v));
      const d=xBtn('🗑','xsd',()=>{hidden.push(key(e));keep(hidden);draw()});d.title='Clear from screen';r.append(t,d);c.append(r)});
    if(!l.length)c.append(el('p','Screen is clear'));
    const nav=el('div',undefined,'xsn'),back=xBtn('‹ Back','',()=>{xsPage--;draw()}),next=xBtn('Next ›','',()=>{xsPage++;draw()});
    back.disabled=!xsPage;next.disabled=xsPage>=n-1;nav.append(back,el('span',(xsPage+1)+' / '+n),next);c.append(nav);
    if(l.length<on.length)c.append(xBtn('↺ Show cleared ('+(on.length-l.length)+')','wide',()=>{hidden=[];keep(hidden);draw()}))};
  draw()}
document.head.append(el('style','.xs .xsr{display:flex;gap:10px;align-items:center;margin-top:8px;padding:10px 12px;border-radius:12px;background:#0b0a33;border-left:4px solid #ffb938}.xs .xsr>div{flex:1;min-width:0;overflow-wrap:anywhere}.xs small{display:block;color:#8ff0ff;font-weight:700}.xs .xsd{flex:none;width:44px;height:44px;padding:0}.xsn{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:12px}.xsn button{width:38%}.dbar{display:grid!important;grid-template-columns:repeat(12,minmax(0,1fr));gap:8px}.dbar>*{grid-column:span 3;order:2;width:100%!important;min-width:0!important;min-height:44px;margin:0!important;padding:8px 4px!important}.dbar input{grid-column:span 6;order:0}.dbar button:nth-child(1),.dbar button:nth-child(4){grid-column:span 6;order:1}'));
function xCard(box,title,lines){const c=el('div',undefined,'card');c.append(el('b',title));(lines||[]).forEach(l=>c.append(el('div',l,'legend')));box.append(c);return c}
function xAsk(t,a){askAction(t,describe(a),async()=>{if(await xLoad(a))say('Done')})}
// every long list: 5 per page, the search looks at the whole list and matches get a bright border
function pageIt(list,q){if(list.dataset.paged)return;list.dataset.paged=1;let p=0;const bar=el('div'),prev=el('button','← Back'),next=el('button','Next →'),info=el('span');
  bar.style.cssText='display:flex;justify-content:space-between;align-items:center;gap:8px;margin:8px 0';prev.type=next.type='button';prev.className=next.className='wide go';prev.style.width=next.style.width='38%';bar.append(prev,info,next);
  const paint=()=>{const items=[...list.children],n=Math.max(1,Math.ceil(items.length/5)),server=list.id==='list'&&!$('more').hidden;p=Math.min(Math.max(0,p),n-1);
    items.forEach((c,i)=>{c.style.display=i>=p*5&&i<p*5+5?'':'none';c.style.outline=q&&q.value.trim()&&c.tagName!=='P'?'2px solid #ffd23f':''});
    info.textContent=(p+1)+' / '+n+(server?'+':'');prev.disabled=!p;next.disabled=p>=n-1&&!server;prev.style.opacity=prev.disabled?.4:1;next.style.opacity=next.disabled?.4:1;bar.style.display=items.length||server?'flex':'none'};
  prev.onclick=()=>{p--;paint()};next.onclick=()=>{if((p+1)*5>=list.children.length&&list.id==='list'&&!$('more').hidden)$('more').click();p++;paint()};
  if(q)q.addEventListener('input',()=>{p=0;paint()});
  new MutationObserver(()=>{if(list.id==='list'&&list.children.length<=5)p=0;if(list.children.length)paint()}).observe(list,{childList:true});list.after(bar);if(list.id==='list'){$('more').style.opacity=0;$('more').style.pointerEvents='none'}paint()}
function xPick(box,mark){const q=el('input'),list=el('div');q.type='search';q.placeholder='Search name or Game ID';
  const paint=()=>{list.textContent='';const s=q.value.toLowerCase();X.players.filter(p=>(p.name+' '+gid(p.uid)).toLowerCase().includes(s)).sort((a,b)=>new Date(b.first_seen||0)-new Date(a.first_seen||0)).forEach(p=>{
    const on=picked.has(p.uid);list.append(xBtn((on?'✅ ':'⬜ ')+p.name+' · '+gid(p.uid)+(p.blocked?' · blocked':'')+(mark?mark(p):''),'wide'+(on?' go sel':''),()=>{on?picked.delete(p.uid):picked.add(p.uid);paint()}))})};
  const all=xBtn('Select all / none','wide',()=>{const n=picked.size<X.players.length;picked.clear();if(n)X.players.forEach(p=>picked.add(p.uid));paint()});
  q.oninput=paint;box.append(q,all,list);paint();pageIt(list,q)}
const form={};
const XF={streak:['Play the set minutes each day to count a day. Completing all days gives a reward box.',[['skmin','Minutes per day (empty = 20)','number'],['skdays','Days for reward box (empty = 7)','number'],['skhint','Hints in box (empty = 5)','number'],['skoff','Type off to hide streak','text']]],challenge:['Daily Challenge: one level per day, same for all players.',[['dcgame','Game: power, color or laser (empty = auto)','text'],['dclevel','Level 1 to 500 (empty = auto). Only for today','number'],['dchint','Bonus hints (1 to 5)','number'],['dcoff','Type off to hide the challenge','text']]],limit:['Fixed for every player: after 2 hours of play in a day a health popup appears. The player closes it and keeps playing. The game is never closed by it.',[]],night:['Game closes between these hours (player phone time, 0 to 23).',[['ndfrom','From date (empty = from now)','date'],['ndto','To date (empty = no end)','date'],['nfrom','From hour (0 to 23)','number'],['nto','To hour (0 to 23)','number'],['noff','Night lock switch','text']]],
theme:['Tints the game with one colour.',[['theme','Colour','text']]],party:['Emoji rain when the game opens, for example 🎉',[['party','Emoji','text']]],update:['Popup shown once to every player.',[['umsg','Message','area'],['ulink','Link (https)','url']]],
rules:['Players must accept these rules once.',[['rules','Rules','area']]],count:['Countdown shown on the home screen.',[['ctitle','Event name','text'],['cat','Event time','datetime-local']]],hide:['Page names to hide, for example: leaderboard, ranks, about',[['hide','Pages','text']]],
poll:['Ask a Yes or No question.',[['poll','Question','text']]],feedback:['Type your question. Players see it when they tap Feedback (one answer per player per day).',[['feedback','Feedback question','text']]]};
const ICN='🦊 🐼 🐯 🦁 🐸 🐵 🐨 🦄 🐺 🦅 🐙 🦖 🤖 👽 🐉 🔥 ⚡ 💎 👑 🏆 🐰 🐻 🐷 🐔 🐧 🦉 🐝 🦋 🐢 🐬 🚀 🎮 🎸 ⚽ 🌈 🦚 🐲 🧙 🥷 🦸 🔱 🏰 🪐 ☄️ 🌋 🦂 🐊 🦈 💠 🎖️ 🦓 🦒 🐘 🦘 🦩 🦜 🐳 🎯 🛸 🌟 🧞 🧛 🧜 🧚 🦹 👸 🤴 🎅 🛡️ ⚔️ 🏹 🔮 🌠 💫 🌌 🐅 🐆 🦬 🦏 🥇 🖼️Logo1 🖼️Logo2 🖼️Logo3 🖼️Logo4 🖼️Logo5 🖼️Logo6 🖼️Logo7 👑Crown 👑Star 👑Bolt 👑Diamond 👑Flame 👑Shield 👑Sword 👑Heart 👑Moon 👑Trophy 🐉DragonKing 🦅SkyEagle 🦁LionKing 🐺AlphaWolf 🐯TigerLord 🔱Trident ☀️SunGod ❄️FrostKing 🌪️Storm ☄️Comet 🪐Saturn 🔮Oracle 🦄Unicorn 🐍Serpent 🦂Scorpion 🚀Rocket ⚜️Royal 🌹Rose 🎯Sniper ♟️Master 🐅RoyalTiger 🐲GoldDragon 🦚Peacock 🦈Megalodon 🏰Kingdom 💠Sapphire 🌌Galaxy 🥷Shinobi 🧿Guardian 🔥Inferno'.split(' ').concat(["🐶", "🐱", "🐭", "🐹", "🐮", "🐴", "🦔", "🦦", "🦥", "🦀", "🐠", "🐞", "🍕", "🍔", "🍩", "🍓", "🍉", "🍭", "🏀", "🏏", "🎧", "🎨", "🌻", "🍀"]).concat(["🖼️Planet","🖼️Lotus","🖼️Butterfly","🖼️Hourglass","🖼️Gamepad","🖼️Infinity","🖼️Astronaut","🖼️Diamond","🖼️Night Racer","🖼️Trident","🖼️Black Rose","🖼️Samurai","🖼️Kitsune","🖼️Ninja","🖼️Frost Skull","🖼️Hooded","🖼️Koi","🖼️Wolf","🖼️Spirit Dragon","🖼️White Tiger","🖼️Sky Phoenix","🖼️Fire Phoenix","🖼️Ice Dragon","🖼️Lion King","🖼️Golden Crown","🖼️Prism Gem", "🖼️Nova Star", "🖼️Royal Sigil", "🖼️Eclipse Moon", "🖼️Storm Bolt"]);
const FNT='Lobster|Pacifico|Bangers|Orbitron|Press Start 2P|Creepster|Righteous|Permanent Marker|Dancing Script|Audiowide|Bungee|Monoton|Fredoka|Cinzel|Satisfy|Russo One|Luckiest Guy|Caveat|Black Ops One|Great Vibes|Kaushan Script|Sigmar One|Shadows Into Light|Bungee Shade|Courgette|Faster One|Rubik Glitch|Indie Flower|Chewy|Shrikhand|Abril Fatface|Alfa Slab One|Bebas Neue|Berkshire Swash|Bowlby One|Bungee Inline|Cinzel Decorative|Fascinate Inline|Fredericka the Great|Lily Script One|Merienda|Nosifer|Ultra|Yellowtail|Sriracha|Rye|Metal Mania|Pirata One|UnifrakturMaguntia|Almendra Display|Gravitas One|Limelight|Monsieur La Doulaise|Megrim|Ewert|Akronim|Rubik Beastly|Nabla|Honk|Kablammo|Tourney|Vast Shadow|Diplomata SC|Jacques Francois Shadow|Butcherman|Eater|Frijole|New Rocker|MedievalSharp|Uncial Antiqua|Bungee Spice|Rubik Vinyl|Rubik Puddles|Rubik Iso|Rubik Moonrocks|Rubik Gemstones|Foldit|Climate Crisis|Rampart One|Train One|Reggae One|Stick|Yatra One|Modak|Plaster|Codystar|Vampiro One|Jolly Lodger|Trade Winds|Sancreek|Comfortaa|Patrick Hand|Amatic SC|Sacramento|Kalam|Gochi Hand|Boogaloo|Fugaz One|Bubblegum Sans|Special Elite|Allura|Rubik Mono One|Teko|Tilt Neon|Bungee Outline'.split('|').concat(["White Brush","Heart Script","Olive Grace","Crown Signature","Neon Signature","Blue Flame","Bubble Spark","Pixel Love","Turbo Silver","Speed Purple","Orbit Star","Racer Stripes","Glitch Strike","Neon Grid","Brush King","Silver Gothic","Rose Gothic","Sword Gold","Golden Gothic","Golden Wings","Platinum Edge", "Aurora Chrome", "Imperial Gold", "Rose Couture", "Plasma Core"]);
const FRM='Neon,Rose,Emerald,Violet,Sunset,Ice,Ruby,Gold,Galaxy,Royal,Mint,Coral,Sky,Lime,Berry,Ocean,Peach,Plum,Steel,Candy,Inferno,Aurora,Phoenix,Thunder,Sakura,Cosmos,Dragon,Diamond,Legend,Shadow,Emperor,Titan,Nova,Eclipse,Mythic,Celestial,Immortal,Zeus,Supreme,Infinity,Crimson,Jade,Amber,Indigo,Magma,Glacier,Toxic,Bubblegum,Silver,Solar,Obsidian,Sunfire,Glacier,Crimson King,Emperor,Nebula,Titan,Bloodmoon,Celestial,Venom,Mythic,Sovereign,Eclipse,Immortal,Infinity,Royal Flame,Diamond Halo,Golden Throne,Dark Matter,Phoenix Fire,Ice Monarch,Emerald King,Ruby Empress,Galaxy Lord,Supreme,Cosmic King,Lava Crown,Ocean God,Neon Dragon,Rainbow Halo,Black Gold,Pink Galaxy,Frozen Throne,Thunder God,Toxic Empire,Sun Emperor,Aurora Lord,Blood Ruby,Platinum Star,Ultimate Legend,God of Gold,Dragon Emperor,Galaxy Throne,Diamond Crown,Phoenix Wings,Royal Sapphire,Emerald Crown,Crimson Empire,Aurora Crown,Ice Dragon,Shadow King,Solar Flare,Neon Emperor,Moon Goddess,Volcano Lord,Celestial Gold,Mystic Amethyst,Thunder Crown,Rainbow God,Supreme Infinity,Marigold,Lagoon,Cherry,Pistachio,Lavender,Tangerine,Denim,Cocoa,Northern Lights,Koi Pond,Mango Splash,Starry Sea,Cotton Cloud,Forest Spirit,Twin Flame'.split(',').concat(["Sakura Ring","Violet Bloom","Bamboo Gold","Kitty Glow","Star Wish","Moon Cloud","Cyber Loop","Tech Pulse","Orbit Spark","Twin Planets","Frost Blade","Rose Thorn","Night Thorn","Crimson Blade","Inferno Ring","Blue Flame","Angel Wings","Dragon Coil","Star Laurel","Crystal Throne","Black Gold Crest","Golden Halo","King Laurel","Amethyst Crown","Seraph Crown","Aurora Halo", "Obsidian Crown", "Prism Orbit", "Solar Regalia", "Frost Diadem"]);
const FRC='#22d3ee,#fb7185,#34d399,#a78bfa,#fb923c,#e0f2fe,#ef4444,#fbbf24,#e879f9,#fde047,#6ee7b7,#ff7f6e,#38bdf8,#a3e635,#db2777,#0ea5e9,#fdba74,#9333ea,#94a3b8,#f9a8d4,#ff3b00,#00ffc6,#ff9500,#ffee00,#ff77c8,#7c3aed,#ff1744,#b9f2ff,#ffd700,#8b5cf6,#ff0080,#00e5ff,#76ff03,#d500f9,#ff6d00,#18ffff,#ffff00,#2979ff,#ff1744,#ffffff'.split(',');
async function playerCoins(uid){
  if(!await xLoad({act:'none'}))return;if(!cur||cur.uid!==uid)return;
  let card=$('coinCtl');if(!card){card=el('div',undefined,'card');card.id='coinCtl';$('v-one').append(card)}card.textContent='';
  const bal=(X.coinBal.find(r=>r.uid===uid)||{}).bal||0,k=X.rblock.find(r=>r.uid===uid)||{},pm=X.rperm.find(r=>r.uid===uid)||{},now=Date.now();
  const act=(t,a,red)=>xBtn(t,'wide '+(red?'red':'go'),()=>askAction(t+'?','Please confirm.',async()=>{if(await xLoad(Object.assign({act:'coins',uids:[uid]},a))){say('Done');playerCoins(uid)}}));
  card.append(el('b','Coins, Redeem & Shop Control'),el('h3','🪙 '+bal+' coins'));const amt=el('input');amt.type='number';amt.placeholder='Coins';card.append(amt);
  [['Add coins',1],['Cut coins',-1]].forEach(([t,s])=>card.append(xBtn(t,'wide '+(s<0?'red':'go'),()=>{const v=Math.abs(parseInt(amt.value,10));if(!v)return say('Enter coins');askAction(t+': '+v+'?','Please confirm.',async()=>{if(await xLoad({act:'coins',op:'give',amt:s*v,uids:[uid]})){say('Done');playerCoins(uid)}})})));
  card.append(act('Allow generate now',{op:'allowgen'}),k.gen>now?act('Unblock generate',{op:'block',kind:'gen',on:false}):act('Block generate · 60 days',{op:'block',kind:'gen',on:true},1),
    act('Allow redeem now',{op:'allowred'}),k.red>now?act('Unblock redeem',{op:'block',kind:'red',on:false}):act('Block redeem · 60 days',{op:'block',kind:'red',on:true},1),
    k.shop?act('Turn shop ON for player',{op:'block',kind:'shop',on:false}):act('Turn shop OFF for player',{op:'block',kind:'shop',on:true},1));
  const gr=el('div');gr.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0';[...card.children].filter(c=>c.tagName==='BUTTON').forEach(b=>{b.style.margin='0';gr.append(b)});card.append(gr);
  coinLines(uid).slice(0,3).forEach(l=>card.append(el('div',l,'legend')));
  const dt=el('div');[['Generate details','maker','made'],['Redeem details','user','used_at']].forEach(([t,who,key])=>card.append(xBtn(t,'wide',()=>{dt.textContent='';const rows=X.pcodes.filter(r=>r[who]===uid),full=r=>[r.code,r.amt+' coins','Made by '+(r.mn||gid(r.maker))+' on '+when(r.made),r.status===1?'Redeemed by '+(r.un||gid(r.user))+' ('+gid(r.user)+') on '+when(r.used_at):r.status===2?(isExp(r)?'Expired on ':'Cancelled on ')+when(r.used_at)+' (coins returned)':'ACTIVE till '+when(r.made+PLIFE)];
    const cur=xRange(dt,rows,key,(o,r)=>{const c=xCard(o,r.code,full(r).slice(1));if(r.status===0)liveTag(c)});dt.append(xBtn('Download PDF','wide go',()=>{const a=el('div'),tb=el('table');a.append(el('h2',t+': '+((X.players.find(p=>p.uid===uid)||{}).name||'')+' '+gid(uid)));[['Code','Coins','Made','Status']].concat(cur().map(full)).forEach((row,i)=>{const tr=el('tr');row.forEach(x=>tr.append(el(i?'td':'th',x)));tb.append(tr)});a.append(tb);savePdf(a,'codes')}))})));
  card.append(dt);setTimeout(()=>{const d=$('del'),c=d&&d.closest('.card');if(c&&card!==c&&card.parentNode===c.parentNode)c.before(card)});const fold=el('details'),sm=el('summary','Coins, Redeem & Shop Control');sm.style.cssText='font-weight:800;padding:6px 0';fold.open=!!window.pmFold;fold.ontoggle=()=>window.pmFold=fold.open;[...card.children].slice(1).forEach(n=>fold.append(n));card.textContent='';fold.prepend(sm);card.append(fold);
}
const PLIFE=30*864e5,isExp=r=>r.status===2&&r.used_at-r.made>=PLIFE;
function liveTag(c){const t=el('span','● ACTIVE');t.style.cssText='display:inline-block;background:#16a34a;color:#fff;border-radius:8px;padding:3px 10px;margin:6px 0;font-weight:800';c.insertBefore(t,c.children[1]||null);return c}
function codeLine(r,uid){return (r.maker===uid?'Made ':'Received ')+r.amt+' coins · '+when(r.made)+' · '+(r.status===1?'redeemed by '+(r.un||'player')+' on '+when(r.used_at):r.status===2?(isExp(r)?'expired, coins returned':'cancelled, coins returned'):'ACTIVE till '+when(r.made+PLIFE))}
function coinLines(uid){const k=X.rblock.find(r=>r.uid===uid)||{},pm=X.rperm.find(r=>r.uid===uid)||{},st=(b,a)=>b>Date.now()?'Blocked until '+when(b):a?'Allowed once now':'Normal 30-day limit';
  return ['Generate: '+st(k.gen,pm.gen),'Redeem: '+st(k.red,pm.red),'Shop: '+(k.shop?'OFF':'ON')]}
function gameLocked(uid,i){return X.locks.some(l=>l.g===G[i]&&(l.uid===uid||l.uid==='*'))}
function savePdf(node,name){const NL=String.fromCharCode(10),BS=String.fromCharCode(92);
  const clean=t=>[...String(t)].map(c=>{const n=c.charCodeAt(0);return n>31&&n<127?(c==='('||c===')'||c===BS?BS+c:c):n===183?'-':''}).join('');
  const pages=[[]];let y=806;const room=h=>{if(y-h<30){pages.push([]);y=806}},box=(x,w,h,col)=>pages[pages.length-1].push(col+' rg '+x+' '+(y-h)+' '+w+' '+h+' re f 0.75 0.78 0.85 RG '+x+' '+(y-h)+' '+w+' '+h+' re S'),text=(x,dy,t,size,col)=>pages[pages.length-1].push('BT /F1 '+size+' Tf '+col+' rg '+x+' '+(y-dy)+' Td ('+clean(t)+') Tj ET');
  const walk=e=>{const tag=e.tagName;if(tag==='TR'){const cells=[...e.children],w=Math.floor(535/cells.length),max=Math.floor((w-8)/4.6),head=cells[0].tagName==='TH',parts=cells.map(c=>{let t=String(c.textContent),out=[];do{out.push(t.slice(0,max));t=t.slice(max)}while(t);return out}),h=Math.max(...parts.map(p=>p.length))*11+7;room(h);
      parts.forEach((p,i)=>{box(30+i*w,w,h,head?'0.15 0.35 0.75':'0.96 0.97 1');p.forEach((l,j)=>text(34+i*w,12+j*11,l,8,head?'1 1 1':'0.1 0.1 0.15'))});y-=h;return}
    if(!e.children.length){if(!String(e.textContent).trim())return;const big=tag==='H2',band=tag==='H3',h=big?26:band?22:14;room(h+(band?60:0));if(band)box(30,535,h-4,'0.45 0.2 0.75');let t=String(e.textContent);text(34,big?18:13,t.slice(0,big?60:100),big?15:band?11:9,big?'0.15 0.35 0.75':band?'1 1 1':'0.2 0.2 0.25');y-=h;return}
    [...e.children].forEach(walk);y-=8};walk(node);
  const o=['<</Type/Catalog/Pages 2 0 R>>','','<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'],kids=[];
  pages.forEach(pg=>{const t=pg.join(' '),n=o.length+1;kids.push(n+' 0 R');o.push('<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents '+(n+1)+' 0 R>>','<</Length '+t.length+'>>stream'+NL+t+NL+'endstream')});
  o[1]='<</Type/Pages/Kids['+kids.join(' ')+']/Count '+kids.length+'>>';
  let p='%PDF-1.4'+NL;const at=o.map((b,i)=>{const x=p.length;p+=(i+1)+' 0 obj'+NL+b+NL+'endobj'+NL;return x}),xr=p.length;
  p+='xref'+NL+'0 '+(o.length+1)+NL+'0000000000 65535 f '+NL+at.map(x=>String(x).padStart(10,'0')+' 00000 n '+NL).join('')+'trailer'+NL+'<</Size '+(o.length+1)+'/Root 1 0 R>>'+NL+'startxref'+NL+xr+NL+'%%EOF';
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([p],{type:'application/pdf'}));a.download=name+'-'+Date.now()+'.pdf';document.body.append(a);a.click();a.remove()}
function pdf(list,title){['report','prArea','printCopy'].forEach(i=>{const e=$(i);if(e)e.remove()});const r=el('div');r.id='report';const line=(t,tag,to)=>(to||r).append(el(tag||'div',t));
  const table=(to,head,rows)=>{const t=el('table');[head].concat(rows).forEach((row,i)=>{const tr=el('tr');row.forEach(v=>tr.append(el(i?'td':'th',String(v))));t.append(tr)});to.append(t)};
  const date=t=>t?when(t):'-',yes=v=>v?'Yes':'No';
  line('Puzzle Master: '+title,'h2');line('Created: '+when(Date.now())+' | Players in report: '+list.length);
  line('Game: '+(X.maintenance?'OFF':'ON')+' | Backup: '+(X.shield.noBackup?'OFF':'ON')+' | Restore: '+(X.shield.noRestore?'OFF':'ON')+' | New players: '+(X.shield.noNew?'Stopped':'Allowed'));
  list.forEach(p=>{const b=el('section'),m=X.perms.find(x=>x.uid===p.uid)||{},t=X.temps.find(x=>x.uid===p.uid);r.append(b);line(p.name+' ('+gid(p.uid)+')','h3',b);
    table(b,['Detail','Value'],[['Status',p.blocked?'BLOCKED: '+(p.reason||''):'Active account'],['Temporary block until',date(t&&t.until)],['Location',placeText(p)],['Joined',date(p.first_seen)],['Last seen',date(p.last_seen)],['Sessions',p.sessions],['Total levels',p.levels],['Streak',(()=>{const k=X.streaks.find(r=>r.uid===p.uid);return k?(k.last>=X.today-1?k.n:0)+' days, '+k.total+' reward boxes':'-'})()],
      ['Backup permission',m.b>Date.now()?'Blocked until '+date(m.b):'Allowed'],['Restore permission',m.r>Date.now()?'Blocked until '+date(m.r):'Allowed'],['Recovery key on file',yes(X.keys.includes(p.uid))],['Watchlist',yes(X.watch.includes(p.uid))],['Risk score',p.risk+(p.why.length?' ('+p.why.map(w=>w[0]).join(', ')+')':'')],['Admin note',X.pnotes[p.uid]||'-']]);
    table(b,['Game','Levels','Stars','3-star levels','Lock'],NAMES.map((n,i)=>[n,p.per[i],p.stars[i],p.three[i],gameLocked(p.uid,i)?'Locked':'Open']));
    const ips=X.userIps.filter(x=>x.uid===p.uid);if(ips.length)table(b,['IP address','Town','Last used'],ips.map(x=>[x.ip,x.city||'-',date(x.at)]));
    const codes=X.codeList.filter(x=>x.uid===p.uid);if(codes.length)table(b,['Backup code type','Status number','Created'],codes.map(x=>[x.mode||'-',x.status,date(x.created)]));
    const h=X.hist.filter(x=>x.uid===p.uid&&!/coin|redeem/i.test(x.kind+' '+x.detail)).slice(0,50);if(h.length)table(b,['History','Detail','Date'],h.map(x=>{let d={};try{d=JSON.parse(x.detail)}catch(e){}return [x.kind,d.action||(d.newName?d.oldName+' to '+d.newName:'-'),date(x.created)]}));
    const seen=X.reads.filter(x=>x.uid===p.uid);line('Messages seen: '+seen.length,'div',b)});
  savePdf(r,'players')}
function xFind(box,extra,render){const q=el('input'),sug=el('div'),out=el('div');q.type='search';q.placeholder='Search name or Game ID';q.setAttribute('aria-label',q.placeholder);
  const norm=t=>String(t).toLowerCase().split('-').join('');
  q.oninput=()=>{sug.textContent='';out.textContent='';const v=norm(q.value.trim());if(!v)return render(out,null);
    const m=X.players.filter(p=>norm(p.name+' '+gid(p.uid)+' '+extra(p)).includes(v)).sort((a,b)=>norm(b.name).startsWith(v)-norm(a.name).startsWith(v)).slice(0,6);
    if(!m.length)sug.append(el('p','No matching player.'));m.forEach(p=>sug.append(xBtn('🔎 '+p.name+' · '+gid(p.uid),'wide',()=>{q.value=p.name;sug.textContent='';out.textContent='';render(out,p)})))};
  box.append(q,sug,out);render(out,null)}
function ipCard(box,ip,lines){const on=X.ips.some(r=>r.ip===ip);xCard(box,ip+(on?' · 🚫 BLOCKED':''),lines).append(xBtn(on?'Unblock IP':'Block IP','wide '+(on?'go':'red'),()=>xAsk((on?'Unblock ':'Block ')+ip+'?',{act:'ip',ip:ip,on:!on})))}let topBy=0,days=7,lockGame=0;
function pCard(box,p,tag){const c=xCard(box,(tag?tag+' · ':'')+p.name,[(p.tags||[]).join(' · ')||'✅ No lock or block',gid(p.uid),'📍 '+placeText(p),'Joined: '+(p.first_seen?when(p.first_seen):'unknown'),'Last seen: '+when(p.last_seen),
    'Levels: '+p.levels+' ('+NAMES.map((n,i)=>n+' '+p.per[i]).join(', ')+')','Sessions: '+p.sessions].concat(p.blocked?['Reason: '+(p.reason||'not given')]:[]));
  c.append(xBtn('Open full profile','wide',()=>open1(p.uid)),xBtn(p.blocked?'Unblock':'Block','wide '+(p.blocked?'go':'red'),()=>xAsk((p.blocked?'Unblock ':'Block ')+p.name+'?',{act:'bulk',uids:[p.uid],on:!p.blocked,reason:'Blocked by administrator'})))}
let tileOpen='';
function tiles(box){const cards=[...box.children].filter(c=>c.classList.contains('card')),g=el('div'),col=['#f59e0b','#8b5cf6','#16a34a','#e11d48','#0891b2','#7c3aed','#2563eb','#db2777'];
  g.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0';
  cards.forEach((c,i)=>{const t=c.firstChild.textContent,b=xBtn(t,'',()=>{tileOpen=tileOpen===t?'':t;show()});b.dataset.t=t;
    b.style.cssText='min-height:64px;margin:0;border:0;border-radius:16px;padding:8px;color:#fff;font:800 .9rem system-ui;background:'+col[i%col.length];g.append(b)});
  const show=()=>{cards.forEach(c=>c.style.display=c.firstChild.textContent===tileOpen?'':'none');[...g.children].forEach(b=>b.style.outline=b.dataset.t===tileOpen?'3px solid #fff':'none')};
  box.prepend(g);show()}
function pmTabs(box,names,pick,first){const w=names.map(()=>el('div'));let i=first;[...box.children].forEach(e=>{const n=pick(e);if(n!==null)i=n;w[i].append(e)});
  const bar=el('div');window.pmTab=window.pmTab||{};const show=n=>{window.pmTab[view]=n;w.forEach((d,j)=>d.hidden=j!==n);[...bar.children].forEach((b,j)=>b.style.outline=j===n?'3px solid #ffd23f':'none')};
  names.forEach((t,j)=>bar.append(xBtn(t,'wide',()=>show(j))));box.append(bar,...w);show(window.pmTab[view]||0)}
document.querySelectorAll('#menu button[data-go]').forEach((b,i)=>{if(!['abk','redeem'].includes(b.dataset.go)){b.style.background='hsl('+(i*47%360)+' 60% 32%)';b.style.color='#fff'}});
setTimeout(()=>{document.querySelector('#menu button[data-go=bkrep]')?.remove();
  new Set([...document.querySelectorAll('#menu button[data-go]')].map(b=>b.parentNode)).forEach(p=>p.id!=='menu'&&[...p.querySelectorAll(':scope>button[data-go]')].sort((a,b)=>a.textContent.replace(/^[^A-Za-z]+/,'').localeCompare(b.textContent.replace(/^[^A-Za-z]+/,''))).forEach(b=>p.append(b)));
  const out=$('logout');if(out){out.parentNode.append(out);out.style.cssText+=';grid-column:1/-1;order:99;text-align:center;margin-top:16px;background:#b4233c;color:#fff'}},0);
const LD=5184000000;
function lockList(box,title,list){const wrap=el('div');wrap.hidden=!(window.pmOpen||{})[title];
  const b=xBtn('🔒 '+title+' ('+list.length+')','wide',()=>{wrap.hidden=!wrap.hidden;(window.pmOpen=window.pmOpen||{})[title]=!wrap.hidden});b.style.cssText='background:#b45309;color:#fff;margin-top:14px';box.append(b,wrap);
  const who=u=>u==='all'?'All players':((X.players.find(p=>p.uid===u)||{}).name||'Player')+' · '+gid(u);
  xRange(wrap,list,'at',(o,r)=>xCard(o,who(r.uid),['Locked: '+r.what,'Locked on: '+when(r.at),'Auto unlock: '+when(r.at+LD)]).append(xBtn('🔓 Unlock','wide go',()=>askAction('Unlock '+who(r.uid)+'?',r.what,async()=>{for(const a of r.undo)if(!await(typeof a==='function'?a():xLoad(a)))return;await xLoad();say('Unlocked');xDraw()}))),r=>who(r.uid)+' '+r.what)}
function lockExtra(){const box=$('v-'+view),now=Date.now(),games=(X.locks||[]).filter(l=>l.uid!=='*'&&l.at>now-LD).map(l=>({uid:l.uid,at:l.at,what:l.g,undo:[{act:'glock',g:l.g,on:false,uids:[l.uid]}]}));
  if(view==='mlock')lockList(box,'Menu locked players',games.filter(r=>r.what==='menu'));
  if(view==='control'){lockList(box,'Game locked players',games);
    for(const [key,kind] of [['b','backup'],['r','restore']])lockList(box,kind[0].toUpperCase()+kind.slice(1)+' blocked players',(X.perms||[]).filter(p=>p[key]>now).map(p=>({uid:p.uid,at:p[key]-LD,what:kind,undo:[()=>api({id:p.uid,permission:{action:'allow_'+kind}})]})))}
  if(view==='hide')lockList(box,'Page locked users',(X.plocks||[]).map(r=>{const v=r.v.split('|');return{uid:r.uid,what:v[0],at:+v[1]||0,undo:[{act:'pagelock',pages:'',all:r.uid==='all',uids:[r.uid]}]}}).filter(r=>r.at>now-LD));
  if(view==='redeem')lockList(box,'Redeem OFF players',(X.rblock||[]).filter(r=>r.red>now||r.gen>now).map(r=>({uid:r.uid,at:Math.max(r.red||0,r.gen||0)-LD,what:[r.red>now?'redeem':'',r.gen>now?'generate':''].filter(Boolean).join(' and '),undo:['gen','red'].map(kind=>({act:'coins',op:'block',kind:kind,on:false,uids:[r.uid]}))})))}
setTimeout(()=>{const draw=xDraw;xDraw=function(){draw();lockExtra()}},0);
// Unblock Center: every lock and block, grouped by player
let ub={q:'',type:'',page:0};
function ubList(){const now=Date.now(),out=[],G3=['bulb','water','word'],names=new Map((X.ubNames||[]).map(r=>[r.uid,r.name]));
  const add=(uid,type,label,at,until,why,run,warn)=>out.push({uid,type,label,at,until,why,run,warn});
  const act=a=>async()=>!!await xLoad(a),call=b=>async()=>!!await api(b),sh=X.shield||{},all='all';
  const hist=(uid,until)=>{for(const h of X.hist||[]){if(h.uid!==uid||h.kind!=='permission')continue;let d={};try{d=JSON.parse(h.detail)||{}}catch(e){}if(d.until===until||d.restoreBlockedUntil===until)return{at:h.created,why:d.why||'Blocked by admin'}}return{at:0,why:''}};
  const gname=g=>g==='full'?'Full game':g==='menu'?'Game menu':NAMES[G.indexOf(g)]||g;
  if(X.maintenance)add(all,'game','Game maintenance is ON',0,0,'',async()=>{go('maint');return false});
  [['noGame','game','Whole game locked','game'],['noNew','new','New players stopped','new'],['noRedeem','redeem','Redeem locked','redeem'],['noShop','shop','Shop locked','shop']].forEach(([k,t,l,lk])=>{if(sh[k])add(all,t,l,0,0,'',act({act:'locks',k:lk,on:false}))});
  [['noBackup','backup','Backup locked'],['noRestore','restore','Restore locked']].forEach(([k,t,l])=>{if(sh[k])add(all,t,l,0,0,'',act({act:'shield',k:k,on:false}))});
  if(X.coinCfg&&!X.coinCfg.shop)add(all,'shop','Shop is turned OFF',0,0,'',act({act:'coins',op:'shop',on:true}));
  if(X.settings&&X.settings.x_hide)add(all,'page','Hidden menu pages: '+X.settings.x_hide,0,0,'',act({act:'set',k:'x_hide',v:''}));
  const st=X.settings||{};
  if(st.x_nfrom&&st.x_nto&&st.x_noff!=='off')add(all,'night','Night Lock ON ('+st.x_nfrom+':00 to '+st.x_nto+':00)',0,0,'',act({act:'night',off:true}));
  if(X.coinCfg&&X.coinCfg.p2p===false)add(all,'redeem','Player codes turned OFF',0,0,'',act({act:'coins',op:'p2p',on:true}));
  (X.locks||[]).forEach(l=>{const every=l.uid==='*';if(!every&&l.at<=now-LD)return;add(every?all:l.uid,l.g==='menu'?'menu':'game',gname(l.g)+' locked',l.at,every?0:l.at+LD,'',act(every?{act:'glock',g:l.g,on:false,all:true}:{act:'glock',g:l.g,on:false,uids:[l.uid]}),every?'This also removes single player locks for '+gname(l.g)+'.':'')});
  (X.plocks||[]).forEach(r=>{const v=r.v.split('|'),at=+v[1]||0;if(at<=now-LD)return;const every=r.uid==='all';add(r.uid,'page','Pages locked: '+v[0].split(',').join(', '),at,at+LD,'',act({act:'pagelock',pages:'',all:every,uids:every?[]:[r.uid]}),every?'This also removes single player page locks.':'')});
  const temp=new Map((X.temps||[]).filter(t=>t.until>now).map(t=>[t.uid,t.until]));
  (X.ubBlk||[]).forEach(r=>{const u=temp.get(r.uid);add(r.uid,'block',u?'Temporary block':'Permanent block',r.at,u||0,r.reason||'',act({act:'bulk',uids:[r.uid],on:false}))});
  (X.rblock||[]).forEach(r=>{[['red','Redeem blocked'],['gen','Code making blocked']].forEach(([k,l])=>{if(r[k]>now)add(r.uid,'redeem',l,r[k]-LD,r[k],'',act({act:'coins',op:'block',kind:k,on:false,uids:[r.uid]}))});
    if(r.shop)add(r.uid,'shop','Shop blocked',r.shop>1?r.shop:0,0,'',act({act:'coins',op:'block',kind:'shop',on:false,uids:[r.uid]}))});
  (X.perms||[]).forEach(p=>{[['b','backup','Backup blocked'],['r','restore','Restore blocked']].forEach(([k,t,l])=>{if(p[k]>now){const h=hist(p.uid,p[k]);add(p.uid,t,l,h.at,p[k],h.why,call({id:p.uid,permission:{action:'allow_'+t}}))}})});
  (X.ubLb||[]).forEach(r=>{if(r.until&&r.until<=now)return;add(r.uid,'lb',r.until?'Hidden from leaderboard (timed)':'Removed from leaderboard',r.at,r.until,'',call({lb:true,act:{type:'save',changes:[{uid:r.uid,type:r.until?'unhide':'auto'}]}}))});
  (X.ips||[]).forEach(r=>add(all,'ip','IP blocked: '+r.ip,r.at,0,'',act({act:'ip',ip:r.ip,on:false})));
  (X.ccs||[]).forEach(c=>add(all,'ip','Country blocked: '+c,0,0,'',act({act:'cc',cc:c,on:false})));
  const m=new Map();out.forEach(x=>{if(!m.has(x.uid))m.set(x.uid,{uid:x.uid,name:x.uid===all?'All players':names.get(x.uid)||(X.players.find(p=>p.uid===x.uid)||{}).name||'Player',locks:[]});m.get(x.uid).locks.push(x)});
  return [...m.values()].sort((a,b)=>(b.uid===all)-(a.uid===all)||Math.max(...b.locks.map(l=>l.at||0))-Math.max(...a.locks.map(l=>l.at||0)))}
function ubLeft(t){const m=Math.max(1,Math.ceil((t-Date.now())/6e4));return m>=1440?Math.floor(m/1440)+' days '+Math.floor(m%1440/60)+' h left':m>=60?Math.floor(m/60)+' h '+m%60+' min left':m+' min left'}
function drawUnblock(box){const data=ubList(),top=xCard(box,'🔓 Unblock Center',[data.filter(p=>p.uid!=='all').length+' players with a lock or block']),sel=el('select'),q=el('input'),out=el('div');
  [['','All locks and blocks'],['block','Account block'],['game','Game lock'],['menu','Menu lock'],['page','Page lock'],['redeem','Redeem'],['shop','Shop'],['backup','Backup'],['restore','Restore'],['lb','Leaderboard'],['new','New players'],['night','Night lock'],['ip','IP / Country']].forEach(([v,t])=>sel.append(new Option(t,v)));
  sel.value=ub.type;q.type='search';q.value=ub.q;q.placeholder='Search name, Game ID or lock';sel.style.width=q.style.width='100%';q.style.marginTop='8px';top.append(sel,q);box.append(out);
  const bl=(X.ubBlk||[]).map(r=>r.uid);if(bl.length>1){const b=xBtn('✅ Unblock all '+bl.length+' blocked accounts','wide go',()=>xAsk('Unblock all '+bl.length+' players?',{act:'bulk',uids:bl.slice(0,200),on:false}));b.style.cssText='width:100%;margin-top:8px';top.append(b)}
  const run=(title,detail,list)=>askAction(title,detail,async()=>{let ok=true;for(const l of list)if(!await l.run()){ok=false;break}await xLoad();if(ok)say('Unlocked')});
  const paint=()=>{out.textContent='';const s=ub.q.trim().toLowerCase();
    const list=data.map(p=>({...p,show:p.locks.filter(l=>!ub.type||l.type===ub.type)})).filter(p=>p.show.length&&(!s||(p.name+' '+(p.uid==='all'?'':gid(p.uid))+' '+p.show.map(l=>l.label).join(' ')).toLowerCase().includes(s)));
    const max=Math.max(1,Math.ceil(list.length/5));ub.page=Math.min(Math.max(0,ub.page),max-1);
    if(!list.length)out.append(el('p','✅ Nothing is locked or blocked here.'));
    list.slice(ub.page*5,ub.page*5+5).forEach(p=>{const c=xCard(out,(p.uid==='all'?'🌍 ':'👤 ')+p.name,[p.uid==='all'?'Applies to everyone':gid(p.uid)]);c.style.cssText='border-left:4px solid '+(p.uid==='all'?'#facc15':'#ff5d73')+'!important;overflow-wrap:anywhere';
      p.show.forEach(l=>{const d=el('div');d.style.cssText='background:#0004;border:1px solid #ffffff22;border-radius:12px;padding:10px;margin-top:10px';
        const h=el('div','🔒 '+l.label);const tg=el('span','LOCKED','stag red');h.append(tg);h.style.cssText='font-weight:800;color:#ff9aab';d.append(h,el('div','Locked on: '+(l.at?when(l.at):'Date not recorded'),'legend'),el('div','Until: '+(l.until?when(l.until)+' ('+ubLeft(l.until)+')':'Until admin unlocks'),'legend'));
        if(l.why)d.append(el('div','Reason: '+l.why,'legend'));
        const b=xBtn(l.label.startsWith('Game maintenance')?'⚙️ Open maintenance':l.type==='block'||l.type==='ip'?'✅ Unblock now':'🔓 Unlock now','wide go',()=>l.label.startsWith('Game maintenance')?go('maint'):run('Remove this lock?',p.name+(p.uid==='all'?'':' · '+gid(p.uid))+'\n'+l.label+(l.warn?'\n'+l.warn:''),[l]));b.style.marginTop='8px';d.append(b);c.append(d)});
      const own=p.show.filter(l=>p.uid!=='all'&&!l.label.startsWith('Game maintenance'));if(own.length>1){const b=xBtn('🔓 Unlock all '+own.length+' for this player','wide',()=>run('Remove all these locks?',p.name+' · '+gid(p.uid)+'\n'+own.map(l=>l.label).join('\n'),own));b.style.cssText='width:100%;margin-top:10px';c.append(b)}});
    const nav=el('div'),prev=xBtn('← Back','wide',()=>{ub.page--;paint();top.scrollIntoView()}),next=xBtn('Next →','wide',()=>{ub.page++;paint();top.scrollIntoView()});
    nav.style.cssText='display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center;margin:10px 0';prev.disabled=!ub.page;next.disabled=ub.page>=max-1;[prev,next].forEach(b=>b.style.opacity=b.disabled?.4:1);
    nav.append(prev,el('span',(ub.page+1)+' / '+max),next);out.append(nav)};
  sel.onchange=()=>{ub.type=sel.value;ub.page=0;paint()};q.oninput=()=>{ub.q=q.value;ub.page=0;paint()};paint()}
function xDraw(){const box=$('v-'+view);box.textContent='';
  if(view==='moves'){drawMoves(box);return}
  if(view==='adv'){const f=xCard(box,'Send to selected players'),k=el('select'),t=el('input'),m=el('textarea'),l=el('input'),lab=el('label'),au=el('input');
    k.append(new Option('🔔 Notification','note'),new Option('🎉 Greeting','greet'));t.placeholder='Title';t.maxLength=60;m.placeholder='Message';m.maxLength=400;l.placeholder='Link (optional)';au.type='checkbox';au.checked=true;au.style.width='auto';lab.append(au,' Auto delete after 24 hours');
    [['k',k],['t',t],['m',m],['l',l]].forEach(([n,e])=>{if(form[n])e.value=form[n];e.oninput=()=>form[n]=e.value;e.style.marginTop='8px';e.style.width='100%'});
    const data=()=>({kind:k.value,title:t.value.trim(),msg:m.value.trim(),link:l.value.trim(),auto:au.checked,to:[...picked]});
    f.append(k,t,m,l,lab,xBtn('👁 Preview','wide',()=>window.PMNotice&&PMNotice.preview(data())));
    xPick(f);
    f.append(xBtn('Send to selected','wide go',async()=>{const d=data();if(!d.to.length)return say('Select at least one player');if(!await sure('Send to '+d.to.length+' players?',d.title))return;
      if(await api({noteSave:d})){form.t=form.m=form.l='';picked.clear();say('Sent');xLoad()}}));
    X.notes.filter(n=>n.target).forEach(n=>{const c=xCard(box,n.title,[n.msg,'Sent to '+(n.target.split(',').length-2)+' · Seen by '+(X.seen[n.id]||0)]);
      c.append(xBtn('Delete','wide red',()=>askAction('Delete?','It will be removed.',async()=>{if(await api({noteDelete:n.id}))xLoad()})))})}
  if(view==='fake'){box.append(xBtn('🔄 Refresh','wide go',()=>xLoad()),xBtn('Clear log','wide',()=>xAsk('Clear the log?',{act:'clear'})));
    if(!X.logs.length)box.append(el('p','No suspicious requests.'));
    xRange(box,X.logs,'at',(box,r)=>{const c=xCard(box,r.reason+' × '+r.n,['IP: '+r.ip,r.uid?'Game ID used: '+gid(r.uid)+' ('+(r.name||'unknown')+')':'No Game ID','Path: '+r.path,'Last: '+when(r.at)]);
      c.append(xBtn('Block this IP','wide red',()=>xAsk('Block IP '+r.ip+'?',{act:'ip',ip:r.ip,on:true})))})}
  if(view==='ipx'){const c=xCard(box,'Block an IP address'),i=el('input');i.placeholder='IP address';c.append(i,xBtn('Block','wide red',()=>i.value.trim()&&xAsk('Block this IP?',{act:'ip',ip:i.value.trim(),on:true})));
    xFind(box,p=>X.userIps.filter(r=>r.uid===p.uid).map(r=>r.ip).join(' '),(out,p)=>{
      if(p){const l=X.userIps.filter(r=>r.uid===p.uid);pCard(out,p);if(!l.length)out.append(el('p','No IP saved yet for this player.'));l.forEach(r=>ipCard(out,r.ip,['Town: '+(r.city||'unknown'),'Last used: '+when(r.at)]))}
      else{out.append(el('p',X.ips.length+' blocked IPs'));X.ips.forEach(r=>ipCard(out,r.ip,['Blocked: '+when(r.at)]))}})}
  if(view==='cheat'){box.append(xBtn('🔄 Scan again','wide go',()=>xLoad()));
    xFind(box,()=>'',(out,one)=>{const list=one?[one]:X.players.filter(p=>p.sus).sort((a,b)=>b.risk-a.risk);
      if(!one)xCard(out,list.length+' suspicious of '+X.players.length+' players',['Risk is a warning, not proof. Search any player to check.']);
      list.forEach(p=>{pCard(out,p,p.risk>=50?'🔴 High risk '+p.risk:p.risk?'🟠 Risk '+p.risk:'🟢 Looks normal');p.why.forEach(w=>out.append(el('div','• '+w[0],'legend')))})})}
  if(view==='shield'){[['noNew','Stop new players'],['noBackup','Backup OFF'],['noRestore','Restore OFF']].forEach(([k,n])=>{const on=!!X.shield[k];xCard(box,n,[on?'🔒 ON':'🔓 OFF']).append(xBtn(on?'Turn off':'Turn on','wide '+(on?'red':'go'),()=>xAsk(n+': turn '+(on?'off':'on')+'?',{act:'shield',k:k,on:!on})))})}
  if(view==='geo'){const count={};X.players.forEach(p=>{const c=p.cc||'XX';count[c]=(count[c]||0)+1});
    const all=[...new Set([...Object.keys(count),...X.traffic.map(t=>t.cc)])];
    all.forEach(c=>{const t=X.traffic.find(r=>r.cc===c)||{n:0,today:0};const card=xCard(box,ccName(c)+' ('+c+')',['Players: '+(count[c]||0),'Requests: '+t.n+' total, '+t.today+' today']);
      X.players.filter(p=>(p.cc||'XX')===c).forEach(p=>card.append(xBtn(p.name+' · '+([p.city,p.region].filter(Boolean).join(', ')||'city unknown'),'wide',()=>open1(p.uid))))})}
  if(view==='health'){const day=Date.now()-864e5,bad=X.logs.filter(r=>r.at>day),sus=X.players.filter(p=>p.sus).length;
    const checks=[[key.length>=16,'Admin key is 16+ characters','Use a longer ADMIN_KEY in Cloudflare settings'],[!bad.length,'No suspicious requests in 24 hours',bad.length+' entries: open Fake Requests'],[!sus,'No suspicious progress',sus+' players: open Cheat Detector'],[!X.multi.length,'No shared-IP accounts',X.multi.length+' IPs: open Duplicate Accounts'],[!X.maintenance,'Game is live','Game is OFF']];
    xCard(box,'Security score: '+Math.round(100*checks.filter(c=>c[0]).length/checks.length)+'%',[]);
    checks.forEach(([ok,good,fix])=>xCard(box,(ok?'✅ ':'⚠️ ')+(ok?good:fix)));box.append(xBtn('🔄 Scan again','wide go',()=>xLoad()))}
  if(view==='ccb'){const c=xCard(box,'Block a country',['Do not block your own players by mistake.']),sel=el('select');
    X.traffic.filter(t=>t.cc!=='XX').forEach(t=>sel.append(new Option(ccName(t.cc)+' ('+t.cc+')',t.cc)));
    c.append(sel,xBtn('Block country','wide red',()=>sel.value&&xAsk('Block '+ccName(sel.value)+'?',{act:'cc',cc:sel.value,on:true})));
    X.ccs.forEach(k=>xCard(box,ccName(k),['Blocked']).append(xBtn('Unblock','wide go',()=>xAsk('Unblock?',{act:'cc',cc:k}))))}
  if(view==='multi'){const old=p=>p.last_seen||p.first_seen||0;
    const groups=X.multi.map(r=>({r,list:X.players.filter(p=>r.uids.split(',').includes(p.uid)).sort((a,b)=>old(b)-old(a))})).filter(x=>x.list.length>1);
    const items=X.dupTab==='acc'?groups.flatMap(x=>x.list.slice(1).map(o=>({r:x.r,now:x.list[0],old:o}))):groups;
    const pages=Math.max(1,Math.ceil(items.length/2));X.dupPage=Math.min(X.dupPage||0,pages-1);
    const go=(t,n)=>{X.dupTab=t;X.dupPage=n;xDraw()};
    box.append(xBtn('🌐 IP details','wide'+(X.dupTab==='acc'?'':' go'),()=>go('ip',0)),xBtn('👥 Accounts','wide'+(X.dupTab==='acc'?' go':''),()=>go('acc',0)));
    if(!items.length)box.append(el('p','No duplicate accounts found.'));
    items.slice(X.dupPage*2,X.dupPage*2+2).forEach(x=>{
      if(X.dupTab!=='acc'){xCard(box,'IP '+x.r.ip,['Town: '+(x.r.city||'unknown'),x.list.length+' accounts: '+x.list.map(p=>p.name).join(', ')]);return}
      xCard(box,'Same IP '+x.r.ip,['Can also be a family or a mobile network.']);
      pCard(box,x.now,'🆕 NEW ACCOUNT');pCard(box,x.old,'🗂 OLD ACCOUNT');
      box.append(xBtn('🗑 Delete old: '+x.old.name,'wide red',()=>askAction('Delete '+x.old.name+'?','The old account moves to the bin.',async()=>{if(await api({dup:'delete',uid:x.old.uid})){say('Done');xLoad()}})))});
    box.append(xBtn('← Back','wide',()=>go(X.dupTab,Math.max(0,X.dupPage-1))),el('p','Page '+(X.dupPage+1)+' of '+pages),xBtn('Next →','wide',()=>go(X.dupTab,Math.min(pages-1,X.dupPage+1))))}
  if(view==='top'){const sel=el('select');['All games'].concat(NAMES).forEach((n,i)=>sel.append(new Option(n,i)));sel.value=topBy;sel.onchange=()=>{topBy=+sel.value;xDraw()};box.append(sel);
    const val=p=>topBy?p.per[topBy-1]:p.levels;[...X.players].sort((a,b)=>val(b)-val(a)).slice(0,20).forEach((p,n)=>pCard(box,p,'#'+(n+1)+' · '+val(p)+' levels'))}
  if(view==='idle'||view==='fresh'){const idle=view==='idle',sel=el('select');[1,3,7,30].forEach(d=>sel.append(new Option((idle?'Not seen for ':'Joined in last ')+d+(d>1?' days':' day'),d)));
    sel.value=days;sel.onchange=()=>{days=+sel.value;xDraw()};box.append(sel);const cut=Date.now()-days*864e5;
    const list=X.players.filter(p=>idle?(p.last_seen||0)<cut:(p.first_seen||0)>cut);
    box.append(el('p',list.length+' players'),xBtn(idle?'📣 Send come-back message':'📣 Send welcome message','wide go',()=>{if(!list.length)return say('No players');
      askAction('Send message?','It goes to '+list.length+' players.',async()=>{if(await api({noteSave:{kind:'note',title:idle?'We miss you!':'Welcome!',msg:idle?'New levels are waiting for you. Come and play.':'Thank you for joining. Enjoy the game!',auto:true,to:list.map(p=>p.uid)}}))say('Sent')})}));
    list.forEach(p=>pCard(box,p))}
  if(view==='stats'){NAMES.forEach((n,i)=>{const v=X.players.map(p=>p.per[i]),on=v.filter(x=>x>0),sum=v.reduce((a,b)=>a+b,0);
    xCard(box,n,['Players started: '+on.length,'Total levels done: '+sum,'Average per player: '+(on.length?Math.round(sum/on.length):0),'Highest level: '+Math.max(0,...v)])})}
  if(view==='maint'){const c=xCard(box,'Game is '+(X.maintenance?'OFF':'ON'),['This message is shown when the game is off.']),m=el('textarea');m.maxLength=180;m.style.width='100%';m.placeholder='Game is under maintenance. Please come back later.';
    c.append(m,xBtn(X.maintenance?'Turn game ON':'Turn game OFF','wide '+(X.maintenance?'go':'red'),()=>askAction('Change game status?','This affects all players.',async()=>{if(await api({maintenance:!X.maintenance,message:m.value})){say('Done');xLoad()}})))}
  if(view==='audit'){const c=xCard(box,'Admin activity',[X.audit.length+' records, latest first']),bar=el('div'),q=el('input'),out=el('div');let days=0,max=20;
    const NAME={'locks':'Lock Center','glock':'Game lock','lockdown':'Lockdown','shield':'Lock switch','coins':'Coins and rewards','set':'Setting changed','pagelock':'Page lock','block':'Block player','delete':'Delete player','edit':'Edit player','noteSave':'Message saved','noteDelete':'Message deleted','maintenance':'Maintenance','permission':'Permission'};
    const title=a=>{const t=String(a).split(' · ')[0].split(': ').pop();return NAME[t]||t};
    bar.style.cssText='display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:10px 0';q.placeholder='Search name, ID or action';q.style.width='100%';
    const chips=[['Today',1],['7 days',7],['30 days',30],['All',0]].map(([t,n])=>{const x=xBtn(t,'',()=>{days=n;max=20;draw()});x.dataset.n=n;x.style.cssText='min-width:0;padding:10px 2px;white-space:nowrap';bar.append(x);return x});
    const del=xBtn('🗑 Delete all records','red wide',()=>askAction('Delete all admin records?','All '+X.audit.length+' records will be removed from the database. This cannot be undone.',async()=>{if(await api({auditClear:true})){await xLoad();say('Records deleted')}}));
    const draw=()=>{chips.forEach(x=>x.style.outline=+x.dataset.n===days?'3px solid #ffc933':'none');out.textContent='';
      const start=days?new Date().setHours(0,0,0,0)-(days-1)*864e5:0,s=q.value.trim().toLowerCase();
      const list=X.audit.filter(r=>r.at>=start&&(!s||(title(r.action)+' '+r.action+' '+(r.detail||'')).toLowerCase().includes(s)));
      if(!list.length)out.append(el('p','No records found.'));
      list.slice(0,max).forEach(r=>{let d={};try{d=JSON.parse(r.detail)||{}}catch(e){}
        const k=xCard(out,title(r.action),[when(r.at)]);k.style.cssText='border-left:4px solid #8db0ff;overflow-wrap:anywhere';
        (d.players||[]).forEach(p=>{const l=el('div','👤 '+p.name+'  ·  '+p.id);l.style.cssText='font-weight:700;margin-top:6px';k.append(l)});
        const WHAT={r7amt:'7 day reward coins changed',r7on:'7 day reward ON / OFF',new5:'New player gift sent',rate:'Price rate changed',daily:'Daily challenge coins',streak:'Streak coins',star:'Coins per star',share:'Share coins',login:'Daily login coins',welcome:'New player coins',sale:'Store sale',x2:'Double coins',unown:'Store items removed',give:'Coins given',cut:'Coins cut'},KEY={val:'Amount',vals:'Day 1 to 7',amt:'Amount',on:'On',hours:'Hours',mins:'Minutes',code:'Code',title:'Title',msg:'Message',reason:'Reason',name:'Name',k:'Setting',v:'Value'},G={};
        (d.lines||[]).forEach(t=>{const n=t.indexOf(': '),key=t.slice(0,n),v=t.slice(n+2);if(key!=='act'&&!(d.changed&&['g','all','k','on'].includes(key)))(G[key]=G[key]||[]).push(v)});
        Object.keys(G).forEach(key=>k.append(el('div',key==='op'?'Action: '+(WHAT[G.op[0]]||G.op[0]):(KEY[key]||key)+': '+G[key].join(', '))));
        if(!r.detail)k.append(el('div',r.action));
        const part=(t,l,col)=>{if(!l||!l.length)return;const h=el('div',t);h.style.cssText='font-weight:800;margin-top:10px;color:'+col;k.append(h);l.forEach(x=>k.append(el('div','• '+x)))};
        if(d.failed)part('❌ Failed',['The server did not accept this action'],'#ff7b8f');
        if(d.changed){part('✅ Changed (before → after)',d.changed,'#4ade80');if(!d.changed.length)part('➖ Nothing changed',['It was already like this'],'#facc15')}
        part('➖ Not changed (current state)',d.same,'#9fb0ff');
        k.append(el('div',[r.place,r.device,r.ip].filter(Boolean).join(' · '),'legend'))});
      if(list.length>max)out.append(xBtn('Show more','wide',()=>{max+=20;draw()}))};
    q.oninput=()=>{max=20;draw()};c.append(bar,q,del);box.append(out);draw()}
  if(view==='welcome'){const c=xCard(box,'Welcome message for new players',[X.welcome?'ACTIVE':'Off']),t=el('input'),m=el('textarea');t.maxLength=60;m.maxLength=400;t.placeholder='Title';m.placeholder='Message';t.style.width=m.style.width='100%';
    t.value=X.welcome?X.welcome.title:'Welcome to Puzzle Master!';m.value=X.welcome?X.welcome.msg:'Thank you for joining. Enjoy the game!';
    c.append(t,m,xBtn('Save and turn on','wide go',async()=>{if(!await sure('Save welcome message?'))return;if(await xLoad({act:'welcome',on:true,title:t.value,msg:m.value}))say('Saved')}),xBtn('Turn off','wide red',()=>xAsk('Turn welcome off?',{act:'welcome'})))}
  if(view==='temp'){xFind(box,()=>'',(out,p)=>{if(p){pCard(out,p);[1,24,168].forEach(h=>out.append(xBtn('Block for '+(h<24?h+' hour':h/24+(h>24?' days':' day')),'wide red',()=>xAsk('Temporarily block '+p.name+'?',{act:'temp',uid:p.uid,hours:h}))))}
      else X.temps.forEach(t=>{const q=X.players.find(x=>x.uid===t.uid);if(q){pCard(out,q,'⏱ Until '+when(t.until))}})})}
  if(view==='later'){const c=xCard(box,'Schedule a message for all players'),t=el('input'),m=el('textarea'),d=el('input');t.placeholder='Title';t.maxLength=60;m.placeholder='Message';m.maxLength=400;d.type='datetime-local';d.setAttribute('aria-label','Send time');t.style.width=m.style.width=d.style.width='100%';
    c.append(t,m,d,xBtn('Schedule','wide go',async()=>{const at=new Date(d.value).getTime();if(!(at>Date.now()))return say('Choose a future time');if(!await sure('Schedule this message?',t.value))return;if(await api({noteSave:{kind:'note',title:t.value,msg:m.value,at:at,auto:true}})){say('Scheduled');xLoad()}}));
    X.notes.filter(n=>n.created>Date.now()).forEach(n=>xCard(box,n.title,['Shows at '+when(n.created),n.msg]).append(xBtn('Cancel','wide red',()=>askAction('Cancel this message?','It will be removed.',async()=>{if(await api({noteDelete:n.id}))xLoad()}))))}
  if(view==='pnote'){xFind(box,()=>'',(out,p)=>{if(p){pCard(out,p);const m=el('textarea');m.maxLength=300;m.style.width='100%';m.placeholder='Private note (only admin sees it)';m.value=X.pnotes[p.uid]||'';out.append(m,xBtn('Save note','wide go',async()=>{if(!await sure('Save this note?'))return;if(await xLoad({act:'note',uid:p.uid,note:m.value}))say('Saved')}))}
      else X.players.filter(q=>X.pnotes[q.uid]).forEach(q=>xCard(out,q.name+' · '+gid(q.uid),[X.pnotes[q.uid]]))})}
  if(view==='export'){box.append(xBtn('📄 Full PDF report (all players)','wide go',()=>pdf(X.players,'Full Admin Report')));xCard(box,'Download player list',[X.players.length+' players (latest 500)']).append(xBtn('⬇️ Download CSV','wide go',()=>{
      const cell=v=>{let t=String(v==null?'':v);if('=+-@'.includes(t.charAt(0)))t=' '+t;return '"'+t.split('"').join('""')+'"'};
      const data=[['Name','Game ID','Town','Country','Levels','Sessions','Blocked']].concat(X.players.map(p=>[p.name,gid(p.uid),p.city,ccName(p.cc),p.levels,p.sessions,p.blocked?'Yes':'No']));
      const a=el('a');a.href=URL.createObjectURL(new Blob([data.map(r=>r.map(cell).join(',')).join(String.fromCharCode(10))],{type:'text/csv'}));a.download='players.csv';document.body.append(a);a.click();a.remove()}))}
  const flag=(k,n)=>{const on=!!X.shield[k];xCard(box,n,[on?'🔒 OFF for players':'✅ ON']).append(xBtn(on?'Turn ON':'Turn OFF','wide '+(on?'go':'red'),()=>xAsk(n+': change?',{act:'shield',k:k,on:!on})))};
  const setting=(k,title,hint)=>{const c=xCard(box,title,[hint]),i=el('textarea');i.maxLength=300;i.style.width='100%';i.value=X.settings[k]||'';c.append(i,xBtn('Save','wide go',async()=>{if(!await sure('Save '+title+'?','This applies to all players.'))return;if(await xLoad({act:'set',k:k,v:i.value}))say('Saved')}))};
  if(view==='glock'){const c=xCard(box,'Lock or unlock a game',['Choose a game, then all players or selected players.']),sel=el('select');NAMES.forEach((n,i)=>sel.append(new Option(n,i)));sel.append(new Option('All games',3));sel.value=lockGame;sel.onchange=()=>{lockGame=+sel.value;xDraw()};c.append(sel);
    const every=lockGame===3,g=every?'all':G[lockGame],gs=every?G.slice(0,3):[g],all=gs.every(k=>X.locks.some(l=>l.uid==='*'&&l.g===k)),send=(on,everyone)=>{if(!everyone&&!picked.size)return say('Select players');xAsk((on?'Lock ':'Unlock ')+(every?'all games':NAMES[lockGame])+(everyone?' for ALL players?':' for '+picked.size+' selected?'),{act:'glock',g:g,on:on,all:everyone,uids:[...picked]})};
    c.append(el('div',all?'🔒 Locked for all players':new Set(X.locks.filter(l=>gs.includes(l.g)).map(l=>l.uid)).size+' players locked','legend'),xBtn('🔒 Lock for ALL','wide red',()=>send(true,true)),xBtn('🔓 Unlock for ALL','wide go',()=>send(false,true)));
    box.querySelectorAll('button').forEach(b=>{if(/^(🔒 Lock|🔓 Unlock) for ALL$/.test(b.textContent))b.dataset.on=(b.textContent.includes('Unlock')?!all:all)?'1':'0'});
    const s2=xCard(box,'Selected players',['🔒 next to a name means locked. Unlock for ALL also clears single locks.']);s2.append(...selState([xBtn('🔒 Lock selected','wide red',()=>send(true,false)),xBtn('🔓 Unlock selected','wide go',()=>send(false,false))],u=>(every?[0,1,2]:[lockGame]).every(i=>gameLocked(u,i))));
    xPick(s2,p=>(every?[0,1,2]:[lockGame]).some(i=>gameLocked(p.uid,i))?' 🔒':'')}
  const bars=rows=>{const max=Math.max(1,...rows.map(r=>r[1]));rows.forEach(([n,v])=>{const c=xCard(box,n+': '+v),b=el('div');b.style.cssText='height:8px;border-radius:6px;margin-top:6px;background:#19d3d3;width:'+Math.round(100*v/max)+'%';c.append(b)})};
  const name=u=>(X.players.find(p=>p.uid===u)||{}).name||gid(u),P=X.players,now=Date.now();
  if(view==='levels')bars([['0 levels',0,0],['1 to 10',1,10],['11 to 50',11,50],['51 to 200',51,200],['Above 200',201,1e9]].map(([n,a,b])=>[n,P.filter(p=>p.levels>=a&&p.levels<=b).length]));
  if(view==='starm'){const sum=a=>a.reduce((x,y)=>x+y,0);[...P].sort((a,b)=>sum(b.stars)-sum(a.stars)).slice(0,10).forEach((p,i)=>pCard(box,p,'#'+(i+1)+' ⭐ '+sum(p.stars)))}
  if(view==='towns'){const m={};P.forEach(p=>{const k=placeText(p);m[k]=(m[k]||0)+1});bars(Object.entries(m).sort((a,b)=>b[1]-a[1]))}
  if(view==='keep')bars([1,3,7,30].map(d=>['Active in last '+d+' days',P.filter(p=>p.last_seen>now-d*864e5).length]));
  if(view==='zero'){const l=P.filter(p=>!p.levels);box.append(xBtn('📣 Remind '+l.length+' players','wide go',()=>l.length&&askAction('Send reminder?','It goes to '+l.length+' players.',async()=>{if(await api({noteSave:{kind:'note',title:'Start playing!',msg:'Your first level is waiting for you.',auto:true,to:l.map(p=>p.uid)}}))say('Sent')})));l.forEach(p=>pCard(box,p))}
  if(view==='bkrep')P.forEach(p=>{const c=X.codes.find(x=>x.uid===p.uid);xCard(box,p.name,['Backup codes: '+(c?c.n+', last '+when(c.last):'none'),'Recovery key: '+(X.keys.includes(p.uid)?'on file':'none')])});
  if(view==='locked'){const ids=[...new Set(X.locks.map(l=>l.uid))];if(!ids.length)box.append(el('p','No game locks.'));ids.forEach(u=>xCard(box,u==='*'?'All players':name(u),X.locks.filter(l=>l.uid===u).map(l=>'🔒 '+(l.g==='menu'?'Game Menu':NAMES[G.indexOf(l.g)])+(l.at?' since '+when(l.at):''))))}
  if(view==='sess')[...P].sort((a,b)=>b.sessions-a.sessions).slice(0,20).forEach((p,i)=>pCard(box,p,'#'+(i+1)+' · '+p.sessions+' sessions'));
  if(view==='reads'){if(!X.notes.length)box.append(el('p','No messages.'));X.notes.forEach(n=>{const l=X.reads.filter(r=>r.id===n.id);xCard(box,n.title,['Seen by '+l.length].concat(l.map(r=>name(r.uid)+' · '+when(r.at))))})}
  if(view==='feed'){if(!X.hist.length)box.append(el('p','No activity yet.'));xRange(box,X.hist,'created',(o,r)=>xCard(o,name(r.uid),[r.kind.split('_').join(' '),when(r.created)]))}
  if(view==='mlock'){const all=X.locks.some(l=>l.uid==='*'&&l.g==='menu'),has=u=>all||X.locks.some(l=>l.uid===u&&l.g==='menu');
    const send=(on,everyone)=>{if(!everyone&&!picked.size)return say('Select players');xAsk((on?'Lock':'Unlock')+' the game menu for '+(everyone?'ALL players?':picked.size+' selected?'),{act:'glock',g:'menu',on:on,all:everyone,uids:[...picked]})};
    xCard(box,all?'🔒 Menu is locked for all players':'Menu lock',[X.locks.filter(l=>l.g==='menu'&&l.uid!=='*').length+' single players locked','Open games update within 3 minutes, or when the player returns to the app.']).append(xBtn('🔒 Lock for ALL','wide red',()=>send(true,true)),xBtn('🔓 Unlock for ALL','wide go',()=>send(false,true)));
    box.querySelectorAll('button').forEach(b=>{if(/^(🔒 Lock|🔓 Unlock) for ALL$/.test(b.textContent))b.dataset.on=(b.textContent.includes('Unlock')?!all:all)?'1':'0'});
    const c=xCard(box,'Selected players',['Unlock for ALL also clears single locks.']);c.append(xBtn('Lock selected','wide red',()=>send(true,false)),xBtn('Unlock selected','wide go',()=>send(false,false)));xPick(c,p=>has(p.uid)?' 🔒':'')}
  if(view==='gift'||view==='streakctl'){const gift=view==='gift',op=gift?'gift':'reset',what=gift?'Gift 1 reward box':'Reset streak';
    const send=all=>{if(!all&&!picked.size)return say('Select players');xAsk(what+' for '+(all?'ALL players?':picked.size+' selected?'),{act:'streakctl',op:op,all:all,uids:[...picked]})};
    const c=xCard(box,gift?'Gift a reward box':'Reset streaks',[gift?'The box gives the number of hints set in Streak & Reward Box (normally 5).':'The streak goes back to 0 days. Boxes already earned stay.']);
    c.append(xBtn(what+' · selected','wide go',()=>send(false)),xBtn(what+' · ALL','wide red',()=>send(true)));
    if(gift){const am=el('input');am.type='number';am.placeholder='Gift coins';const g=all=>{const v=parseInt(am.value,10);if(!(v>0))return say('Enter coins');if(!all&&!picked.size)return say('Select players');xAsk('Gift '+v+' coins to '+(all?'ALL players':picked.size+' players')+'?',{act:'coins',op:'give',amt:v,all:all,uids:[...picked]})};c.append(am,xBtn('Coins · selected','wide go',()=>g(false)),xBtn('Coins · ALL','wide red',()=>g(true)))}
    xPick(c,p=>{const s=X.streaks.find(r=>r.uid===p.uid);return s?' · 🔥'+(s.last>=X.today-1?s.n:0)+' 🎁'+s.box:''})}
  if(view==='coins'){const C=X.coinCfg,S=window.pmCoin||(window.pmCoin={m:'give',r:0});
    const grid=el('div');grid.style.cssText='display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:8px 0';box.append(grid);
    [['give','Give','#16a34a'],['cut','Cut','#e11d48'],['reward','Rewards','#7c3aed'],['top','Top 10','#0891b2']].forEach(([m,t,col])=>{const b=xBtn(t,'',()=>{S.m=m;xDraw()});b.style.cssText='margin:0;min-height:42px;border-radius:12px;color:#fff;font:800 .85rem system-ui;background:'+col+';border:3px solid '+(S.m===m?'#fff':'transparent');grid.append(b)});
    const num=c=>{const i=el('input');i.type='number';i.placeholder='Coins';c.append(i);return i};
    if(S.m==='give'||S.m==='cut'){const cut=S.m==='cut',c=xCard(box,cut?'Cut coins':'Give coins'),am=num(c);
      const send=all=>{const v=(cut?-1:1)*Math.abs(parseInt(am.value,10)||0);if(!v)return say('Enter coins');if(!all&&!picked.size)return say('Select players');xAsk((v>0?'Give ':'Cut ')+Math.abs(v)+' coins for '+(all?'ALL players':picked.size+' players')+'?',{act:'coins',op:'give',amt:v,all:all,uids:[...picked]})};
      c.append(xBtn('To selected','wide go',()=>send(false)),xBtn('To all','wide red',()=>send(true)));xPick(c,p=>{const r=X.coinBal.find(r=>r.uid===p.uid);return ' · 🪙'+(r?r.bal:0)})}
    if(S.m==='reward'){const R=[['star','Level coins per star',C.star],['daily','Daily Challenge coins',C.daily],['streak','Streak coins',C.streak],['share','Share coins (one time only)',C.share],['login','Daily login coins',C.login],['welcome','New player coins',C.welcome]],c=xCard(box,'Rewards',['Choose one, enter coins, save. 0 = off.']),p=el('select');
      R.forEach((r,i)=>{const o=el('option',r[1]+(r[2]===undefined?'':' · now '+r[2]));o.value=i;p.append(o)});p.value=S.r;p.style.width='100%';p.onchange=()=>S.r=+p.value;c.append(p);const v=num(c);
      c.append(xBtn('Save','wide go',()=>{const n=parseInt(v.value,10),r=R[+p.value];if(!(n>=0))return say('Enter a number');xAsk(r[1]+': '+n+' coins. Save?',{act:'coins',op:r[0],val:n})}));
      const h=el('select');[1,6,12,24,48].forEach(n=>{const o=el('option','Double coins for '+n+' hours');o.value=n;h.append(o)});h.style.width='100%';c.append(h,xBtn('Start double coins','wide go',()=>xAsk('Double level coins for '+h.value+' hours?',{act:'coins',op:'x2',hours:+h.value})))}
    if(S.m==='top'){const c=xCard(box,'Top 10 coin holders',['Updates every 12 hours.']);X.coinTop.forEach((r,i)=>c.append(el('div','#'+(i+1)+'  '+name(r.uid)+'  ·  🪙 '+r.bal)))}}
  if(view==='r7'){const C=X.coinCfg,on=C.r7On>0,c=xCard(box,'7 day reward box',[on?'ON':'OFF','One box per day. After day 7 it starts again from day 1.']),F=[];
    const go7=(t,m,a)=>askAction(t,m,async()=>{if(await xLoad(a))say('Done')});
    c.append(xBtn(on?'Turn OFF':'Turn ON','wide go',()=>go7(on?'Turn reward box off?':'Turn reward box on?',on?'Players will not see the box.':'Every player starts at day 1.',{act:'coins',op:'r7on',on:!on})));
    C.r7.forEach((v,i)=>{const f=el('input');f.type='number';f.min=0;f.value=v;F.push(f);c.append(el('div','Day '+(i+1),'legend'),f)});
    c.append(xBtn('Save 7 day coins','wide go',()=>{const vals=F.map(f=>parseInt(f.value,10));if(!vals.every(n=>n>=0))return say('Enter all 7 numbers');go7('Save 7 day coins?',vals.map((n,i)=>'Day '+(i+1)+': '+n).join(', '),{act:'coins',op:'r7amt',vals:vals})}));
    const d=xCard(box,'New player gift',['Goes to players who joined in the last 5 hours. Each player gets it once.']),g=el('input');g.type='number';g.min=1;g.placeholder='Coins';
    d.append(g,xBtn('Send','wide go',()=>{const n=parseInt(g.value,10);if(!(n>0))return say('Enter coins');go7('Send '+n+' coins?','To all players who joined in the last 5 hours.',{act:'coins',op:'new5',val:n})}))}
  if(view==='redeem'){const on=X.coinCfg.p2p,st=['ACTIVE','Used','Cancelled'],stOf=r=>isExp(r)?'Expired':st[r.status];
    const nm=u=>(X.players.find(p=>p.uid===u)||{}).name||gid(u),mk=xCard(box,'Generate admin code',['Each player can use it once, until time ends.']),inp=(ph,t)=>{const i=el('input');i.type=t;i.placeholder=ph;mk.append(i);return i},cd=inp('Code (empty = auto)','text'),am=inp('Coins','number'),mi=inp('Valid for minutes','number');
    const send=all=>{const amt=parseInt(am.value,10),mins=parseInt(mi.value,10),code=(cd.value.trim()||'PM'+Math.random().toString(36).slice(2,8)).toUpperCase();if(!(amt>0&&mins>0))return say('Enter coins and minutes');if(!all&&!picked.size)return say('Select players');xAsk('Send '+code+': '+amt+' coins, '+mins+' minutes, to '+(all?'ALL players':picked.size+' players')+'?',{act:'coins',op:'code',code:code,amt:amt,mins:mins,all:all,uids:[...picked]})};
    mk.append(xBtn('Send to selected','wide go',()=>send(false)),xBtn('Send to all','wide go',()=>send(true)));xPick(mk);
    const list=X.acodes.map(r=>{const f=r.v.split('|');return{code:r.code,amt:f[0],until:+f[1],made:+f[2]||+f[1],only:f[3],off:f[4]==='x'}});
    const act=X.pcodes.filter(r=>r.status===0).map(r=>({code:r.code,op:'cancel',lines:[r.amt+' coins','Made by player: '+(r.mn||nm(r.maker))+' ('+gid(r.maker)+')','Made on: '+when(r.made),'Expires: '+when(r.made+PLIFE),'Coins go back to the player on cancel or expiry']})).concat(X.acodes.map(r=>({code:r.code,f:r.v.split('|')})).filter(r=>+r.f[1]>Date.now()).map(r=>({code:r.code,op:'codestop',lines:[r.f[0]+' coins','Made by: Admin','For: '+(r.f[3]?r.f[3].split(',').map(u=>nm(u)+' ('+gid(u)+')').join(', '):'All players'),'Redeemed by: '+(X.coinLog.filter(l=>l.ref==='code:'+r.code).map(l=>nm(l.uid)).join(', ')||'nobody yet'),'Made on: '+when(+r.f[2]||+r.f[1]),'Expires: '+when(+r.f[1])]})));
    box.append(el('h3','Active redeem codes: '+act.length));const al=el('div');box.append(al);act.forEach(r=>{const c=liveTag(xCard(al,r.code,r.lines));c.append(xBtn('Cancel','wide red',()=>xAsk('Cancel '+r.code+'?',{act:'coins',op:r.op,code:r.code})))});if(act.length>5)setTimeout(()=>pageIt(al));
    box.append(el('h3','Admin code records'));xRange(box,list,'made',(o,r)=>{const used=X.coinLog.filter(l=>l.ref==='code:'+r.code),live=r.until>Date.now(),c=xCard(o,r.code+(live?'':r.off?' · Cancelled':' · Expired'),[r.amt+' coins · redeemed by '+used.length]),more=el('div');if(live)liveTag(c);more.hidden=true;
      ['Generated: '+when(r.made),(r.off?'Cancelled: ':'Expires: ')+when(r.until),'For: '+(r.only?r.only.split(',').map(nm).join(', '):'All players')].concat(used.map(l=>nm(l.uid)+' ('+gid(l.uid)+') · '+when(l.at))).forEach(t=>more.append(el('div',t,'legend')));
      c.append(xBtn('View details','wide',()=>more.hidden=!more.hidden),more);if(live)c.append(xBtn('Cancel code','wide red',()=>xAsk('Cancel '+r.code+'?',{act:'coins',op:'codestop',code:r.code})))});
    box.append(el('h3','Player codes'));
    const line=r=>r.code+' · '+r.amt+' coins · '+stOf(r)+' · made by '+(r.mn||gid(r.maker))+' on '+when(r.made)+(r.status===1?' · redeemed by '+(r.un||gid(r.user))+' on '+when(r.used_at):r.status===2?(isExp(r)?' · expired on ':' · cancelled on ')+when(r.used_at):' · expires '+when(r.made+PLIFE));
    const s=xCard(box,on?'🟢 Player codes are ON':'🔴 Player codes are OFF',['Each player can make 1 code and redeem 1 code in 30 days.']);
    s.append(xBtn(on?'Turn OFF':'Turn ON','wide '+(on?'red':'go'),()=>xAsk('Turn player codes '+(on?'OFF':'ON')+'?',{act:'coins',op:'p2p',on:!on})));
    const c=xCard(box,'Redeem page for players',['OFF blocks the whole redeem page for 60 days.']);
    const sw=(t,on,col)=>{const b=xBtn(t,'wide',()=>{if(!picked.size)return say('Select players');const ids=[...picked];askAction(t+' for '+ids.length+' players?','Please confirm.',async()=>{for(const kind of ['gen','red'])if(!await xLoad({act:'coins',op:'block',kind:kind,on:on,uids:ids}))return;picked.clear();say('Done');xDraw()})});b.style.background=col;b.style.color='#fff';c.append(b)};
    sw('Redeem OFF',true,'#e11d48');sw('Redeem ON',false,'#16a34a');
    xPick(c,p=>{const r=X.rblock.find(r=>r.uid===p.uid);return r&&(r.red>Date.now()||r.gen>Date.now())?' · 🔴 OFF':' · 🟢 ON'});
    box.append(el('h3','All records'));
    const cur=xRange(box,X.pcodes,'made',(o,r)=>{const d=xCard(o,r.code,[line(r)]);if(r.status===0)liveTag(d).append(xBtn('Cancel and refund','wide red',()=>xAsk('Cancel '+r.code+'?',{act:'coins',op:'cancel',code:r.code})))},line);
    box.append(xBtn('📄 Download PDF of this list','wide go',()=>{['report','prArea','printCopy'].forEach(i=>{const e=$(i);if(e)e.remove()});const a=el('div');a.id='prArea';a.append(el('h2','Redeem code records · '+when(Date.now())));cur().forEach((r,i)=>a.append(el('p',(i+1)+'. '+line(r))));savePdf(a,'redeem')}));
    box.append(el('h3','Redeem details'));
    const day=(t)=>{box.append(el('div',t,'legend'));const i=el('input');i.type='date';i.style.width='100%';box.append(i);return i},from=day('From date'),to=day('To date'),res=el('div');let found=[];
    const who=u=>nm(u)+' ('+gid(u)+')';
    const all=X.pcodes.map(r=>({at:r.made,t:r.code,l:[r.amt+' coins','Status: '+stOf(r),'Made by: '+who(r.maker),'Made on: '+when(r.made),r.status===1?'Redeemed by: '+who(r.user)+' on '+when(r.used_at):r.status===2?(isExp(r)?'Expired on: ':'Cancelled on: ')+when(r.used_at):'Expires: '+when(r.made+PLIFE)]}))
      .concat(list.map(r=>{const u=X.coinLog.filter(l=>l.ref==='code:'+r.code);return{at:r.made,t:r.code+' (Admin)',l:[r.amt+' coins','Status: '+(r.until>Date.now()?'Active':r.off?'Cancelled':'Expired'),'For: '+(r.only?r.only.split(',').map(who).join(', '):'All players'),'Made on: '+when(r.made),(r.off?'Cancelled on: ':'Expires: ')+when(r.until),'Redeemed by '+u.length+' players'].concat(u.map(l=>who(l.uid)+' on '+when(l.at)))}})).sort((a,b)=>b.at-a.at);
    const show=()=>{const a=from.value?new Date(from.value+'T00:00').getTime():0,b=to.value?new Date(to.value+'T23:59:59').getTime():Infinity;found=all.filter(r=>r.at>=a&&r.at<=b);res.textContent='';res.append(el('p',found.length+' codes'));const inner=el('div');res.append(inner);found.forEach(r=>{const c=xCard(inner,r.t,r.l);if(r.l[1].endsWith('ACTIVE')||r.l[1].endsWith('Active'))liveTag(c)});pageIt(inner)};
    box.append(xBtn('Show details','wide go',show),xBtn('📄 Download PDF','wide',()=>{const a=el('div');a.id='prArea';a.append(el('h2','Redeem details · '+when(Date.now())));found.forEach((r,i)=>{a.append(el('h3',(i+1)+'. '+r.t));r.l.forEach(x=>a.append(el('p',x)))});savePdf(a,'redeem-details')}),res);setTimeout(show);
    pmTabs(box,['Active redeem','Admin redeem','All records','Player settings','Redeem details'],e=>{const t=e.tagName==='H3'?e.textContent:'';return t.startsWith('Active')?0:t.startsWith('Admin code')?1:t==='Player codes'?3:t==='All records'?2:t==='Redeem details'?4:null},1)}
  if(view==='abk'||view==='ark'){const bk=view==='abk',list=(bk?X.abk:X.ark).filter(r=>r.until>Date.now());box.append(el('h3',(bk?'Active backup codes: ':'Active R keys: ')+list.length));
    list.forEach(r=>{const c=xCard(box,(r.name||'Player')+' · '+gid(r.uid),[bk?'Type: '+(r.mode==='self'?'Same phone':'Move to new phone'):'Recovery key','Created: '+when(r.created),'Expires: '+when(r.until)]);if(bk)liveTag(c);c.append(xBtn('Cancel','wide red',()=>xAsk('Cancel this '+(bk?'backup code':'R key')+' of '+(r.name||gid(r.uid))+'?',bk?{act:'bkcancel',k:r.k}:{act:'rkcancel',uid:r.uid})))});
    if(!bk){list.length&&box.querySelectorAll('.card>b').forEach(b=>b.textContent='● ACTIVE · '+b.textContent);box.append(el('h3','R key usage history'));
      xRange(box,(X.bkev||[]).map(e=>{let d={};try{d=JSON.parse(e.detail)}catch(_){}return{d:d,created:e.created,kind:e.kind,uid:e.uid,name:e.name}}).filter(e=>e.kind==='restore'&&e.d.mode==='key'),'created',(o,r)=>xCard(o,'✅ Restored profile: '+(r.name||'Deleted player'),['Restored ID: '+gid(r.uid),'Date: '+when(r.created),'Restored on phone of: '+(r.d.tempName||'new phone')+(r.d.tempId?' · '+r.d.tempId:''),'Device: '+(r.d.device||'not recorded'),'Place: '+(r.d.place||'not recorded'),'Key reference: '+(r.d.keyRef||'not recorded'),'Method: Admin R key']),r=>[r.name,gid(r.uid),r.d.tempName,r.d.tempId,r.d.place].join(' '))}
    if(bk){const h=el('h3','Backup details');box.append(h);
      const ev=(X.bkev||[]).map(e=>{let d={};try{d=JSON.parse(e.detail)}catch(_){}return Object.assign({d:d},e)});
      const txt=v=>v?(typeof v==='object'?Object.values(v).join(', '):String(v)):'not recorded';
      const lines=r=>{const m=ev.find(e=>e.kind==='backup'&&e.d.codeId===r.k),u=ev.find(e=>e.kind==='restore'&&e.d.backupId===r.k),t=ev.find(e=>e.kind==='restore_try'&&e.d.codeId===r.k),live=Date.now()<=r.created+r.life;
        const st=u||r.status===2?'Completed (used)':r.status===3?'Invalid: cancelled or closed':!live?'Invalid: time expired':r.status===0?'Active, not used':'Transfer in progress';
        return ['Status: '+st,'Profile: '+(r.name||r.owner||'Player'),'Game ID: '+gid(r.uid),'Type: '+(r.mode==='self'?'Same phone':'Move to new phone'),'Generated: '+when(r.created),'Expires: '+when(r.created+r.life),'Made on device: '+txt(m&&m.d.device),'Used on: '+(u?when(u.created):'not used'),'Used on device: '+(t?txt(t.d.device):u?(u.d.deviceType==='same_device'?'same device':txt(u.d.device)):'not used'),'Device type: '+(u?(u.d.deviceType==='same_device'?'Same device':'Another device'):'not used')].concat(t?['Used by name: '+(t.d.tempName||'not recorded'),'Used by game ID: '+(t.d.tempId||'not recorded'),(u?'Entered on: ':'Tried on: ')+when(t.created),'Place: '+txt(t.d.place)]:[])};
      const cur=xRange(box,X.bklog||[],'created',(o,r)=>{const l=lines(r),active=Date.now()<=r.created+r.life&&[0,1,4,5].includes(r.status)&&!l[0].includes('Completed'),c=xCard(o,r.name||r.owner||'Player',l);
        if(active){const tag=el('span','● ACTIVE');tag.style.cssText='display:inline-block;background:#16a34a;color:#fff;border-radius:8px;padding:3px 10px;margin:6px 0;font-weight:800';c.insertBefore(tag,c.children[1]);c.append(xBtn('Cancel code','wide red',()=>xAsk('Cancel this backup code?',{act:'bkcancel',k:r.k})))}},r=>lines(r).join(' ')+' '+(r.name||''));
      box.append(xBtn('📄 Download PDF','wide go',()=>{const a=el('div');a.id='prArea';a.append(el('h2','Backup code details · '+when(Date.now())));cur().forEach((r,i)=>{a.append(el('h3',(i+1)+'. '+(r.name||r.owner||'Player')));lines(r).forEach(l=>a.append(el('p',l)))});savePdf(a,'backup')}));
      pmTabs(box,['Active codes','Backup details'],e=>e===h?1:null,0)}}
  if(view==='store'){const C=X.coinCfg,N={hint:['1 Hint'],icon:ICN,frame:FRM,font:FNT},T={hint:'Hint',icon:'Icon',frame:'Frame',font:'Font'},S=window.pmShop||(window.pmShop={m:'price',t:'hint',i:0});
    const raw=(t,i)=>(t==='icon'&&i>=151?15000+2500*(i-151):t==='font'&&i>=105?10000+2000*(i-105):t==='frame'&&i>=125?20000+3000*(i-125):t==='icon'&&i>=127?500+50*(i-127):t==='font'&&i>=90?600+60*(i-90):t==='frame'&&i>=110?800+80*(i-110):(t==='icon'&&i>=87?100000+10000*(i-87):t==='font'&&i>=45?40000+3000*(i-45):t==='frame'&&i>=65?80000+8000*(i-65):t==='icon'&&i>=80?50000+5000*(i-80):t==='icon'&&i>=60?20000+1500*(i-60):t==='font'&&i>=30?15000+1000*(i-30):t==='frame'&&i>=50?30000+3000*(i-50):((t==='icon'&&i>=40)||(t==='frame'&&i>=30))?5000+1000*(i-(t==='icon'?40:30)):{icon:2000+250*i,font:2000+200*i,frame:3000+500*i}[t])/2);
    const fit=v=>{const h=v/2;return Math.max(200,Math.min(12000,Math.floor((h<=4000?h:4000+8000*Math.log(h/4000)/Math.log(122500/4000))/50)*50))};
    const base=(t,i)=>t==='hint'?C.fullPrice:Math.max(200,Math.min(12000,C.prices[t+':'+i]??(i>={icon:176,font:125,frame:150}[t]?7000+750*(i-{icon:176,font:125,frame:150}[t]):Math.min(12000,Math.round(fit(raw(t,i))*1.2/10)*10))));
    const title=id=>{const p=String(id).split(':');return T[p[0]]?T[p[0]]+' #'+(+p[1]+1)+' '+[].concat(N[p[0]][+p[1]])[0]:id},grid=n=>{const g=el('div');g.style.cssText='display:grid;grid-template-columns:repeat('+n+',1fr);gap:6px;margin:8px 0';box.append(g);return g};
    const btn=(g,t,on,fn,col)=>{const b=xBtn(t,'',fn);b.style.cssText='margin:0;min-height:44px;border-radius:12px;color:#fff;font:800 .85rem system-ui;border:2px solid '+(on?'#fff':'transparent')+';background:'+col;g.append(b)};
    const sw=grid(2);[['Shop ON',true,'#16a34a'],['Shop OFF',false,'#e11d48']].forEach(([t,on,c])=>btn(sw,t,!!C.shop===on,()=>{if(!!C.shop!==on)xAsk('Turn shop '+(on?'ON':'OFF')+'?',{act:'coins',op:'shop',on:on})},!!C.shop===on?c:'#2a3350'));
    const drop=(list,val,fn)=>{const k=el('select');list.forEach(([v,t])=>k.append(new Option(t,v)));k.value=val;k.style.width='100%';k.style.marginTop='8px';k.onchange=()=>fn(k.value);box.append(k)};
    drop([['price','Price'],['sale','Sale'],['log','History']],S.m,v=>{S.m=v;xDraw()});
    drop(Object.entries(T),S.t,v=>{S.t=v;S.i=0;xDraw()});
    if(S.m==='log'){xRange(box,X.priceLog.filter(r=>String(r.item).split(':')[0]===S.t),'at',(o,r)=>xCard(o,title(r.item),[r.kind==='price'?'Price '+r.old+' to '+r.new:r.kind==='sale'?'Sale '+r.new+' coins: '+when(r.start)+' to '+when(r.endt):'Sale cancelled','Changed on '+when(r.at)]));return}
    const id=S.t+':'+S.i,cur0=base(S.t,S.i),sale=C.saleRaw[id],card=xCard(box,S.t==='hint'?'Hint':title(id),['Current price: '+cur0+' coins']);
    if(S.t!=='hint'){const pick=el('select');N[S.t].forEach((v,i)=>{const o=el('option','#'+(i+1)+' '+(Array.isArray(v)?v[0]:v)+' · '+base(S.t,i));o.value=i;pick.append(o)});pick.value=S.i;pick.style.width='100%';pick.onchange=()=>{S.i=+pick.value;xDraw()};card.insertBefore(pick,card.children[1])}
    const inp=(label,type)=>{card.append(el('div',label,'legend'));const x=el('input');x.type=type;card.append(x);return x};
    if(S.m==='price'){const np=inp('New price','number');card.append(xBtn('Save new price','wide go',()=>{const v=parseInt(np.value,10);if(!(v>0))return say('Enter a price');if(S.t!=='hint'&&(v<200||v>12000))return say('Price must be between 200 and 12000');xAsk(title(id)+': old price '+cur0+', new price '+v+'. Save?',{act:'coins',op:'newprice',item:id,val:v})}));return}
    const sp=inp('Sale price','number'),a=inp('Start (empty = now)','datetime-local'),b=inp('End (sale stops by itself)','datetime-local');
    card.append(xBtn('Start sale','wide go',()=>{const v=parseInt(sp.value,10),st=a.value?new Date(a.value).getTime():0,en=new Date(b.value).getTime();if(!(v>0&&v<cur0))return say('Sale price must be lower');if(S.t!=='hint'&&v<200)return say('Sale price must be at least 200');if(!(en>Math.max(st,Date.now())))return say('Choose an end date');xAsk(title(id)+': price '+cur0+', sale price '+v+', from '+(st?when(st):'now')+' to '+when(en)+'. Start?',{act:'coins',op:'newsale',item:id,val:v,start:st,end:en})}));
    box.append(el('h3','Active and coming sales'));const list=el('div');box.append(list);Object.entries(C.saleRaw).filter(([,v])=>typeof v==='number'||v.end>Date.now()).forEach(([k,v])=>xCard(list,title(k),[typeof v==='number'?v+' coins':v.p+' coins: '+when(v.start)+' to '+when(v.end)]).append(xBtn('Cancel sale','wide red',()=>xAsk('Cancel sale of '+title(k)+'?',{act:'coins',op:'endsale',item:k}))));if(list.children.length)pageIt(list);else list.append(el('p','No sale right now.'))}
  if(view==='streakrank'){const l=X.streaks.map(r=>Object.assign({live:r.last>=X.today-1?r.n:0},r)).filter(r=>r.live>=5).sort((a,b)=>b.live-a.live||b.total-a.total).slice(0,10);
    if(!l.length)box.append(el('p','No player has a 5+ day streak right now.'));l.forEach((r,i)=>xCard(box,'#'+(i+1)+' '+name(r.uid),['🔥 '+r.live+' days · 🎁 '+r.total+' boxes earned · '+r.box+' not opened']).append(xBtn('Open player','wide',()=>open1(r.uid))))}
  if(view==='remind'){const ids=X.streaks.filter(r=>r.last===X.today-1&&r.n<(parseInt(X.settings.x_skdays,10)||7)).map(r=>r.uid),mins=parseInt(X.settings.x_skmin,10)||20;
    xCard(box,ids.length+' players can lose their streak today',['They played yesterday but have not finished today.']).append(xBtn('📣 Send reminder','wide go',async()=>{if(!ids.length)return say('No players');if(!await sure('Send reminder to '+ids.length+' players?'))return;
      if(await api({noteSave:{kind:'note',title:'🔥 Keep your streak',msg:'Play '+mins+' minutes today so your streak does not break.',auto:true,to:ids}}))say('Sent')}));ids.forEach(u=>xCard(box,name(u),[gid(u)]))}
  if(view==='control'){const names={noNew:'New players stopped',noBackup:'Backup OFF',noRestore:'Restore OFF'};
    xCard(box,'Game is '+(X.maintenance?'OFF':'ON'),[X.ips.length+' blocked IPs · '+X.ccs.length+' blocked countries · '+X.temps.length+' temporary blocks']).append(xBtn('Open Game Maintenance','wide',()=>go('maint')));
    Object.keys(names).filter(k=>X.shield[k]).forEach(k=>xCard(box,'⚠️ '+names[k],[]).append(xBtn('Turn off','wide go',()=>xAsk(names[k]+': turn off?',{act:'shield',k:k,on:false}))));
    G.concat('menu').forEach((g,i)=>{const l=X.locks.filter(r=>r.g===g);if(!l.length)return;const n=i<G.length?NAMES[i]:'Game Menu';xCard(box,'🔒 '+n,[l.some(r=>r.uid==='*')?'Locked for all players':l.length+' players locked']).append(xBtn('Unlock for all','wide go',()=>xAsk('Unlock '+n+' for everyone?',{act:'glock',g:g,on:false,all:true})))});
    const on=Object.entries(X.settings).filter(e=>e[1]&&e[0]!=='x_limit');xSettings(box,on)}
  if(view==='test'){const out=el('div');box.append(xBtn('🔄 Test again','wide go',()=>xDraw()),out);
    [['Database','/health'],['Game status','/bk/status'],['Leaderboard','/lb/top'],['Notifications','/notices'],['Game script','/notice.js']].forEach(([n,u])=>{const c=xCard(out,'⏳ '+n,[u]),b=c.firstChild,t=Date.now();
      fetch(u,{cache:'no-store'}).then(r=>{b.textContent=(r.ok?'✅ ':'❌ ')+n+' · '+(Date.now()-t)+' ms'},()=>{b.textContent='❌ '+n+' · no connection'})})}
  if(view==='filter'){const mk=(t,v)=>{const l=el('label',t),i=el('input');i.type='number';i.min=0;i.value=form[t]===undefined?v:form[t];i.oninput=()=>form[t]=i.value;l.append(i);return [l,i]};
    const c=xCard(box,'Find a group of players'),a=mk('Minimum levels',0),b=mk('Maximum levels',99999),d=mk('Not seen for days (0 = any)',0),out=el('div');
    const run=()=>{out.textContent='';const cut=Date.now()-(+d[1].value||0)*864e5,l=P.filter(p=>p.levels>=(+a[1].value||0)&&p.levels<=(b[1].value===''?1e9:+b[1].value)&&(!+d[1].value||(p.last_seen||0)<cut)),ids=l.map(p=>p.uid);
      const card=xCard(out,l.length+' players found'),m=el('textarea');m.maxLength=400;m.style.width='100%';m.placeholder='Message for this group';
      card.append(m,xBtn('📣 Send message','wide go',async()=>{if(!ids.length||!m.value.trim())return say('Need players and a message');if(await sure('Send to '+ids.length+' players?')&&await api({noteSave:{kind:'note',title:'Message',msg:m.value,auto:true,to:ids}}))say('Sent')}),
        xBtn('🔒 Lock menu for group','wide red',()=>ids.length&&xAsk('Lock menu for '+Math.min(200,ids.length)+' players?',{act:'glock',g:'menu',on:true,uids:ids})));
      l.slice(0,50).forEach(p=>pCard(out,p))};
    c.append(a[0],b[0],d[0],xBtn('Search','wide go',run),xBtn('📗 Message records','wide rec',()=>msgRecords(out)));box.append(out);run()}
  if(view==='funnel'){xCard(box,'How far players go',['From the latest '+P.length+' players.']);bars([['Joined',0],['Finished 1 level',1],['Reached 10 levels',10],['Reached 50 levels',50],['Reached 200 levels',200]].map(([n,v])=>[n,P.filter(p=>p.levels>=v).length]))}
  if(view==='nobackup'){const l=P.filter(p=>p.levels>0&&!X.codes.some(c=>c.uid===p.uid)&&!X.keys.includes(p.uid));
    xCard(box,l.length+' players never made a backup',['Only players who have finished at least 1 level.']).append(xBtn('📣 Send backup reminder','wide go',async()=>{if(!l.length)return say('No players');if(!await sure('Send reminder to '+Math.min(500,l.length)+' players?'))return;
      if(await api({noteSave:{kind:'note',title:'💾 Save your progress',msg:'Open Menu, then Backup, so your levels stay safe.',auto:true,to:l.map(p=>p.uid)}}))say('Sent')}));l.forEach(p=>xCard(box,p.name,[gid(p.uid),'Levels: '+p.levels]))}
  if(view==='summary'){const d=Date.now()-864e5,n=f=>P.filter(f).length,text=['Puzzle Master summary · '+when(Date.now()),'Game: '+(X.maintenance?'OFF':'ON'),'Players: '+X.size.players,'Active in 24h: '+n(p=>p.last_seen>d),'New in 24h: '+n(p=>p.first_seen>d),'Blocked: '+n(p=>p.blocked),'Streak done today: '+X.streaks.filter(r=>r.last===X.today).length,'Reward boxes not opened: '+X.streaks.reduce((t,r)=>t+r.box,0)];
    xCard(box,'Today at a glance',text).append(xBtn('📋 Copy','wide go',()=>copyOnly(text.join('\n'))))}
  if(view==='banner')setting('banner','Home banner','Shown at the bottom of the home screen. Leave empty to remove.');
  if(view==='names')setting('bad','Blocked words in names','Separate words with commas.');
  if(view==='warn')xFind(box,()=>'',(out,p)=>{if(!p)return;pCard(out,p);const m=el('textarea');m.maxLength=400;m.style.width='100%';m.value='Please follow the game rules. Repeated misuse can lead to a block.';
    out.append(m,xBtn('⚠️ Send warning','wide red',async()=>{if(!await sure('Send warning to '+p.name+'?'))return;if(await api({noteSave:{kind:'note',title:'⚠️ Warning',msg:m.value,to:[p.uid]}}))say('Warning sent')}))});
  if(view==='unblock'){drawUnblock(box);return}
  if(view==='today'){const d=Date.now()-864e5,n=f=>X.players.filter(f).length;xCard(box,'Last 24 hours',['Active players: '+n(p=>p.last_seen>d),'New players: '+n(p=>p.first_seen>d),'Security entries: '+X.logs.filter(r=>r.at>d).length,'Admin actions: '+X.audit.filter(r=>r.at>d).length,'Blocked players now: '+n(p=>p.blocked)])}
  if(view==='alerts'){const l=X.logs.filter(r=>r.reason==='Wrong admin key');if(!l.length)box.append(el('p','No failed admin logins.'));l.forEach(r=>{xCard(box,'🔐 '+r.n+' wrong keys',[when(r.at)]);ipCard(box,r.ip,[])})}
  if(view==='db'){xCard(box,'Database records',Object.entries(X.size).map(([k,v])=>k.split('_').join(' ')+': '+v)).append(xBtn('🧹 Delete logs older than 30 days','wide red',()=>xAsk('Clean old logs?',{act:'clean'})))}
  if(view==='lock'){[['game','Game lock',['noGame']],['new','New player',['noNew']],['br','Backup and restore',['noBackup','noRestore']],['redeem','Redeem lock',['noRedeem']],['shop','Shop lock',['noShop']]].forEach(([k,n,keys])=>{const c=keys.filter(x=>X.shield[x]).length,on=c>0;
    const card=xCard(box,n+(on?' · 🔒 LOCKED':' · 🔓 OPEN'),[]);card.style.borderColor=on?'#ff5d73':'#2fe38f';const row=el('div');row.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px';
    row.append(xBtn('🔒 Lock all','wide red',()=>xAsk(n+': lock for everyone?',{act:'locks',k:k,on:true})),xBtn('🔓 Unlock all','wide go',()=>xAsk(n+': unlock for everyone?',{act:'locks',k:k,on:false})));card.append(row);
      if(k==='game'){const row2=el('div'),full=p=>X.locks.some(l=>l.g==='full'&&l.uid===p.uid);row2.style.cssText=row.style.cssText;
        const send=lock=>{if(!picked.size)return say('Select players');xAsk((lock?'Lock':'Unlock')+' the full game for '+picked.size+' selected player(s)?',{act:'glock',g:'full',on:lock,all:false,uids:[...picked]})};
        row2.append(...selState([xBtn('🔒 Lock selected','wide red',()=>send(true)),xBtn('🔓 Unlock selected','wide go',()=>send(false))],u=>X.locks.some(l=>l.g==='full'&&l.uid===u)));
        card.append(el('div','Full game lock from the splash screen, for selected players','legend'),row2);xPick(card,p=>full(p)?' 🔒':'')}})}
  if(view==='watch')xFind(box,()=>'',(out,p)=>{const card=q=>{pCard(out,q);const on=X.watch.includes(q.uid);out.append(xBtn(on?'Remove from watchlist':'👁 Add to watchlist','wide',async()=>{if(!await sure((on?'Remove ':'Add ')+q.name+(on?' from':' to')+' watchlist?'))return;if(await xLoad({act:'watch',uid:q.uid,on:!on}))say('Done')}))};
    if(p)card(p);else X.players.filter(q=>X.watch.includes(q.uid)).forEach(card)});
    if(view==='hide'){const pl=xCard(box,'Lock menu pages',['Tick pages, then choose who. A locked page will not open. New choices replace old ones for those players.']),grid=el('div',undefined,'pgg'),ch=['home','profile','achievements','leaderboard','ranks','store','redeem','backup','about','contact','terms','privacy','disclaimer'].map(n=>{const l=el('label'),i=el('input');i.type='checkbox';i.value=n;l.className='pgt';l.append(i,el('span',n[0].toUpperCase()+n.slice(1)));grid.append(l);return i});pl.append(grid);
      const acts=el('div',undefined,'pga');pl.append(acts);const go2=(all,on)=>{if(all&&!on&&X.settings.x_hide)X.clearHide=1;const pages=on?ch.filter(i=>i.checked).map(i=>i.value).join(','):'';if(on&&!pages)return say('Tick at least one page');if(!all&&!picked.size)return say('Select players');xAsk((on?'Lock ':'Unlock ')+'pages for '+(all?'ALL players':picked.size+' players')+'?',{act:'pagelock',pages:pages,all:all,uids:[...picked]})};
      acts.append(xBtn('🔒 Lock selected','wide red',()=>go2(false,true)),xBtn('Unlock selected','wide go',()=>go2(false,false)),...tagState([xBtn('Lock for ALL','wide red',()=>go2(true,true)),xBtn('Unlock ALL','wide go',()=>go2(true,false))],(X.plocks||[]).some(r=>r.uid==='all')));xPick(pl)}
  if(view==='night'){let st=X.settings;
    if(st.x_ndto&&st.x_nfrom&&st.x_nto){const end=new Date(st.x_ndto+'T00:00:00'),a=+st.x_nfrom,b=+st.x_nto;if(a>b)end.setDate(end.getDate()+1);end.setHours(b);if(Date.now()>=end.getTime())st={x_noff:'off'}} // last night is over: show OFF with empty boxes
    const on=!!(st.x_nfrom&&st.x_nto)&&st.x_noff!=='off',c=xCard(box,TITLES[view]);
    const tag=el('div',on?'● ON':'● OFF');tag.style.cssText='display:table;margin:10px 0;padding:6px 18px;border-radius:99px;font-weight:800;color:#fff;background:'+(on?'#16a34a':'#e11d48');c.append(tag,el('div',XF.night[0],'legend'));
    const F={};XF.night[1].forEach(([k,label,type])=>{if(k==='noff')return;const i=el('input');i.type=type;i.style.width='100%';i.value=st['x_'+k]||'';if(type==='number'){i.min=0;i.max=23}c.append(el('div',label,'legend'),i);F[k]=i});
    const put=async(v,msg)=>{memo.clear();okAt=Date.now();const x=await send({sec:Object.assign({act:'night'},v)});memo.clear();if(x){X=x;xAt=Date.now();say(msg);xDraw()}};
    const row=el('div');row.style.cssText='display:flex;gap:10px;margin:14px 0 0';c.append(row);
    [['Turn ON','#16a34a',async()=>{const v={};for(const k in F)v[k]=F[k].value;const a=Number(v.nfrom),b=Number(v.nto);
        if(v.nfrom===''||v.nto===''||!(a>=0&&a<=23&&b>=0&&b<=23)||a===b)return say('Enter two different hours from 0 to 23');
        if(v.ndfrom&&v.ndto&&v.ndto<v.ndfrom)return say('To date cannot be before From date');
        if(await sure('Turn Night Lock ON?',(v.ndfrom||'Now')+' to '+(v.ndto||'no end')+', '+a+':00 to '+b+':00'))await put(v,'Night Lock ON')}],
     ['Turn OFF','#e11d48',async()=>{if(await sure('Turn Night Lock OFF?','Date and hours will be cleared.'))await put({off:true},'Night Lock OFF')}]].forEach(([t,col,fn])=>{const b=xBtn(t,'wide',fn);b.style.cssText='flex:1;margin:0;min-height:50px;text-align:center;color:#fff';b.style.setProperty('background',col,'important');row.append(b)})}
  if(XF[view]&&view!=='hide'&&view!=='night'){const [hint,fields]=XF[view],c=xCard(box,TITLES[view],view==='challenge'||view==='streak'||view==='limit'?[hint]:[hint,'Leave empty and save to turn off.']),inputs=fields.map(([k,label,type])=>{const i=el(type==='area'?'textarea':'input');if(type!=='area')i.type=type;i.style.width='100%';i.value=X.settings['x_'+k]||'';c.append(el('div',label,'legend'),i);return [k,i]});
    const save=async off=>{if(!await sure((off?'Turn off ':'Apply ')+TITLES[view]+'?','This applies to all players.'+(off?'':'\n\n'+inputs.map(([k,i])=>k+': '+(i.value||'(empty)')).join('\n'))))return;for(const [k,i] of inputs)if(!await xLoad({act:'set',k:'x_'+k,v:off?'':i.value}))return;say(off?'Turned off':'Saved')};
    if(fields.length)c.append(xBtn('Save and apply','wide go',()=>save(false)));

    const ok={challenge:'dcoff',streak:'skoff'}[view];if(ok){const box2=inputs.find(x=>x[0]===ok),off=String(X.settings['x_'+ok]||'').trim().toLowerCase()==='off';
      if(box2){box2[1].previousSibling.hidden=box2[1].hidden=true}
      const row=el('div');row.style.cssText='display:flex;gap:10px;margin:12px 0';c.insertBefore(row,c.children[1]);[['ON','',!off,'#16a34a'],['OFF','off',off,'#e11d48']].forEach(([t,v,sel,col])=>{const b=xBtn((sel?'● ':'')+t,'wide',async()=>{if(await sure('Turn '+t+'?','This applies to all players.')&&await xLoad({act:'set',k:'x_'+ok,v:v}))say('Turned '+t)});b.style.background=sel?col:'#2a3350';b.style.color='#fff';b.style.cssText+=';flex:1;margin:0;min-height:48px;text-align:center';row.append(b)})}if(view!=='challenge'&&view!=='streak'&&view!=='limit')c.append(xBtn('Turn off','wide red',()=>save(true)));
    const nm=u=>(X.players.find(p=>p.uid===u)||{}).name||gid(u);
    if(view==='poll'){const l=X.answers.filter(a=>a.q==='poll:'+X.settings.x_poll);xCard(box,'Results',['Yes: '+l.filter(a=>a.a==='Yes').length,'No: '+l.filter(a=>a.a==='No').length].concat(l.map(a=>nm(a.uid)+': '+a.a)))}
    if(view==='feedback'){const l=X.answers.filter(a=>a.q.startsWith('fb:'));xCard(box,'💬 Player answers ('+l.length+')',['Question: '+(X.settings.x_feedback||'Feedback is off')]);pagedList(box,l,a=>nm(a.uid)+' '+gid(a.uid)+' '+a.a,a=>a.at,(c,a)=>c.append(el('b','👤 '+nm(a.uid)),el('div',gid(a.uid)+NL+NL+'“'+a.a+'”'+NL+NL+'🕒 '+full(a.at))))}}
  if(view==='bulk'){const r=el('input');r.placeholder='Block reason';box.append(r);xPick(box);
    [['Block selected','red',true],['Unblock selected','go',false]].forEach(([t,c,on])=>box.append(xBtn(t,'wide '+c,()=>picked.size?xAsk(t+'?',{act:'bulk',uids:[...picked],on:on,reason:r.value}):say('Select players'))))}}
$('pdfOne').onclick=async()=>{if(!cur)return;const x=await api({sec:{}});if(!x)return;X=x;const p=x.players.find(q=>q.uid===cur.uid);if(!p)return say('Player not found');pdf([p],'Player Report: '+p.name)};
$('menuQ').oninput=()=>{const q=$('menuQ').value.trim().toLowerCase();$('menu').querySelectorAll('button').forEach(b=>b.hidden=!!q&&!b.textContent.toLowerCase().includes(q));
  $('menu').querySelectorAll('.mh').forEach(h=>{let n=h.nextElementSibling,any=false;while(n&&!n.classList.contains('mh')){if(n.dataset.go&&!n.hidden)any=true;n=n.nextElementSibling}h.hidden=!any})};
$('menuBtn').onclick=()=>menu(true);$('shade').onclick=()=>menu(false);
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));
setTimeout(()=>{$('dupBtn').dataset.go='dup';const m=$('menu'),find=k=>m.querySelector('[data-go="'+k+'"]');
  [['Main','home control summary today'],['Players','players active top idle fresh zero watch pnote multi filter'],['Backup','abk bkrep nobackup'],['Restore','moves bin unblock'],['R Keys','ark'],
  ['Maintenance','maint health db test update night'],['Security','dup blocked lock locked temp bulk fake ipx ccb cheat shield alerts audit names'],['Messages','notes adv greet later welcome warn reads banner rules party poll feedback remind limit'],
  ['Game','board glock mlock hide challenge theme count'],['Rewards & Shop','store coins r7 redeem gift streak streakctl streakrank'],['Reports','activity graphs stats levels starm towns geo keep sess feed funnel export']]
  .forEach(([t,keys])=>{const list=keys.split(' ').map(find).filter(Boolean);if(list.length)m.append(el('h4',t,'mh'),...list)});
  m.append($('logout'))},0);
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
  r.onclick=()=>askAction('Restore '+p.name+'?','The player gets access again.',act('restore','Player restored'));d.onclick=()=>askAction('Delete '+p.name+' for ever?','This cannot be undone.',act('erase','Player deleted'));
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
// auto refresh off: setInterval(()=>{if(key&&!document.hidden&&!$('app').hidden&&(view==='home'||view==='activity'))refresh(true)},15000);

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
  const id = short(b.id, '(PM|PT)'), keys = await rsKeys(ip, b.dk);
  const k = await db.prepare('SELECT uid,k,created FROM akeys WHERE k=?').bind(short(b.key, 'RK')).first();
  if (!k || k.uid.slice(0, 12).toUpperCase() !== id) {
    const mine = await rsMine(db, b.cur); if (mine) return mine;
    const until = await blockedUntil(db, keys); if (until) return fail('blocked', { until });
    return k ? rsOther(db, b.cur) : rsWrong(db, keys);
  }
  if (Date.now() > k.created + RKEY_LIFE) return fail('expired');
  await db.prepare("DELETE FROM bin WHERE uid=? AND reason='Replaced after restore'").bind(k.uid).run();
  const blocked = await playerBlocked(db, k.uid); if (blocked) return blocked;
  const used = await db.prepare('DELETE FROM akeys WHERE uid=? RETURNING uid').bind(k.uid).all();
  if (!used.results.length) return fail('wrong');
  await db.prepare('UPDATE owners SET dk=? WHERE uid=?').bind(await sha(b.dk), k.uid).run(); // old phone loses access
  await db.prepare('UPDATE codes SET status=3 WHERE uid=? AND status<>2').bind(k.uid).run();
  const temp = isUid(b.cur) ? await db.prepare('SELECT name FROM owners WHERE uid=?').bind(b.cur).first() : null;
  const who = await db.prepare('SELECT name FROM owners WHERE uid=?').bind(k.uid).first();
  const usedAt = Date.now();
  await history(db,k.uid,'rkey',{action:'Used to restore',status:'Used',name:who && who.name,tempName:temp && temp.name,tempId:temp ? 'PM-' + b.cur.slice(0,12).toUpperCase() : '',device:String(b.dev || b.device || '').slice(0,160),place:String(b.place || '').slice(0,160),country:String(b.cc || '').slice(0,3),keyRef:(await sha(String(k.k))).slice(-12).toUpperCase(),keyCreated:k.created,at:usedAt});
  await history(db,k.uid,'restore',{mode:'key',restoredAt:usedAt,deviceType:'device_to_device',device:String(b.dev || b.device || '').slice(0,160),place:String(b.place || '').slice(0,160),tempName:temp && temp.name,tempId:temp ? 'PM-' + b.cur.slice(0,12).toUpperCase() : '',keyRef:(await sha(String(k.k))).slice(-12).toUpperCase()});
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
  if (own) name = own.name; // a backup never renames: only the Change name button does
  const changingName = false;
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
  const keys = await rsKeys(ip, b.dk);
  const mine = await rsMine(db, b.cur); if (mine) return { res: mine };
  const until = await blockedUntil(db, keys);
  if (until) return { res: fail('blocked', { until }) };
  const c = await db.prepare('SELECT * FROM codes WHERE h=?').bind(await sha(secret)).first();
  if (c) { const blocked = await playerBlocked(db, c.uid); if (blocked) return { res: blocked }; const perm=await permissions(db,c.uid); if(perm.restore_block_until>Date.now()) return {res:fail('restore_blocked',{until:perm.restore_block_until})}; }
  if (!given) return { res: fail('needid') };
  if (!c) return { res: await rsWrong(db, keys) };
  if (c.uid.slice(0, 12).toUpperCase() !== given) return { res: await rsOther(db, b.cur) };
  if (c.mode === 'move' && !given) return { res: fail('needid') };
  if (c.mode === 'move' && isUid(b.dk) && await sha(b.dk) === c.dk_old) return { res: fail('samedevice') };
  if (c.mode === 'self') {
    const saved = JSON.parse(c.fp), now = isFp(b.fp) ? b.fp : [];
    const sameApp = isUid(b.dk) && await sha(b.dk) === c.dk_old;   // same app data
    if (!sameApp && saved.filter((x, i) => x === now[i]).length < 5) return { res: fail('device') };   // after a reinstall the phone details must all match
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
  return reply({ ok: true, rel: same ? '' : await newTc(db, c.k), h: same ? await savedHint(db, c.uid) : null });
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
async function savedHint(db, uid) { // hints travel with the account
  const x = await db.prepare('SELECT data FROM cloud WHERE uid=?').bind(uid).first();
  try { return JSON.parse(x.data).hint || null; } catch { return null; }
}
async function done(db, b) {     // new device
  const c = await codeById(db, b.k);
  if (!c || c.dk_new !== await sha(String(b.dk))) return fail('wrong');
  if (b.poll) {
    if (c.status !== 2) return fail(OPEN_STEPS.includes(c.status) ? 'waiting' : 'wrong');
    await dropTemp(db, b.cur, b.dk, c.uid);
    return reply({ ok: true, d: { v: 3, u: c.uid, n: c.name, a: c.name_at, i: c.created, x: c.created + CODE_LIFE, k: c.k, g: JSON.parse(c.g), m: c.mode, f: null, h: await savedHint(db, c.uid) } });
  }
  if (c.status !== 4 || c.tc !== await sha(short(b.code, 'AC'))) return fail('wrong');
  if (Date.now() > c.tc_x) return fail('expired');
  const ls = await nextStep(db, c, 'LS', 5);
  return ls ? reply({ ok: true, ls }) : fail('used');
}

const ROUTES = { '/bk/name': nameCheck, '/bk/player': player, '/bk/save': save, '/bk/coins': coins, '/bk/admin': admin, '/bk/ping': ping, '/bk/load': load, '/bk/key': newKey, '/bk/recover': recover, '/bk/create': create, '/bk/update': update, '/bk/check': check, '/bk/confirm': confirm, '/bk/rel': rel, '/bk/transfer': transfer, '/bk/done': done };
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
    const ip = request.headers.get('CF-Connecting-IP') || '';
    if (request.method === 'POST' && !allowed.includes(origin)) {
      try { await secLog(env.DB, ip, '', 'Fake website / script', path); } catch (_) {}
      return reply({ error: 'denied' }, 403);
    }
    if (request.method === 'GET' && path === '/admin') return new Response(PAGE, { headers: { 'Content-Type': 'text/html;charset=utf-8' } });
    if (request.method === 'GET' && path === '/notice.js') return new Response(CLIENT, { headers: { 'Content-Type': 'text/javascript;charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' } });
    const notices = request.method === 'GET' && path === '/notices';
    const board = request.method === 'GET' && (path === '/lb/top' ? 0 : path === '/lb/previous' ? 1 : null);
    const health = request.method === 'GET' && path === '/health';
    const maintenance = request.method === 'GET' && path === '/bk/status';
    const route = request.method === 'POST' && Object.hasOwn(ROUTES, path) && ROUTES[path];
    if (!notices && !health && !maintenance && !route && !Number.isInteger(board)) return reply({ error: 'not found' }, 404);
    try {
      if (!ready) {
        // Full setup runs only once; each cold start makes just 1 small query.
        const MARK = 'v' + SCHEMA.length + '-1';
        const done = await env.DB.prepare('SELECT v FROM schema_mark WHERE v=?').bind(MARK).first().catch(() => null);
        if (!done) {
          for (const q of SCHEMA) await env.DB.prepare(q).run();
          try { await env.DB.prepare('ALTER TABLE player_control ADD COLUMN first_seen INTEGER').run(); } catch (_) {}
          try { await env.DB.prepare('ALTER TABLE lb_admin ADD COLUMN hidden_at INTEGER').run(); } catch (_) {}
          try { await env.DB.prepare('ALTER TABLE notices ADD COLUMN target TEXT').run(); } catch (_) {}
          await env.DB.prepare('UPDATE player_control SET first_seen=last_seen WHERE first_seen IS NULL AND last_seen IS NOT NULL').run();
          await env.DB.prepare('CREATE TABLE IF NOT EXISTS schema_mark (v TEXT PRIMARY KEY)').run();
          await env.DB.prepare('INSERT OR IGNORE INTO schema_mark (v) VALUES (?)').bind(MARK).run();
        }
        ready = true;
      }
      if (Number.isInteger(board)) return await top(env.DB, week() - board);
      if (notices) return await publicNotices(env.DB, new URL(request.url).searchParams);
      if (health) return reply({ ok: true, db: true });
      if (maintenance) return await maintenanceStatus(env.DB, new URL(request.url).searchParams);
      const text = await request.text();
      if (text.length > MAX_BODY) return fail('bad');
      let body;
      try { body = JSON.parse(text); } catch { return fail('bad'); }
      const stop = await guard(env.DB, path, body || {}, ip, (request.cf && request.cf.country) || request.headers.get('CF-IPCountry') || 'XX');
      if (stop) return stop;
      const res = await route(env.DB, { ...(body || {}), cc: request.headers.get('CF-IPCountry') || '', dev: deviceOf(request), place: placeOf(request) }, ip, env);
      const out = await res.clone().json().catch(() => null);
      const why = out && !out.ok && { denied: 'Wrong admin key', owner: 'Someone else\'s Game ID', bad: 'Broken / fake data' }[out.error];
      if (why) await secLog(env.DB, ip, body && body.uid, why, path);
      if (out && out.ok && (path === '/bk/ping' || path === '/bk/player') && isUid(body && body.uid)) {
        const cf = request.cf || {};
        await env.DB.prepare('INSERT OR REPLACE INTO geo (uid,cc,region,city,ip,at) VALUES (?,?,?,?,?,?)')
          .bind(body.uid, cf.country || request.headers.get('CF-IPCountry') || 'XX', cf.region || '', cf.city || '', ip, Date.now()).run();
        await env.DB.prepare('INSERT OR REPLACE INTO seen_ip (uid,ip,city,at) VALUES (?,?,?,?)').bind(body.uid, ip, cf.city || '', Date.now()).run();
      }
      if (path === '/bk/ping' && out) {
        const lk = (await env.DB.prepare('SELECT k FROM shield WHERE v=1').all()).results.map(x => x.k);
        if (isUid(body && body.uid)) { // this player's own shop / redeem block
          const me = await blocks(env.DB, body.uid);
          if (me.shop) lk.push('noShop');
          if (await env.DB.prepare("SELECT 1 FROM game_lock WHERE uid=? AND g='full' AND at>unixepoch()*1000-5184000000").bind(body.uid).first()) lk.push('noGame');
          if (me.red > Date.now() || me.gen > Date.now()) lk.push('noRedeem');
        }
        return reply({ ...out, lk }, res.status);
      }
      return res;
    } catch (e) {
      console.log(e.message);
      return reply({ ok: false, db: !!env.DB && ready, error: 'server' }, 500);
    }
  }
};
