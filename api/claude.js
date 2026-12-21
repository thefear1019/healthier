// Server-side Claude call. Keeps ANTHROPIC_API_KEY secret and only answers signed-in, allowed users.
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // reads ANTHROPIC_API_KEY
const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';

async function getUser(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: auth, apikey: process.env.SUPABASE_ANON_KEY },
  });
  return r.ok ? r.json() : null;
}

function allowed(email) {
  const list = (process.env.ALLOWED_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return !list.length || list.includes(String(email || '').toLowerCase());
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const user = await getUser(req);
  if (!user) return res.status(401).json({ error: 'not_signed_in' });
  if (!allowed(user.email)) return res.status(403).json({ error: 'not_granted' });

  const { messages, json, tier } = req.body || {};
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'no_messages' });

  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: tier === 'complex' ? 'high' : 'medium' },
      system: json
        ? 'Reply with one valid JSON object only. No markdown fences, no text before or after it.'
        : undefined,
      messages,
    });
    if (response.stop_reason === 'refusal') return res.status(422).json({ error: 'refused' });
    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
    res.status(200).json({ text });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'rate_limited' });
    if (e instanceof Anthropic.AuthenticationError) return res.status(500).json({ error: 'bad_api_key' });
    if (e instanceof Anthropic.APIError) return res.status(502).json({ error: 'claude_error', detail: e.message });
    res.status(500).json({ error: 'server_error' });
  }
}
