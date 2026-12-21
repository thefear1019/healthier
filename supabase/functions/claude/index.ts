// Supabase Edge Function "claude": keeps ANTHROPIC_API_KEY secret and only answers signed-in, allowed users.
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });
const MODEL = Deno.env.get('CLAUDE_MODEL') || 'claude-opus-5-5';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return reply(401, { error: 'not_signed_in' });
  const email = String(user.email || '').toLowerCase();
  const list = (name: string) => (Deno.env.get(name) || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  // ALLOWED_EMAILS: if set, only these accounts can use Claude. Leave empty to let anyone who signs in use it.
  const allowed = list('ALLOWED_EMAILS');
  if (allowed.length && !allowed.includes(email)) return reply(403, { error: 'not_granted' });
  // Daily limit per person (DAILY_LIMIT, default 20 Claude requests a day). UNLIMITED_EMAILS skip it (put your own email there).
  if (!list('UNLIMITED_EMAILS').includes(email)) {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: own } = await admin.from('user_limits').select('daily_limit').eq('user_id', user.id).maybeSingle();
    const limit = own ? own.daily_limit : Number(Deno.env.get('DAILY_LIMIT') || 20);
    if (limit === 0) return reply(403, { error: 'not_granted' });
    const { data: used, error } = await admin.rpc('bump_usage', { p_user: user.id });
    if (error) return reply(500, { error: 'server_error', detail: 'usage table missing: run supabase/setup.sql' });
    if (used > limit) return reply(429, { error: 'daily_limit', limit });
  }

  const { messages, json, tier } = await req.json().catch(() => ({}));
  if (!Array.isArray(messages) || !messages.length) return reply(400, { error: 'no_messages' });

  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: tier === 'complex' ? 'high' : 'medium' },
      system: json ? 'Reply with one valid JSON object only. No markdown fences, no text before or after it.' : undefined,
      messages,
    } as any);
    if (response.stop_reason === 'refusal') return reply(422, { error: 'refused' });
    const text = response.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
    return reply(200, { text });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return reply(429, { error: 'rate_limited' });
    if (e instanceof Anthropic.AuthenticationError) return reply(500, { error: 'bad_api_key' });
    if (e instanceof Anthropic.APIError) return reply(502, { error: 'claude_error', detail: e.message });
    return reply(500, { error: 'server_error' });
  }
});
