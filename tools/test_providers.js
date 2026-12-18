// Offline test: fake HTTP responses shaped like each real API, check the parsed meters and edge cases.
process.env.CAPY_NO_CLI_AUTO = '1';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-'));
const providers = require('../src/providers');
const P = providers.byType;
const { DEFAULT_REMAIN_TIERS, DEFAULT_BILLING_DAYS, parseRemainTiers, parseBillingDays, resolveNextBillingDate, createAlertTracker, createBillingTracker } = require('../src/alerts');

let routes = [];
global.fetch = async (url, opts = {}) => {
  const r = routes.find(rt => (typeof rt.match === 'function' ? rt.match(url, opts) : url.includes(rt.match)));
  if (!r) return { ok: false, status: 404, text: async () => '{"message":"no route ' + url + '"}' };
  const body = typeof r.body === 'function' ? r.body(url, opts) : r.body;
  return { ok: (r.status || 200) < 400, status: r.status || 200, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
};

const now = Date.now();
fs.writeFileSync(path.join(tmp, 'claude.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'x', expiresAt: now + 1e6, subscriptionType: 'max' } }));
fs.writeFileSync(path.join(tmp, 'claude-401.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'bad', expiresAt: now + 1e6, subscriptionType: 'pro' } }));
fs.writeFileSync(path.join(tmp, 'codex.json'), JSON.stringify({ tokens: { access_token: 'x', account_id: 'acc' } }));
fs.writeFileSync(path.join(tmp, 'gemini.json'), JSON.stringify({ access_token: 'x', expiry_date: now + 1e6, refresh_token: 'r' }));
fs.writeFileSync(path.join(tmp, 'gemini-inelig.json'), JSON.stringify({ access_token: 'y', expiry_date: now + 1e6, refresh_token: 'r2' }));
const mockBrain = path.join(tmp, 'brain');
const mockLogDir = path.join(mockBrain, 'conv-1', '.system_generated', 'logs');
fs.mkdirSync(mockLogDir, { recursive: true });
fs.writeFileSync(path.join(mockLogDir, 'transcript.jsonl'), [
  JSON.stringify({ type: 'USER_INPUT', created_at: new Date(now - 3600e3).toISOString() }),
  JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: new Date(now - 2 * 3600e3).toISOString(), input_tokens: 100000, output_tokens: 5000, cache_read_tokens: 400000 }),
  JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: new Date(now - 10 * 3600e3).toISOString(), input_tokens: 50000, output_tokens: 2000, cache_read_tokens: 200000 }),
  JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: new Date(now - 3 * 86400e3).toISOString(), input_tokens: 20000, output_tokens: 1000, cache_read_tokens: 0 }),
].join('\n'));

const vercelPeriodStart = now - 10 * 86400e3;
const vercelPeriodEnd = now + 20 * 86400e3;
routes = [
  { match: (u, o) => u.includes('api.anthropic.com/api/oauth/usage') && o.headers.Authorization === 'Bearer bad', status: 401, body: { error: { message: 'expired' } } },
  { match: 'api.anthropic.com/api/oauth/usage', body: { five_hour: { utilization: 76, resets_at: new Date(now + 7e6).toISOString() }, seven_day: { utilization: 41, resets_at: new Date(now + 2e8).toISOString() }, seven_day_opus: { utilization: 18, resets_at: null }, seven_day_oauth_apps: null, extra_usage: { is_enabled: true, used_credits: 250, monthly_limit: 5000 } } },
  { match: 'claude.ai/api/organizations/org-1/usage', body: { five_hour: { utilization: 55, resets_at: new Date(now + 3e6).toISOString() } } },
  { match: 'claude.ai/api/organizations', body: [{ uuid: 'org-1', capabilities: ['chat', 'claude_pro'] }] },
  { match: 'chatgpt.com/backend-api/wham/usage', body: (u, o) => { if (o.headers['ChatGPT-Account-Id'] !== 'acc') throw new Error('no acct'); return { plan_type: 'plus', rate_limit: { allowed: true, limit_reached: false, primary_window: { used_percent: 12, limit_window_seconds: 18000, reset_after_seconds: 3600, reset_at: Math.floor(now / 1000) + 3600 }, secondary_window: { used_percent: 63, limit_window_seconds: 604800, reset_after_seconds: 400000, reset_at: Math.floor(now / 1000) + 400000 } }, code_review_rate_limit: { primary_window: { used_percent: 25, limit_window_seconds: 604800 } }, credits: { has_credits: false } }; } },
  { match: (u, o) => u.includes('v1internal:loadCodeAssist') && o.headers.Authorization === 'Bearer y', body: { allowedTiers: [{ id: 'standard-tier', userDefinedCloudaicompanionProject: true }], ineligibleTiers: [{ reasonCode: 'UNSUPPORTED_CLIENT', reasonMessage: 'migrate to antigravity' }] } },
  { match: 'v1internal:loadCodeAssist', body: { cloudaicompanionProject: 'proj-123', currentTier: { id: 'standard-tier', name: 'Gemini Code Assist Standard' }, paidTier: { id: 'standard-tier', name: 'Gemini Code Assist Standard', availableCredits: [{ creditAmount: 500 }] } } },
  { match: 'v1internal:retrieveUserQuota', body: (u, o) => { if (JSON.parse(o.body).project !== 'proj-123') throw new Error('project'); return { buckets: [{ modelId: 'gemini-2.5-pro', tokenType: 'REQUESTS', remainingFraction: 0.7, resetTime: new Date(now + 3e7).toISOString() }, { modelId: 'gemini-2.5-flash', tokenType: 'REQUESTS', remainingFraction: 0.96, resetTime: new Date(now + 3e7).toISOString() }] }; } },
  { match: (u, o) => u.includes('openrouter.ai/api/v1/key') && o.headers.Authorization === 'Bearer or-nolim', body: { data: { usage: 1.5, usage_daily: 0.25, usage_monthly: 1.5, limit: null, is_free_tier: false } } },
  { match: 'openrouter.ai/api/v1/key', body: { data: { usage: 3.5, usage_daily: 0.4, usage_monthly: 3.5, limit: 10, limit_remaining: 6.5, limit_reset: 'monthly', is_free_tier: false } } },
  { match: 'openrouter.ai/api/v1/credits', body: { data: { total_credits: 20, total_usage: 5 } } },
  { match: 'api.openai.com/v1/organization/costs', body: { data: [{ results: [{ amount: { value: 3.5, currency: 'usd' } }, { amount: { value: 1.25, currency: 'usd' } }] }, { results: [{ amount: { value: 5, currency: 'usd' } }] }], has_more: false } },
  { match: 'api.anthropic.com/v1/organizations/cost_report', body: { data: [{ results: [{ amount: '1234.5', currency: 'USD' }, { amount: '765.5', currency: 'USD' }] }], has_more: false } },
  { match: 'api.moonshot.ai/v1/users/me/balance', body: { code: 0, data: { available_balance: 6.5, voucher_balance: 1.5, cash_balance: 5 }, status: true } },
  { match: 'api.siliconflow.com/v1/user/info', body: { code: 20000, data: { totalBalance: '8.00', chargeBalance: '5.00' } } },
  { match: 'api.elevenlabs.io/v1/user/subscription', body: { tier: 'creator', character_count: 25000, character_limit: 100000, next_character_count_reset_unix: 1893456000 } },
  { match: 'api.deepseek.com/user/balance', body: { is_available: true, balance_infos: [{ currency: 'USD', total_balance: '4.20', granted_balance: '1.00', topped_up_balance: '3.20' }] } },
  { match: 'api.vercel.com/v2/teams/team_1', body: { billing: { plan: 'pro', period: { end: Date.UTC(2026, 11, 17) }, invoiceItems: { pro: { price: 2000, quantity: 1 } } } } },
  { match: 'api.vercel.com/v2/teams/team_period', body: { billing: { plan: 'pro', period: { start: vercelPeriodStart, end: vercelPeriodEnd }, invoiceItems: { pro: { price: 2000, quantity: 1 } } } } },
  { match: 'api.vercel.com/v2/teams/team_empty', body: { billing: { plan: 'pro', period: { start: now - 3600e3, end: Date.UTC(2026, 11, 20) }, invoiceItems: { pro: { price: 2000, quantity: 1 } } } } },
  { match: u => u.includes('api.vercel.com/v1/billing/charges') && u.includes('teamId=team_period'), body: u => {
    const q = new URL(u).searchParams;
    assert.strictEqual(q.get('from'), new Date(vercelPeriodStart).toISOString());
    assert.ok(Date.parse(q.get('to')) - Date.parse(q.get('from')) >= 86400e3);
    return JSON.stringify({ ServiceName: 'Fast Data Transfer', ConsumedQuantity: 5, ConsumedUnit: 'GB', BilledCost: 0 });
  } },
  { match: u => u.includes('api.vercel.com/v1/billing/charges') && u.includes('teamId=team_empty'), status: 404, body: { error: { code: 'costs_not_found', message: 'Costs not found' } } },
  { match: u => u.includes('api.vercel.com/v1/billing/charges') && !u.includes('teamId='), status: 400, body: { error: { message: 'Missing teamId' } } },
  { match: 'api.vercel.com/v1/billing/charges', body: u => {
    const q = new URL(u).searchParams;
    assert.ok(Date.parse(q.get('to')) - Date.parse(q.get('from')) >= 86400e3);
    return [
      { ServiceName: 'Fast Data Transfer', ConsumedQuantity: 12.4, ConsumedUnit: 'GB', BilledCost: 0 },
      { ServiceName: 'Fast Data Transfer', ConsumedQuantity: 10, ConsumedUnit: 'GB', BilledCost: 0 },
      { ServiceName: 'Edge Requests', ConsumedQuantity: 91200, ConsumedUnit: 'requests', BilledCost: 0 },
      { ServiceName: 'Build Minutes', ConsumedQuantity: 30, ConsumedUnit: 'minutes', BilledCost: 0.5 },
    ].map(x => JSON.stringify(x)).join('\n');
  } },
  { match: 'api.github.com/users/kong/settings/billing/usage', body: { usageItems: [
    { date: '2026-11-02', product: 'actions', sku: 'actions_linux', quantity: 300, unitType: 'Minutes', netAmount: 0 },
    { date: '2026-11-03', product: 'actions', sku: 'actions_linux', quantity: 12, unitType: 'Minutes', netAmount: 0 },
    { date: '2026-11-03', product: 'copilot', sku: 'copilot_premium_request', quantity: 45, unitType: 'Requests', netAmount: 0 },
  ] } },
  { match: 'api.supabase.com/v1/projects/abc/database/query', body: (u, o) => { const q = JSON.parse(o.body).query; return q.includes('pg_database_size') ? [{ db: 120 * 1024 * 1024 }] : q.includes('storage') ? [{ st: 300 * 1024 * 1024 }] : [{ mau: 42 }]; } },
  { match: 'api.supabase.com/v1/projects/zzz/database/query', status: 400, body: { message: 'nope' } },
  { match: 'api.supabase.com/v1/projects', body: [{ ref: 'abc', name: 'capym', status: 'ACTIVE_HEALTHY' }, { ref: 'old', name: 'old', status: 'INACTIVE' }] },
  { match: 'example.test/null-usage', body: { data: { usage: null, limit: 10 } } },
  { match: 'example.test/usage', body: { data: { usage: 3.5, limit: 10, reset: '2026-12-01T00:00:00Z' } } },
  { match: 'cloudresourcemanager.googleapis.com/v1/projects', body: { projects: [{ projectId: 'gen-lang-client-1', name: 'Default Gemini Project', lifecycleState: 'ACTIVE' }] } },
  { match: 'serviceusage.googleapis.com/v1beta1/projects/gen-lang-client-1', body: { metrics: [{ metric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests', consumerQuotaLimits: [{ unit: '1/d/{project}/{model}', quotaBuckets: [{ effectiveLimit: '1500' }] }] }] } },
  { match: 'monitoring.googleapis.com/v3/projects/gen-lang-client-1/timeSeries', body: { timeSeries: [
    { metric: { labels: { response_code: '200', response_code_class: '2xx' } }, resource: { labels: { method: 'google.ai.generativelanguage.v1beta.GenerativeService.GenerateContent' } }, points: [{ interval: { endTime: new Date().toISOString() }, value: { int64Value: '120' } }] },
    { metric: { labels: { response_code: '429', response_code_class: '4xx' } }, resource: { labels: { method: 'google.ai.generativelanguage.v1beta.GenerativeService.GenerateContent' } }, points: [{ interval: { endTime: new Date().toISOString() }, value: { int64Value: '30' } }] },
    { metric: { labels: { response_code: '200', response_code_class: '2xx' } }, resource: { labels: { method: 'google.ai.generativelanguage.v1main.GenerativeService.BidiGenerateContent' } }, points: [{ interval: { endTime: new Date(Date.now() - 10 * 86400e3).toISOString() }, value: { int64Value: '50' } }] },
  ] } },
];

(async () => {
  const okCases = [
    ['claude', { credPath: path.join(tmp, 'claude.json') }, {}, r => { assert.strictEqual(r.plan, 'MAX'); assert.strictEqual(r.meters[0].pct, 76); }],
    ['claude-fallback', 'claude', { credPath: path.join(tmp, 'claude-401.json') }, { sessionKey: 'sid-123' }, r => { assert.strictEqual(r.plan, 'PRO'); assert.strictEqual(r.meters[0].pct, 55); }],
    ['chatgpt', { authPath: path.join(tmp, 'codex.json') }, {}, r => { assert.strictEqual(r.plan, 'PLUS'); assert.strictEqual(r.meters.length, 3); }],
    ['gemini', { credPath: path.join(tmp, 'gemini.json') }, {}, r => { assert.strictEqual(r.plan, 'STANDARD'); assert.strictEqual(Math.round(r.meters[0].pct), 30); assert.ok(r.note.includes('500')); }],
    ['gemini-gcp-api-fallback', 'gemini', { credPath: path.join(tmp, 'gemini-inelig.json') }, {}, r => { assert.strictEqual(r.plan, 'API'); assert.strictEqual(Math.round(r.meters[0].pct), 10); assert.ok(r.meters[0].detail.includes('429: 30')); assert.strictEqual(r.meters.length, 3); assert.ok(r.meters[2].detail.includes('200 req')); assert.ok(r.note.includes('Gen 150 / Live 50')); }],
    ['gemini-agy-local-stats', 'gemini', { credPath: path.join(tmp, 'gemini-inelig.json'), brainDir: mockBrain, cliLimit5h: 10, cliLimit24h: 20 }, {}, r => {
      assert.strictEqual(r.plan, 'AGY CLI');
      assert.deepStrictEqual(r.meters.slice(0, 3).map(m => m.pct), [null, null, null]);
      assert.deepStrictEqual(r.meters.slice(0, 3).map(m => m.detail.split(' · ')[0]), ['1 รอบ', '2 รอบ', '3 รอบ']);
      assert.strictEqual(r.meters.length, 4);
    }],
    ['openrouter-limit', 'openrouter', {}, { token: 'or-lim' }, r => { assert.strictEqual(r.plan, 'PAID'); assert.strictEqual(Math.round(r.meters[0].pct), 35); assert.ok(r.note.includes('$6.50')); }],
    ['openrouter-credits', 'openrouter', {}, { token: 'or-nolim' }, r => { assert.strictEqual(Math.round(r.meters[0].pct), 25); assert.ok(r.note.includes('$15.00')); }],
    ['openai-spend', 'openai', {}, { token: 'k' }, r => { assert.strictEqual(r.meters[0].detail, '$9.75'); assert.strictEqual(r.meters[0].pct, null); }],
    ['openai-budget', 'openai', { budget: 30 }, { token: 'k' }, r => { assert.strictEqual(Math.round(r.meters[0].pct), 33); }],
    ['anthropic-api-spend', 'anthropic-api', { budget: 40 }, { token: 'k' }, r => { assert.strictEqual(r.meters[0].detail, '$20.00 / $40.00'); assert.strictEqual(Math.round(r.meters[0].pct), 50); }],
    ['kimi-balance', 'kimi', {}, { token: 'k' }, r => { assert.strictEqual(r.meters[0].detail, '$6.50'); assert.ok(/โบนัส \$1\.50/.test(r.note)); }],
    ['kimi-budget', 'kimi', { budget: 10 }, { token: 'k' }, r => { assert.strictEqual(Math.round(r.meters[0].pct), 35); }],
    ['siliconflow-balance', 'siliconflow', { budget: 10 }, { token: 'k' }, r => { assert.strictEqual(Math.round(r.meters[0].pct), 20); }],
    ['elevenlabs-quota', 'elevenlabs', {}, { token: 'k' }, r => { assert.strictEqual(r.meters[0].pct, 25); assert.strictEqual(r.plan, 'Creator'); assert.ok(r.meters[0].resetsAt); }],
    ['deepseek-balance', 'deepseek', {}, { token: 'ds' }, r => { assert.strictEqual(r.plan, 'USD'); assert.strictEqual(r.meters[0].pct, null); assert.strictEqual(r.meters[0].detail, '$4.20'); }],
    ['deepseek-budget', 'deepseek', { budget: 10 }, { token: 'ds' }, r => { assert.strictEqual(Math.round(r.meters[0].pct), 58); }],
    ['vercel', { teamId: 'team_1', limits: 'Fast Data Transfer=100\nEdge Requests=1000000\nBuild Minutes=0' }, { token: 't' }, r => { assert.strictEqual(r.plan, 'PRO'); assert.strictEqual(r.billingDate, '2026-12-17'); assert.strictEqual(r.billingAmount, '$20'); assert.strictEqual(Math.round(r.meters[0].pct), 22); assert.strictEqual(r.meters.find(m => m.label === 'Build Minutes').pct, null); }],
    ['vercel-billing-period', 'vercel', { teamId: 'team_period', limits: 'Fast Data Transfer=100' }, { token: 't' }, r => { assert.strictEqual(r.plan, 'PRO'); assert.strictEqual(Math.round(r.meters[0].pct), 5); }],
    ['vercel-costs-not-found', 'vercel', { teamId: 'team_empty' }, { token: 't' }, r => { assert.strictEqual(r.plan, 'PRO'); assert.strictEqual(r.billingDate, '2026-12-20'); assert.strictEqual(r.billingAmount, '$20'); assert.strictEqual(r.meters[0].pct, 0); assert.ok(r.note.includes('$0.00')); }],
    ['github', { username: 'kong' }, { token: 't' }, r => { assert.strictEqual(Math.round(r.meters[0].pct), 16); assert.strictEqual(Math.round(r.meters[1].pct), 15); }],
    ['supabase', {}, { token: 't' }, r => { assert.strictEqual(Math.round(r.meters[0].pct), 24); }],
    ['custom', { title: 'MyAPI', url: 'https://example.test/usage', usedPath: 'data.usage', limitPath: 'data.limit', resetPath: 'data.reset', unit: '$' }, { token: 't' }, r => { assert.strictEqual(Math.round(r.meters[0].pct), 35); }],
  ];

  const errCases = [
    ['claude-missing', 'claude', { credPath: path.join(tmp, 'missing.json') }, {}, /ไม่พบ/],
    ['gemini-numeric-proj', 'gemini', { credPath: path.join(tmp, 'gemini.json'), project: '123456789' }, {}, /ไม่ใช่ตัวเลข/],
    ['vercel-notoken', 'vercel', {}, {}, /ยังไม่ได้ใส่/],
    ['vercel-missing-team', 'vercel', {}, { token: 't' }, /ต้องระบุ Team ID/],
    ['supabase-notoken', 'supabase', {}, {}, /ยังไม่ได้ใส่/],
    ['github-notoken', 'github', {}, {}, /ยังไม่ได้ใส่/],
    ['openrouter-notoken', 'openrouter', {}, {}, /ยังไม่ได้ใส่/],
    ['openai-notoken', 'openai', {}, {}, /ยังไม่ได้ใส่/],
    ['anthropic-api-notoken', 'anthropic-api', {}, {}, /ยังไม่ได้ใส่/],
    ['kimi-notoken', 'kimi', {}, {}, /ยังไม่ได้ใส่/],
    ['siliconflow-notoken', 'siliconflow', {}, {}, /ยังไม่ได้ใส่/],
    ['elevenlabs-notoken', 'elevenlabs', {}, {}, /ยังไม่ได้ใส่/],
    ['deepseek-notoken', 'deepseek', {}, {}, /ยังไม่ได้ใส่/],
    ['custom-null-path', 'custom', { title: 'NullAPI', url: 'https://example.test/null-usage', usedPath: 'data.usage', limitPath: 'data.limit' }, {}, /หา path ไม่เจอ/],
  ];

  let fail = 0;
  for (const row of okCases) {
    const [label, type, settings, secrets, check] = row.length === 4 ? [row[0], row[0], row[1], row[2], row[3]] : row;
    try {
      const r = await P[type].fetch(settings, secrets);
      if (check) check(r);
      console.log(`✔ ${label}`, JSON.stringify(r.meters.map(m => [m.label, m.pct == null ? null : Math.round(m.pct), m.detail || '', m.resetsAt ? 'reset' : ''])), r.plan || '', r.note || '');
    } catch (e) {
      console.error(`✖ FAIL ${label}: ${e.message}`);
      fail++;
    }
  }
  for (const [label, type, settings, secrets, expectRe] of errCases) {
    try {
      await P[type].fetch(settings, secrets);
      console.error(`✖ FAIL ${label}: expected error ${expectRe}`);
      fail++;
    } catch (e) {
      if (!expectRe.test(e.message)) {
        console.error(`✖ FAIL ${label}: got "${e.message}", expected ${expectRe}`);
        fail++;
      } else {
        console.log(`✔ ${label} (expected err): ${e.message}`);
      }
    }
  }
  // Test multi-tier remaining alerts (30%, 20%, 10%, 5%, 3%, 1%)
  try {
    assert.deepStrictEqual(parseRemainTiers('30, 20, 10, 5, 3, 1'), [30, 20, 10, 5, 3, 1]);
    assert.deepStrictEqual(parseRemainTiers(''), []);
    const trk = createAlertTracker();
    const c1 = '2026-11-21T10:00:00Z';
    assert.strictEqual(trk.check('k', 65, c1, DEFAULT_REMAIN_TIERS), null); // 35% rem -> no alert
    assert.strictEqual(trk.check('k', 70, c1, DEFAULT_REMAIN_TIERS)?.tier, 30); // 30% rem
    assert.strictEqual(trk.check('k', 75, c1, DEFAULT_REMAIN_TIERS), null); // 25% rem -> already alerted 30%
    assert.strictEqual(trk.check('k', 80, c1, DEFAULT_REMAIN_TIERS)?.tier, 20); // 20% rem
    assert.strictEqual(trk.check('k', 90, c1, DEFAULT_REMAIN_TIERS)?.tier, 10); // 10% rem
    assert.strictEqual(trk.check('k', 95, c1, DEFAULT_REMAIN_TIERS)?.tier, 5); // 5% rem
    assert.strictEqual(trk.check('k', 97, c1, DEFAULT_REMAIN_TIERS)?.tier, 3); // 3% rem
    assert.strictEqual(trk.check('k', 99, c1, DEFAULT_REMAIN_TIERS)?.tier, 1); // 1% rem
    assert.strictEqual(trk.check('k', 100, c1, DEFAULT_REMAIN_TIERS), null); // 0% rem -> no duplicate
    assert.strictEqual(trk.check('k', 100, '2026-11-21T10:00:42.987Z', DEFAULT_REMAIN_TIERS), null); // jitter in resets_at -> no duplicate!
    // Jump directly to 4% remaining on new cycle -> fires only 5% (most urgent), skips 30/20/10
    const c2 = '2026-11-21T15:00:00Z';
    assert.strictEqual(trk.check('k', 96, c2, DEFAULT_REMAIN_TIERS)?.tier, 5);
    assert.strictEqual(trk.check('k', 96.5, c2, DEFAULT_REMAIN_TIERS), null);
    assert.strictEqual(trk.check('k', 97.5, c2, DEFAULT_REMAIN_TIERS)?.tier, 3);
    console.log('✔ alerts multi-tier (30/20/10/5/3/1% remaining + dedup + cycle reset)');
  } catch (e) {
    console.error('✖ FAIL alerts:', e.message);
    fail++;
  }

  // Test billing due-date reminders (5, 3, 1 days before due date + recurring monthly + persistence)
  try {
    assert.deepStrictEqual(parseBillingDays('5, 3, 1'), [5, 3, 1]);
    assert.deepStrictEqual(parseBillingDays(''), []);
    // Month-end clamping (31st in Feb 2026 -> Feb 28)
    const febInfo = resolveNextBillingDate('31', new Date(2026, 1, 25));
    assert.strictEqual(febInfo.isoDate, '2026-02-28');
    assert.strictEqual(febInfo.daysLeft, 3);

    const b1 = createBillingTracker();
    assert.strictEqual(b1.check('claude-1', '26', DEFAULT_BILLING_DAYS, new Date(2026, 10, 20)), null); // 6d left
    assert.strictEqual(b1.check('claude-1', '26', DEFAULT_BILLING_DAYS, new Date(2026, 10, 21))?.tier, 5); // 5d left
    assert.strictEqual(b1.check('claude-1', '26', DEFAULT_BILLING_DAYS, new Date(2026, 10, 21)), null); // no dup same day
    assert.strictEqual(b1.check('claude-1', '26', DEFAULT_BILLING_DAYS, new Date(2026, 10, 22)), null); // 4d left -> already alerted 5d
    // Simulate app restart via snapshot
    const b2 = createBillingTracker(b1.snapshot(new Date(2026, 10, 22)));
    assert.strictEqual(b2.check('claude-1', '26', DEFAULT_BILLING_DAYS, new Date(2026, 10, 22)), null); // still no dup after restart
    assert.strictEqual(b2.check('claude-1', '26', DEFAULT_BILLING_DAYS, new Date(2026, 10, 23))?.tier, 3); // 3d left
    assert.strictEqual(b2.check('claude-1', '26', DEFAULT_BILLING_DAYS, new Date(2026, 10, 25))?.tier, 1); // 1d left
    assert.strictEqual(b2.check('claude-1', '26', DEFAULT_BILLING_DAYS, new Date(2026, 10, 26)), null); // due today, 1d already sent
    // Next month cycle (Dec 26) alerts fresh at 5 days before (Dec 21)
    assert.strictEqual(b2.check('claude-1', '26', DEFAULT_BILLING_DAYS, new Date(2026, 11, 21))?.tier, 5);
    console.log('✔ billing reminders (5/3/1 days + monthly rollover + restart persistence)');
  } catch (e) {
    console.error('✖ FAIL billing reminders:', e.message);
    fail++;
  }

  // Plan forecast (history + estimate)
  try {
    const F = require('../src/forecast');
    const D = 86400e3, W = 7 * D;
    const t0 = Date.UTC(2026, 11, 16, 12, 0, 0);                       // "now"
    const cfgOf = (...insts) => ({ providers: insts.map(i => ({ ...i, enabled: true })) });
    const claudeData = (pct, endMs, plan = 'PRO', tier = 'default_claude_ai') => ({ plan, tier, meters: [
      { key: 'five_hour', label: 'รอบ 5 ชม.', pct: 10, resetsAt: new Date(t0 + 3600e3).toISOString() },
      { key: 'seven_day', label: 'สัปดาห์ (ทุกโมเดล)', pct, resetsAt: new Date(endMs).toISOString() }] });
    const feedWeeks = (h, inst, peaks, plan, tier) => {            // closed weekly cycles ending 1..n weeks ago, sampled up to the end
      peaks.forEach((pk, i) => { const end = t0 - (peaks.length - i - 1) * W - 2 * D; for (const f of [0.3, 0.7, 0.99]) F.record(h, inst, claudeData(pk * f, end, plan, tier), end - W * (1 - f)); });
    };
    const inst = { id: 'claude-1', type: 'claude' };

    // 1) Pro user who hits the weekly limit most weeks -> upgrade to Max 5x (+$80)
    let h = { v: 1, inst: {} }; feedWeeks(h, inst, [100, 100, 98, 100]);
    F.record(h, inst, claudeData(60, t0 + 3 * D), t0 - 4 * D + 1);
    let st = { 'claude-1': { data: claudeData(60, t0 + 3 * D) } };
    let est = F.estimateAll(h, cfgOf(inst), st, t0).items[0];
    assert.strictEqual(est.verdict, 'upgrade'); assert.strictEqual(est.recommended, 'Max 5x'); assert.strictEqual(est.delta, 80);
    assert.strictEqual(est.confidence, 'high'); assert.ok(est.limitHit);

    // 2) Max 5x user who barely uses it -> downgrade to Pro (-$80)
    h = { v: 1, inst: {} }; feedWeeks(h, inst, [8, 12, 10, 14], 'MAX', 'default_claude_max_5x');
    st = { 'claude-1': { data: claudeData(10, t0 + 5 * D, 'MAX', 'default_claude_max_5x') } };
    est = F.estimateAll(h, cfgOf(inst), st, t0).items[0];
    assert.strictEqual(est.verdict, 'downgrade'); assert.strictEqual(est.recommended, 'Pro'); assert.strictEqual(est.delta, -80);

    // 3) Max with unknown tier -> thresholds only, no money
    h = { v: 1, inst: {} }; feedWeeks(h, inst, [8, 12, 10, 14], 'MAX', '');
    st = { 'claude-1': { data: claudeData(10, t0 + 5 * D, 'MAX', '') } };
    est = F.estimateAll(h, cfgOf(inst), st, t0).items[0];
    assert.strictEqual(est.verdict, 'underused'); assert.strictEqual(est.currentPrice, null); assert.strictEqual(est.delta, undefined);

    // 4) Cold start (no closed cycle): extrapolate the running week, low confidence, never a downgrade
    h = { v: 1, inst: {} }; const endIn = t0 + 4 * D + 1 * 3600e3;
    F.record(h, inst, claudeData(43, endIn), t0);
    st = { 'claude-1': { data: claudeData(43, endIn) } };
    est = F.estimateAll(h, cfgOf(inst), st, t0).items[0];
    assert.strictEqual(est.confidence, 'low'); assert.ok(est.weekly.projPct >= 95 && est.weekly.projPct <= 110, 'proj ' + est.weekly.projPct);
    assert.strictEqual(est.verdict, 'watch'); assert.strictEqual(est.delta, 0);   // one partial week never triggers a paid upgrade
    h = { v: 1, inst: {} }; F.record(h, inst, claudeData(5, endIn), t0);
    est = F.estimateAll(h, cfgOf(inst), { 'claude-1': { data: claudeData(5, endIn) } }, t0).items[0];
    assert.notStrictEqual(est.verdict, 'downgrade'); assert.strictEqual(est.confidence, 'low');

    // 5) Pay-as-you-go spend: $16 on Dec 16 -> ~ $31/month; user price override works
    const oai = { id: 'openai-1', type: 'openai' }; h = { v: 1, inst: {} };
    for (let d = 1; d <= 16; d++) F.record(h, oai, { plan: 'API', meters: [{ label: 'ใช้จ่ายเดือนนี้', pct: null, value: d, unit: '$', kind: 'spend' }] }, Date.UTC(2026, 11, d, 12));
    let est5 = F.estimateAll(h, cfgOf(oai), { 'openai-1': { data: { meters: [{ label: 'ใช้จ่ายเดือนนี้', value: 16, kind: 'spend' }] } } }, t0);
    assert.ok(Math.abs(est5.items[0].projected - 31) < 2, 'projected ' + est5.items[0].projected);
    assert.strictEqual(est5.totals.apiCount, 1); assert.ok(est5.items[0].suggestedBudget >= est5.items[0].projected);

    // 6) Prepaid balance burn: $10 -> $7 over 3 days => ~$1/day => 7 days left
    const ds = { id: 'deepseek-1', type: 'deepseek' }; h = { v: 1, inst: {} };
    [10, 9, 8, 7].forEach((v, i) => F.record(h, ds, { plan: 'USD', meters: [{ label: 'ยอดคงเหลือ', pct: null, value: v, unit: '$', kind: 'balance' }] }, Date.UTC(2026, 11, 13 + i, 12)));
    const e6 = F.estimateAll(h, cfgOf(ds), { 'deepseek-1': { data: { meters: [{ label: 'ยอดคงเหลือ', value: 7, kind: 'balance' }] } } }, t0).items[0];
    assert.strictEqual(e6.verdict, 'balance'); assert.strictEqual(e6.daysLeft, 7); assert.strictEqual(e6.perMonth, 30);

    // 7) Price override + persistence + pruning + detectTier never guesses
    h = { v: 1, inst: {} }; feedWeeks(h, inst, [100, 100, 100, 100]);
    est = F.estimateAll(h, { providers: [{ ...inst, enabled: true }], planPrices: { claude: { max5: 90 } } }, { 'claude-1': { data: claudeData(90, t0 + 3 * D) } }, t0).items[0];
    assert.strictEqual(est.delta, 70);
    const f = path.join(tmp, 'hist.json'); F.save(f, h); assert.deepStrictEqual(F.load(f), JSON.parse(JSON.stringify(h)));
    for (let i = 0; i < 120; i++) F.record(h, inst, claudeData(50, t0 + i * W), t0);
    assert.ok(Object.keys(h.inst['claude-1'].meters.seven_day.cycles).length <= 60);
    assert.strictEqual(F.detectTier('claude', 'MAX', 'default_claude_ai'), null); assert.strictEqual(F.detectTier('chatgpt', 'PRO', ''), null);
    assert.strictEqual(F.detectTier('chatgpt', 'PLUS', ''), 'plus'); assert.strictEqual(F.detectTier('claude', 'MAX', 'default_claude_max_20x'), 'max20');
    console.log('✔ plan forecast (limit-hit upgrade, underused downgrade, unknown tier, cold start, spend, balance, overrides, persistence)');
  } catch (e) {
    console.error('✖ FAIL plan forecast:', e.stack || e.message);
    fail++;
  }

  // Run-out ETA + reset time (cold start, no history)
  try {
    const RO = require('../src/renderer/runout.js');
    const now = Date.parse('2026-12-18T10:00:00Z'), H = 3600e3;
    const iso = ms => new Date(now + ms).toISOString();
    // 5h window, 2h elapsed (3h left), 60% used -> 100% after 1h20m more => before reset
    let a = RO.analyze({ key: 'five_hour', label: 'รอบ 5 ชม.', pct: 60, resetsAt: iso(3 * H) }, now);
    assert.strictEqual(a.state, 'runout'); assert.ok(Math.abs(a.runOutAt - (now + (40 / 30) * H)) < 1000); assert.strictEqual(a.projPct, 150);
    // 20% used after 2h of 5h -> lasts
    a = RO.analyze({ key: 'five_hour', pct: 20, resetsAt: iso(3 * H) }, now); assert.strictEqual(a.state, 'safe');
    // weekly by label, barely started
    assert.strictEqual(RO.analyze({ label: 'รายสัปดาห์', pct: 5, resetsAt: iso(7 * 24 * H - H) }, now).state, 'early');
    // full / idle / no pct / no reset / unknown window / rolling
    assert.strictEqual(RO.analyze({ pct: 100, resetsAt: iso(H) }, now).state, 'full');
    assert.strictEqual(RO.analyze({ key: 'five_hour', pct: 0, resetsAt: iso(3 * H) }, now).state, 'idle');
    assert.strictEqual(RO.analyze({ pct: null, resetsAt: iso(H) }, now), null);
    assert.strictEqual(RO.analyze({ pct: 50 }, now), null);
    assert.strictEqual(RO.analyze({ label: 'Gemini 2.5 Pro', pct: 50, resetsAt: iso(3 * H) }, now).state, 'noreset');
    assert.strictEqual(RO.analyze({ label: 'x', pct: 50, nextDropAt: iso(H) }, now), null);
    assert.strictEqual(RO.analyze({ key: 'five_hour', pct: 50, resetsAt: iso(-H) }, now), null);
    // monthly inferred from > 7 days left; explicit windowMs wins
    assert.strictEqual(RO.analyze({ label: 'Actions (ประมาณ)', pct: 50, resetsAt: iso(20 * 24 * H) }, now).state, 'runout');
    assert.strictEqual(RO.analyze({ label: 'q', windowMs: 10 * H, pct: 10, resetsAt: iso(5 * H) }, now).state, 'safe');
    // text in all three languages, and the worst meter is picked
    for (const l of ['th', 'en', 'zh']) {
      const d = RO.describe(l, { key: 'five_hour', label: 'x', pct: 60, resetsAt: iso(3 * H) }, now);
      assert.ok(d.risk && d.reset && d.level === 'bad', l);
      if (l !== 'th') assert.ok(!/[\u0E00-\u0E7F]/.test(d.risk + d.reset), 'Thai leaked into ' + l);
    }
    const w = RO.worst('en', [{ who: 'A', meters: [{ key: 'five_hour', label: 'a', pct: 20, resetsAt: iso(3 * H) }] }, { who: 'B', meters: [{ key: 'five_hour', label: 'b', pct: 80, resetsAt: iso(3 * H) }] }], now);
    assert.strictEqual(w.who, 'B');
    assert.strictEqual(RO.worst('en', [{ who: 'A', meters: [{ key: 'five_hour', label: 'a', pct: 20, resetsAt: iso(3 * H) }] }], now), null);
    console.log('✔ run-out ETA + reset time (cold start, th/en/zh, worst meter)');
  } catch (e) {
    console.error('✖ FAIL run-out ETA:', e.stack || e.message);
    fail++;
  }

  // Recent-rate tracker + run-out alert dedup
  try {
    const F2 = require('../src/forecast'), A2 = require('../src/alerts'), RO2 = require('../src/renderer/runout.js');
    const T0 = Date.parse('2026-12-18T10:00:00Z'), M = 60e3, H2 = 3600e3, endIso = new Date(T0 + 3 * H2).toISOString();
    const tr = F2.createRateTracker();
    assert.strictEqual(tr.observe('a', 10, endIso, T0), null);                      // one sample: no rate
    assert.strictEqual(tr.observe('a', 11, endIso, T0 + 10 * M), null);             // span < 20 min: still noise
    const r = tr.observe('a', 20, endIso, T0 + 30 * M);                             // +10% in 30 min -> 20 %/h
    assert.ok(r && Math.abs(r.perHour - 20) < 0.01 && r.spanMs === 30 * M);
    assert.strictEqual(tr.observe('a', 5, endIso, T0 + 31 * M), null);              // pct dropped: ring reset
    const r2 = tr.observe('a', 5, new Date(T0 + 9 * H2).toISOString(), T0 + 60 * M); assert.strictEqual(r2, null); // new cycle
    const d = { meters: [{ label: 'x', pct: 30, resetsAt: endIso }] };
    F2.annotateRates(tr, { id: 'i' }, d, T0); F2.annotateRates(tr, { id: 'i' }, { meters: [{ label: 'x', pct: 40, resetsAt: endIso }] }, T0 + 25 * M);
    // recent rate blends into the ETA and is ignored once stale
    const m = { key: 'five_hour', label: 'x', pct: 40, resetsAt: new Date(T0 + 3 * H2).toISOString(), rate: { perHour: 0, spanMs: 30 * M, at: T0 } };
    const idle = RO2.analyze(m, T0 + 5 * M), stale = RO2.analyze(m, T0 + 40 * M);
    assert.ok(idle.recent && !stale.recent);
    const hot = RO2.analyze({ ...m, rate: { perHour: 80, spanMs: 30 * M, at: T0 } }, T0 + 5 * M);
    assert.strictEqual(stale.state, 'safe');                                         // whole-cycle average says it lasts
    assert.strictEqual(hot.state, 'runout');                                         // ...but the last 30 min were heavy, so warn
    assert.ok(idle.state === 'safe' && idle.projPct < stale.projPct, 'idle recently must lower the projection');
    // run-out alert: only when near, not rough, enough gap before reset, once per cycle
    const rt = A2.createRunoutTracker(), now = T0, end = now + 3 * H2;
    const mk = (eta, extra) => ({ state: 'runout', runOutAt: eta, resetAt: end, rough: false, ...extra });
    assert.strictEqual(rt.check('k', mk(now + 2 * H2), now), null);                 // too far away
    assert.strictEqual(rt.check('k', mk(now + 30 * M, { rough: true }), now), null); // rough
    assert.strictEqual(rt.check('k', mk(end - 5 * M), now), null);                   // runs out ~at reset anyway
    assert.strictEqual(rt.check('k', { state: 'safe' }, now), null);
    assert.ok(rt.check('k', mk(now + 30 * M), now));
    assert.strictEqual(rt.check('k', mk(now + 20 * M), now + 10 * M), null);         // dedup within the cycle
    const nextNow = now + 3 * H2 + M;
    assert.ok(rt.check('k', { state: 'runout', runOutAt: nextNow + 30 * M, resetAt: nextNow + 3 * H2, rough: false }, nextNow));   // next cycle fires again
    console.log('✔ recent burn rate + run-out alert (min span, cycle reset, stale ignore, dedup per cycle)');
  } catch (e) {
    console.error('✖ FAIL recent rate / run-out alert:', e.stack || e.message);
    fail++;
  }

  // Gemini GCP read cache (10 min TTL, PT-day rollover, settings change, failures never cached)
  try {
    const cg = P.gemini._cachedGcp, cache = {}; let calls = 0;
    const load = v => async () => { calls++; return v; };
    const T = Date.parse('2026-12-18T12:00:00Z');                              // 04:00 PT
    assert.strictEqual(await cg(cache, T, 'p|', load('A')), 'A');
    assert.strictEqual(await cg(cache, T + 5 * 60e3, 'p|', load('B')), 'A');    // within TTL: cached
    assert.strictEqual(await cg(cache, T + 11 * 60e3, 'p|', load('C')), 'C');   // TTL passed
    assert.strictEqual(await cg(cache, T + 12 * 60e3, 'p|500', load('D')), 'D'); // settings changed
    const c2 = {}; assert.strictEqual(await cg(c2, T, 'p|', load(null)), null); assert.strictEqual(c2.gcpData, undefined); // failure/none not cached
    const c3 = {}; await cg(c3, Date.parse('2026-12-19T07:50:00Z'), 'p|', load('X'));   // 23:50 PT on the 18th
    assert.strictEqual(await cg(c3, Date.parse('2026-12-19T08:05:00Z'), 'p|', load('Y')), 'Y'); // 00:05 PT on the 19th: new day, even inside the TTL
    assert.strictEqual(calls, 6);
    console.log('✔ gemini GCP cache (TTL, PT-day rollover, settings change, no failure caching)');
  } catch (e) {
    console.error('✖ FAIL gemini GCP cache:', e.stack || e.message);
    fail++;
  }

  // i18n: notification titles with emoji prefixes + new strings must leave no Thai in en / zh
  try {
    const I = require('../src/renderer/i18n.js');
    const samples = ['🚨 CapyU · Claude เหลือน้อยมาก!', '⚠ CapyU · Claude ใกล้หมดแล้ว!', '⏳ CapyU · Claude จะหมดก่อนรีเซ็ต!', '🚨 CapyU · Claude ครบกำหนดชำระวันนี้!', '💳 CapyU · Claude ใกล้ถึงวันชำระเงิน',
      '💳 ชำระ 25 ธ.ค. (อีก 7 วัน)', '💳 ชำระ 25 ธ.ค. (พรุ่งนี้!)', '💳 ชำระ 18 ธ.ค. (ครบกำหนดวันนี้!)', 'เตือนเมื่อคาดว่าจะหมดก่อนรีเซ็ต', 'คาดว่าจะหมดก่อนรีเซ็ต', 'พับการ์ด', 'ขยายการ์ด'];
    for (const l of ['en', 'zh']) for (const x of samples) assert.ok(!I.hasThai(I.translate(x, l)), `Thai left in ${l}: ${x} -> ${I.translate(x, l)}`);
    console.log('✔ i18n (emoji-prefixed notification titles, billing badge, run-out + collapse strings)');
  } catch (e) {
    console.error('✖ FAIL i18n:', e.stack || e.message);
    fail++;
  }

  // Test bundled SVG mascot icons for AI providers + GitHub
  try {
    const cat = Object.fromEntries(providers.catalog().map(c => [c.type, c]));
    for (const type of ['claude', 'chatgpt', 'gemini', 'deepseek', 'openrouter', 'github']) {
      const icon = providers.bundledIcon(P[type]);
      assert.ok(icon && icon.startsWith('data:image/svg+xml;base64,'), `${type} missing SVG data URL`);
      assert.strictEqual(cat[type]?.icon, icon, `${type} catalog icon mismatch`);
      const svg = Buffer.from(icon.split(',')[1], 'base64').toString('utf8');
      assert.ok(svg.includes('<svg') && svg.includes('</svg>'), `${type} invalid SVG payload`);
    }
    for (const type of ['vercel', 'supabase', 'custom']) {
      assert.strictEqual(providers.bundledIcon(P[type]), null, `${type} should not have bundled mascot`);
    }
    console.log('✔ bundled SVG mascots (6 providers + catalog + fallback null)');
  } catch (e) {
    console.error('✖ FAIL bundled SVG mascots:', e.message);
    fail++;
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})();
