import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handle, validate, cleanURL } from '../worker/handler.js';
import { LEGACY_MEMBERSHIP_CONSENT_VERSION, LEGACY_MEMBERSHIP_SCHEMA, MEMBERSHIP_SCHEMA, MEMBERSHIP_CONSENT_VERSION, membershipHeaders } from '../worker/membership.js';
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_leads.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0002_delivery_attempt.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('../migrations/0003_membership_sheet.sql', import.meta.url), 'utf8'));
  const DB = { prepare(sql) { return { bind(...args) { const statement = db.prepare(sql); return { async first() { return statement.get(...args) || null; }, async run() { return statement.run(...args); } }; } }; } };
  return { db, env: { DB, TURNSTILE_SECRET_KEY: 'unit-test-secret', TURNSTILE_SITE_KEY: 'unit-test-key', CONTACT_EMAIL: 'call@shpinat.club', EMAIL_FROM: 'call@shpinat.club', MAILER: {} } };
}
const payload = (kind = 'application') => ({ kind, request_id: crypto.randomUUID(), turnstile_token: 'unit-token', page_url: `https://shpinat.club/${kind === 'application' ? 'apply' : 'contact'}/?email=private@example.org`, attribution: { landing_page: 'https://shpinat.club/?utm_source=qa&utm_medium=test&utm_campaign=funnel&email=private@example.org', referrer: 'https://example.org/private?secret=1', utm_source: 'qa', utm_medium: 'test', utm_campaign: 'funnel', utm_content: 'hero', cta_location: 'hero' }, fields: { name: 'Тест', email: 'qa@example.org', contact: '@test', location: 'UTC+1', occupation: 'Проверка', stage: 'idea', problem: 'Проверка задачи', result: 'Проверка результата', tried: '', commitment: 'yes', heard_from: 'QA', consent: true, website: '', topic: 'format', message: 'Тестовый вопрос' } });
const request = (p, options = {}) => new Request('https://shpinat.club/api/lead', { method: 'POST', headers: { Origin: 'https://shpinat.club', 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1', ...options.headers }, body: JSON.stringify(p) });
const verify = (changes = {}) => async () => Response.json({ success: true, hostname: 'shpinat.club', action: 'application', ...changes });
test('valid application preserves first attribution while stripping unrelated URL parameters', () => {
  const lead = validate(payload());
  assert.equal(lead.attribution.utm_source, 'qa');
  assert.equal(lead.attribution.referrer, 'https://example.org');
  assert.equal(lead.attribution.landing_page, 'https://shpinat.club/?utm_source=qa&utm_medium=test&utm_campaign=funnel');
  assert.equal(lead.page_url, 'https://shpinat.club/apply/');
  assert.equal(lead.consent_version, '2026-11-01');
});
test('short application requires name, a single contact, task and consent', () => {
  for (const key of ['name','problem']) {
    const p = payload(); p.fields[key] = ''; assert.throws(() => validate(p), undefined, key);
  }
  const empty = payload(); empty.fields.email = ''; empty.fields.contact = ''; assert.throws(() => validate(empty));
  const p = payload(); p.fields.consent = 'true'; assert.throws(() => validate(p));
  p.fields.consent = true; p.fields.stage = 'invalid'; assert.throws(() => validate(p));
});
test('minimal application accepts email or messenger and delivers with correct Reply-To', async () => {
  for (const contact of ['qa@example.org', 'Telegram: @test']) {
    const { env, db } = setup(); const p = payload();
    p.fields = { name: 'Тест', contact, problem: 'Хочу проверить идею', consent: true };
    const r = await handle(request(p), env, async message => {
      assert.equal(message.replyTo, contact.includes('@example.org') ? contact : '');
      assert.match(message.text, /Хочу проверить идею/);
    }, verify());
    assert.equal(r.status, 200);
    const row = db.prepare('SELECT * FROM leads').get();
    assert.equal(row.notification_status, 'sent');
    assert.equal(row.email || row.contact, contact);
  }
});
test('question accepts either email or a different contact and requires a message', () => {
  const p = payload('contact'); p.fields.name = ''; p.fields.email = ''; assert.equal(validate(p).fields.contact, '@test');
  p.fields.contact = ''; assert.throws(() => validate(p));
  p.fields.email = 'qa@example.org'; assert.equal(validate(p).fields.email, 'qa@example.org');
  p.fields.message = ''; assert.throws(() => validate(p));
});
test('honeypot, oversized fields, email header injection and untrusted page URLs are rejected', () => {
  for (const modify of [p => p.fields.website = 'spam', p => p.fields.message = 'x'.repeat(2501), p => p.fields.email = 'qa@example.org\nBcc: other@example.org', p => p.page_url = 'https://attacker.example/']) {
    const p = payload(); modify(p); assert.throws(() => validate(p));
  }
  assert.equal(cleanURL('javascript:alert(1)'), '');
});
test('unconfigured backend and unsupported methods fail closed', async () => {
  assert.equal((await handle(request(payload()), {}, () => {})).status, 503);
  assert.equal((await handle(new Request('https://shpinat.club/api/lead'), {}, () => {})).status, 405);
});
test('cross-origin submission is rejected before calling Turnstile or mail', async () => {
  const { env } = setup(); let calls = 0;
  const r = await handle(request(payload(), { headers: { Origin: 'https://attacker.example' } }), env, () => calls++, () => calls++);
  assert.equal(r.status, 403); assert.equal(calls, 0);
});
test('missing, rejected, wrong-host and wrong-action Turnstile tokens never persist or send', async () => {
  for (const change of [{ success: false }, { hostname: 'attacker.example' }, { action: 'contact' }]) {
    const { env, db } = setup(); let sent = 0;
    const r = await handle(request(payload()), env, () => sent++, verify(change));
    assert.equal(r.status, 403); assert.equal(sent, 0); assert.equal(db.prepare('SELECT count(*) AS n FROM leads').get().n, 0);
  }
  const { env } = setup(); const p = payload(); p.turnstile_token = ''; assert.equal((await handle(request(p), env, () => {}, verify())).status, 403);
});
test('success is returned only after persistence and email; repeated id does not send twice', async () => {
  const { env, db } = setup(); let sent = 0; const p = payload();
  const send = async message => { sent++; assert.match(message.text, /utm_source: qa/); assert.match(message.text, /Страница: https:\/\/shpinat.club\/apply\//); assert.equal(message.replyTo, 'qa@example.org'); };
  const result = await handle(request(p), env, send, verify());
  assert.equal(result.status, 200); assert.equal((await result.json()).receipt, p.request_id);
  const row = db.prepare('SELECT * FROM leads').get(); assert.equal(row.notification_status, 'sent'); assert.equal(row.status, 'new'); assert.equal(row.cta_location, 'hero'); assert.equal(row.source, 'qa');
  assert.equal((await handle(request(p), env, send, verify())).status, 200); assert.equal(sent, 1);
});
test('delivery failure is not reported as success; retry reuses the persisted lead', async () => {
  const { env, db } = setup(); const p = payload();
  assert.equal((await handle(request(p), env, async () => { throw Error('mailer failed'); }, verify())).status, 502);
  assert.equal(db.prepare('SELECT notification_status FROM leads').get().notification_status, 'failed');
  assert.equal((await handle(request(p), env, async () => {}, verify())).status, 200);
  assert.equal(db.prepare('SELECT count(*) AS n FROM leads').get().n, 1);
});
test('contact email delivery includes topic, message, timestamp and alternate contact without fabricated Reply-To', async () => {
  const { env } = setup(); const p = payload('contact'); p.fields.email = '';
  const r = await handle(request(p), env, async message => { assert.equal(message.replyTo, ''); assert.match(message.text, /Вопрос по формату/); assert.match(message.text, /Тестовый вопрос/); assert.match(message.text, /Время UTC:/); assert.match(message.text, /Другой контакт: @test/); }, verify({ action: 'contact' }));
  assert.equal(r.status, 200);
});
test('daily abuse limit is enforced', async () => {
  const { env } = setup();
  for (let i=0;i<15;i++) assert.equal((await handle(request(payload()), env, async () => {}, verify())).status, 200);
  assert.equal((await handle(request(payload()), env, async () => {}, verify())).status, 429);
});
test('a crashed delivery attempt can be reclaimed after two minutes', async () => {
  const { env, db } = setup(); const p = payload();
  await handle(request(p), env, async () => { throw Error('simulated failure'); }, verify());
  db.prepare("UPDATE leads SET notification_status='sending',notification_attempted_at=? WHERE id=?").run(new Date(Date.now()-180000).toISOString(), p.request_id);
  let sent = 0;
  assert.equal((await handle(request(p), env, async () => sent++, verify())).status, 200);
  assert.equal(sent, 1);
  assert.equal(db.prepare('SELECT notification_status FROM leads').get().notification_status, 'sent');
});

function membershipPayload() {
  return {
    ...payload(),
    form_schema: MEMBERSHIP_SCHEMA,
    fields: {
      name: 'Тест',
      last_name: 'Анкетов',
      birth_year: '1988',
      location: 'Подгорица, Черногория',
      email: 'qa@example.org',
      telegram: '@test',
      education: 'Инженерное',
      role: 'Руководитель проекта',
      bio: '=1+1',
      expectations: 'Обмен опытом',
      contribution: 'Разбор операций',
      consent: true
    }
  };
}

function mockSheets(env, { loseAppendReply = false } = {}) {
  env.GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL = 'test@fixture.iam.gserviceaccount.com';
  env.GOOGLE_WIF_AUDIENCE = '//iam.googleapis.com/projects/1234/locations/global/workloadIdentityPools/test-pool/providers/test-provider';
  env.GOOGLE_WIF_LEAF_DER = 'a'.repeat(128);
  env.MEMBERSHIP_SPREADSHEET_ID = 'test_sheet_1234567890123456';
  const rows = [];
  let requests = 0;
  env.GOOGLE_WIF_CERTIFICATE = { async fetch(input, init) {
    requests++;
    assert.equal(input, 'https://sts.mtls.googleapis.com/v1/token');
    assert.equal(init.method, 'POST');
    const exchange = JSON.parse(init.body);
    assert.equal(exchange.audience, env.GOOGLE_WIF_AUDIENCE);
    assert.equal(exchange.subject_token_type, 'urn:ietf:params:oauth:token-type:mtls');
    assert.deepEqual(JSON.parse(exchange.subject_token), [env.GOOGLE_WIF_LEAF_DER]);
    return Response.json({ access_token: 'test-federated-token' });
  } };
  async function fetcher(input, init) {
    const url = new URL(input);
    if (url.hostname === 'challenges.cloudflare.com') return verify()();
    requests++;
    if (url.hostname === 'iamcredentials.googleapis.com') {
      assert.equal(init.method, 'POST');
      assert.ok(url.pathname.endsWith('/' + env.GOOGLE_SHEETS_SERVICE_ACCOUNT_EMAIL + ':generateAccessToken'));
      assert.equal(init.headers.Authorization, 'Bearer test-federated-token');
      assert.deepEqual(JSON.parse(init.body), { scope: ['https://www.googleapis.com/auth/spreadsheets'], lifetime: '900s' });
      return Response.json({ accessToken: 'test-google-token' });
    }
    assert.equal(url.hostname, 'sheets.googleapis.com');
    assert.equal(init.headers.Authorization, 'Bearer test-google-token');
    const path = decodeURIComponent(url.pathname);
    if (path.endsWith("'Заявки'!A2:A")) return Response.json({ values: rows.map(row => row.slice(0, 1)) });
    assert.ok(path.endsWith("'Заявки'!A:P:append"));
    assert.equal(url.searchParams.get('valueInputOption'), 'RAW');
    assert.equal(init.method, 'POST');
    rows.push(JSON.parse(init.body).values[0]);
    if (loseAppendReply) throw new Error('Connection ended after commit');
    return Response.json({ updates: { updatedRows: 1 } });
  }
  return { rows, fetcher, get requests() { return requests; } };
}

test('membership validates the full form, accepts no recommender and records its own consent version', () => {
  const p = membershipPayload();
  const lead = validate(p);
  assert.equal(lead.consent_version, MEMBERSHIP_CONSENT_VERSION);
  assert.equal(lead.fields.email, 'qa@example.org');
  assert.equal(lead.fields.referred_by, '');
  assert.ok(!Object.hasOwn(lead.fields, 'problem'));
  for (const name of ['name', 'last_name', 'birth_year', 'location', 'email', 'telegram', 'education', 'role', 'bio', 'expectations', 'contribution', 'consent']) {
    assert.throws(() => validate({ ...p, fields: { ...p.fields, [name]: '' } }), undefined, name);
  }
  p.fields.birth_year = '9999';
  assert.throws(() => validate(p), /год рождения/);
  assert.throws(() => validate({ ...p, kind: 'contact' }), /Обнови страницу/);
});

test('membership refuses to collect data until Sheets is configured and contact stays available', async () => {
  const { env, db } = setup();
  const config = await handle(new Request('https://internal/config'), env, () => {});
  assert.deepEqual(await config.json(), {
    ready: true,
    membershipReady: false,
    turnstileSiteKey: env.TURNSTILE_SITE_KEY,
    contactEmail: env.CONTACT_EMAIL
  });
  const response = await handle(request(membershipPayload()), env, assert.fail, assert.fail);
  assert.equal(response.status, 503);
  assert.equal(db.prepare('SELECT count(*) AS n FROM leads').get().n, 0);
  assert.equal((await handle(request(payload('contact')), env, async () => {}, verify({ action: 'contact' }))).status, 200);
});

test('membership writes the complete row as raw data, then sends a separate email, at most once per receipt', async () => {
  const { env, db } = setup();
  const sheets = mockSheets(env);
  const p = membershipPayload();
  let sent = 0;
  const send = async message => {
    assert.equal(sheets.rows.length, 1);
    sent++;
    assert.match(message.subject, /Заявка на вступление/);
    assert.match(message.text, /Фамилия: Анкетов/);
    assert.match(message.text, /Краткая биография: =1\+1/);
    assert.equal(message.replyTo, 'qa@example.org');
  };
  assert.equal((await handle(request(p), env, send, sheets.fetcher)).status, 200);
  assert.equal((await handle(request(p), env, send, sheets.fetcher)).status, 200);
  assert.equal(sent, 1);
  assert.equal(sheets.requests, 4);
  assert.equal(sheets.rows[0].length, membershipHeaders.length);
  assert.equal(sheets.rows[0][0], p.request_id);
  assert.ok(typeof sheets.rows[0][1] === 'number');
  assert.deepEqual(sheets.rows[0].slice(2), [
    'Тест', 'Анкетов', 1988, 'Подгорица, Черногория', 'qa@example.org', '@test',
    'Инженерное', 'Руководитель проекта', '=1+1', 'Обмен опытом', 'Разбор операций', '',
    true, MEMBERSHIP_CONSENT_VERSION
  ]);
  const saved = db.prepare('SELECT * FROM leads').get();
  assert.ok(saved.membership_sheet_saved_at);
  assert.equal(saved.consent_version, MEMBERSHIP_CONSENT_VERSION);
  assert.equal(saved.notification_status, 'sent');
});

test('membership retries a lost Sheets reply and failed email without a second Sheet row', async () => {
  const { env } = setup();
  const sheets = mockSheets(env, { loseAppendReply: true });
  const p = membershipPayload();
  let emails = 0;
  const send = async () => { if (++emails === 1) throw Error('simulated mail error'); };
  assert.equal((await handle(request(p), env, send, sheets.fetcher)).status, 502);
  assert.equal(emails, 0);
  assert.equal((await handle(request(p), env, send, sheets.fetcher)).status, 502);
  assert.equal((await handle(request(p), env, send, sheets.fetcher)).status, 200);
  assert.equal(emails, 2);
  assert.equal(sheets.rows.length, 1);
  assert.equal(sheets.requests, 7);
});

test('the 29 November membership schema remains valid and maps its combined contact into the current Sheet columns', async () => {
  const { env, db } = setup();
  const sheets = mockSheets(env);
  const p = membershipPayload();
  p.form_schema = LEGACY_MEMBERSHIP_SCHEMA;
  p.fields = {
    name: 'Старый',
    last_name: 'Формат',
    birth_year: '1985',
    education: 'Высшее',
    role: 'Автор',
    bio: 'Краткая биография',
    expectations: 'Общение',
    contribution: 'Опыт',
    contact: '@legacy',
    consent: true
  };
  const lead = validate(p);
  assert.equal(lead.consent_version, LEGACY_MEMBERSHIP_CONSENT_VERSION);
  assert.equal((await handle(request(p), env, async () => { throw Error('simulated mail error'); }, sheets.fetcher)).status, 502);
  const saved = JSON.parse(db.prepare('SELECT data_json FROM leads WHERE id = ?').get(p.request_id).data_json);
  const { email, contact, ...fields } = saved.fields;
  saved.fields = { email, contact, ...fields };
  db.prepare('UPDATE leads SET data_json = ? WHERE id = ?').run(JSON.stringify(saved), p.request_id);
  assert.equal((await handle(request(p), env, async () => {}, sheets.fetcher)).status, 200);
  assert.equal(sheets.rows.length, 1);
  assert.deepEqual(sheets.rows[0].slice(2, 8), ['Старый', 'Формат', 1985, '', '', '@legacy']);
});
