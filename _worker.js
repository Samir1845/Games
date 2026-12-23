// NexPlay download counter. Needs a D1 database bound with the variable name DB.
const GAMES = ['puzzle-master', 'pipe-master'];
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/count') return env.ASSETS.fetch(request);
    if (!env.DB) return json({ error: 'D1 binding DB is missing' }, 500);
    try {
      await env.DB.batch([
        env.DB.prepare('CREATE TABLE IF NOT EXISTS counts (game TEXT PRIMARY KEY, n INTEGER NOT NULL)'),
        env.DB.prepare('CREATE TABLE IF NOT EXISTS installs (game TEXT NOT NULL, uid TEXT NOT NULL, PRIMARY KEY (game, uid))')
      ]);
      if (request.method === 'POST') {
        const origin = request.headers.get('origin');
        if (origin && origin !== url.origin) return json({ error: 'forbidden' }, 403);
        const g = url.searchParams.get('g');
        if (!GAMES.includes(g)) return json({ error: 'unknown game' }, 400);
        // one browser = one id. The cookie wins, so clearing only localStorage does not count again.
        const saved = (request.headers.get('cookie') || '').match(/(?:^|;\s*)nx_uid=([\w-]{16,64})/);
        const uid = saved ? saved[1] : url.searchParams.get('u');
        if (!/^[\w-]{16,64}$/.test(uid || '')) return json({ error: 'bad id' }, 400);
        // +1 only when this id has never installed this game
        await env.DB.batch([
          env.DB.prepare('INSERT OR IGNORE INTO installs (game, uid) VALUES (?1, ?2)').bind(g, uid),
          env.DB.prepare('INSERT INTO counts (game, n) SELECT ?1, 1 WHERE changes() > 0 ON CONFLICT(game) DO UPDATE SET n = n + 1').bind(g)
        ]);
        const row = await env.DB.prepare('SELECT n FROM counts WHERE game = ?1').bind(g).first();
        const res = json({ n: row ? row.n : 0 });
        res.headers.set('set-cookie', `nx_uid=${uid}; Path=/; Max-Age=34560000; Secure; HttpOnly; SameSite=Lax`);
        return res;
      }
      const { results } = await env.DB.prepare('SELECT game, n FROM counts').all();
      const out = Object.fromEntries(GAMES.map(g => [g, 0]));
      for (const r of results) out[r.game] = r.n;
      return json(out);
    } catch (e) {
      return json({ error: 'counter unavailable' }, 500);
    }
  }
};
