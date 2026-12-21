// Supabase Edge Function "admin": only emails in ADMIN_EMAILS can use it.
// Lets the owner see people, daily Claude use and suggestions, and set a person's daily limit (0 blocks them).
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); // Malaysia date

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!;
  const sb = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return reply(401, { error: 'not_signed_in' });
  const admins = (Deno.env.get('ADMIN_EMAILS') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!admins.includes(String(user.email || '').toLowerCase())) return reply(403, { error: 'not_admin' });

  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { action, user_id, limit, id, done } = await req.json().catch(() => ({}));

  if (action === 'whoami') return reply(200, { admin: true });

  if (action === 'overview') {
    const users: any[] = [];
    for (let page = 1; page < 50; page++) {
      const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return reply(500, { error: error.message });
      users.push(...data.users);
      if (data.users.length < 1000) break;
    }
    const since = new Date(Date.now() - 6 * 86400e3 + 8 * 3600e3).toISOString().slice(0, 10);
    const [{ data: usage }, { data: limits }, { data: sugg }, { data: meals }] = await Promise.all([
      db.from('usage').select('user_id,day,n').gte('day', since),
      db.from('user_limits').select('user_id,daily_limit'),
      db.from('suggestions').select('id,email,text,created_at,done').order('created_at', { ascending: false }).limit(200),
      db.from('entries').select('user_id').like('id', 'm-%'),
    ]);
    const mealCount: Record<string, number> = {};
    (meals || []).forEach((r: any) => { mealCount[r.user_id] = (mealCount[r.user_id] || 0) + 1; });
    const lim: Record<string, number> = {};
    (limits || []).forEach((r: any) => { lim[r.user_id] = r.daily_limit; });
    const t = today();
    const people = users.map((u) => {
      const mine = (usage || []).filter((r: any) => r.user_id === u.id);
      return {
        id: u.id, email: u.email, created: u.created_at, last: u.last_sign_in_at,
        today: mine.filter((r: any) => r.day === t).reduce((a: number, r: any) => a + r.n, 0),
        week: mine.reduce((a: number, r: any) => a + r.n, 0),
        meals: mealCount[u.id] || 0,
        limit: u.id in lim ? lim[u.id] : null,
      };
    }).sort((a, b) => b.week - a.week || String(b.last).localeCompare(String(a.last)));
    return reply(200, { people, suggestions: sugg || [], defaultLimit: Number(Deno.env.get('DAILY_LIMIT') || 20) });
  }

  if (action === 'set_limit' && user_id) {
    const r = limit === null || limit === '' || limit === undefined
      ? await db.from('user_limits').delete().eq('user_id', user_id)
      : await db.from('user_limits').upsert({ user_id, daily_limit: Math.max(0, Math.round(Number(limit))) });
    return r.error ? reply(500, { error: r.error.message }) : reply(200, { ok: true });
  }
  if (action === 'reset_today' && user_id) {
    const r = await db.from('usage').delete().eq('user_id', user_id).eq('day', today());
    return r.error ? reply(500, { error: r.error.message }) : reply(200, { ok: true });
  }
  if (action === 'suggestion_done' && id) {
    const r = await db.from('suggestions').update({ done: !!done }).eq('id', id);
    return r.error ? reply(500, { error: r.error.message }) : reply(200, { ok: true });
  }
  if (action === 'suggestion_delete' && id) {
    const r = await db.from('suggestions').delete().eq('id', id);
    return r.error ? reply(500, { error: r.error.message }) : reply(200, { ok: true });
  }
  return reply(400, { error: 'unknown_action' });
});
