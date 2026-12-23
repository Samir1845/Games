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
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS counts (game TEXT PRIMARY KEY, n INTEGER NOT NULL)').run();
      if (request.method === 'POST') {
        const origin = request.headers.get('origin');
        if (origin && origin !== url.origin) return json({ error: 'forbidden' }, 403);
        const g = url.searchParams.get('g');
        if (!GAMES.includes(g)) return json({ error: 'unknown game' }, 400);
        const row = await env.DB.prepare(
          'INSERT INTO counts (game, n) VALUES (?1, 1) ON CONFLICT(game) DO UPDATE SET n = n + 1 RETURNING n'
        ).bind(g).first();
        return json({ n: row.n });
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
