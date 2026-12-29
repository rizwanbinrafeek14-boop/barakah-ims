// Supabase Edge Function: read a customer enquiry (photos, screenshots or a PDF) with Claude.
// Deploy:   supabase functions deploy extract-enquiry
// Secret:   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...      (stored in Supabase, never in the website)
// Only signed-in managers and admins may call it. See DEPLOY.md.
// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno;
const MODEL: string = D?.env?.get('ANTHROPIC_MODEL') || 'claude-sonnet-5-5';
const MAX_FILES = 8;
const MAX_BYTES = 12 * 1024 * 1024; // total base64 payload

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const SYSTEM = `You read customer enquiries (RFQs) for a trading company that supplies valves, pipes, fittings, flanges, fasteners, electrical and safety items in Saudi Arabia.
Extract every line item the customer wants quoted, in order.
Rules:
- "desc": copy the customer's wording EXACTLY, including size, material, grade, class, schedule, standard and any spec text. If one item's description wraps over several lines or cells, join it into one line. Never invent, translate, shorten or "correct" it.
- If a row is bilingual (English and Arabic), keep the English description only.
- "qty": a number. If missing, use 1. "unit": PCS, MTR, KG, SET, BOX, ROLL or LENGTH when you can tell, otherwise the unit as written, otherwise PCS.
- Ignore letterheads, addresses, page numbers, column headings, totals, notes, terms and signatures.
- Also return, if visible: client company name, the customer's RFQ / reference number, and the reply-by date (ISO yyyy-mm-dd).
- If something is unreadable, still include the line with your best reading and set "unsure": true for it.
Always answer by calling the submit_items tool.`;

const TOOL = {
  name: 'submit_items',
  description: 'Return the extracted enquiry.',
  input_schema: {
    type: 'object',
    properties: {
      client: { type: 'string' }, reference: { type: 'string' }, reply_by: { type: 'string' },
      items: { type: 'array', items: { type: 'object', properties: { desc: { type: 'string' }, qty: { type: 'number' }, unit: { type: 'string' }, unsure: { type: 'boolean' } }, required: ['desc', 'qty', 'unit'] } },
    },
    required: ['items'],
  },
};

interface InFile { media_type: string; data: string }

export async function handle(req: Request, env: { get(k: string): string | undefined }, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const key = env.get('ANTHROPIC_API_KEY');
  if (!key) return json({ error: 'not_configured', message: 'ANTHROPIC_API_KEY is not set on this function.' }, 501);

  // Who is calling? Must be a signed-in manager/admin.
  const auth = req.headers.get('Authorization') || '';
  const url = env.get('SUPABASE_URL'), anon = env.get('SUPABASE_ANON_KEY');
  if (!url || !anon || !auth) return json({ error: 'unauthorized' }, 401);
  const u = await fetchImpl(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: anon } });
  if (!u.ok) return json({ error: 'unauthorized' }, 401);
  const uid = (await u.json()).id as string;
  const p = await fetchImpl(`${url}/rest/v1/profiles?id=eq.${uid}&select=role,status`, { headers: { Authorization: auth, apikey: anon } });
  const prof = p.ok ? (await p.json())[0] : null;
  if (!prof || prof.status === 'inactive' || !['admin', 'manager'].includes(prof.role)) return json({ error: 'forbidden' }, 403);

  let body: { files?: InFile[] };
  try { body = await req.json(); } catch { return json({ error: 'bad_request' }, 400); }
  const files = (Array.isArray(body?.files) ? body.files : []).slice(0, MAX_FILES);
  if (!files.every((f) => typeof f?.data === 'string' && typeof f.media_type === 'string')) return json({ error: 'bad_request', message: 'Bad file.' }, 400);
  if (!files.length) return json({ error: 'bad_request', message: 'No files.' }, 400);
  if (files.reduce((a, f) => a + f.data.length, 0) > MAX_BYTES) return json({ error: 'too_large', message: 'Files are too large. Use fewer or smaller pages.' }, 413);

  const content = files.map((f) => f.media_type === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data } }
    : { type: 'image', source: { type: 'base64', media_type: f.media_type, data: f.data } });
  content.push({ type: 'text', text: 'Extract the enquiry items from the attached file(s).' } as never);

  const r = await fetchImpl('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 16000, system: SYSTEM, tools: [TOOL], tool_choice: { type: 'tool', name: 'submit_items' }, messages: [{ role: 'user', content }] }),
  });
  if (!r.ok) return json({ error: 'ai_failed', status: r.status, message: (await r.text()).slice(0, 300) }, 502);
  const out = await r.json();
  // cut off part-way: a short list would look complete, so say so instead
  if (out.stop_reason === 'max_tokens') return json({ error: 'ai_failed', message: 'This enquiry has too many items to read at once. Upload fewer pages at a time.' }, 502);
  const tu = (out.content || []).find((c: { type: string }) => c.type === 'tool_use');
  if (!tu) return json({ error: 'ai_failed', message: 'No result from the model.' }, 502);
  const inp = tu.input || {};
  const items = (Array.isArray(inp.items) ? inp.items : [])
    .map((i: { desc?: string; qty?: number; unit?: string; unsure?: boolean }) => ({ desc: String(i.desc || '').trim(), qty: Number(i.qty) > 0 ? Number(i.qty) : 1, unit: String(i.unit || 'PCS').trim().toUpperCase() || 'PCS', unsure: !!i.unsure }))
    .filter((i: { desc: string }) => i.desc.length > 1);
  return json({ items, client: inp.client || null, reference: inp.reference || null, reply_by: /^\d{4}-\d{2}-\d{2}$/.test(inp.reply_by || '') ? inp.reply_by : null });
}

if (D?.serve) D.serve((req: Request) => handle(req, D.env));
