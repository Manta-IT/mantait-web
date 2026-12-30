// Roboti v hlidaci vyzev (T1230): 30. 12. 2026 prislo za den 24 prihlasek s cizimi adresami a uzemim "US"
// a na kazdou odesel potvrzovaci mail z Petrovy schranky. Cely Worker, D1 = skutecne SQLite, Gmail podvrzeny.
//   node web/scripts/test-hlidac-roboti.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { mock, test } from 'node:test';
import worker from '../worker.js';

const soubor = (cesta) => readFileSync(new URL(`../${cesta}`, import.meta.url), 'utf8');
const PETR = 'petr.kokoska@mantait.cz';
const HODINA = 3600000;
const STROP = 20;

let odeslane; let gmailLezi = false;
globalThis.fetch = async (url, init) => {
  if (String(url).includes('oauth2')) return new Response('{"access_token":"t"}');
  if (gmailLezi) return new Response('nejde', { status: 500 });
  const zprava = Buffer.from(JSON.parse(init.body).raw, 'base64url').toString();
  const [hlavicky, telo] = zprava.split('\r\n\r\n');
  odeslane.push({ to: /^To: (.*)$/m.exec(hlavicky)[1], hlavicky, telo: Buffer.from(telo, 'base64').toString() });
  return new Response('{}');
};
console.log = () => {};
console.error = () => {};

let sql; let env;
const radky = () => sql.prepare('SELECT * FROM souhlas_udalosti ORDER BY id').all();
const cizim = () => odeslane.filter((m) => m.to !== PETR);
const priprav = () => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-30T08:00:00Z') });
  odeslane = [];
  sql = new DatabaseSync(':memory:');
  sql.exec(soubor('schema/souhlas.sql'));
  const prepare = (text) => ({ bind: (...a) => ({
    run: async () => sql.prepare(text).run(...a),
    first: async () => sql.prepare(text).get(...a) ?? null,
  }) });
  env = { GMAIL_CLIENT_ID: 'x', GMAIL_CLIENT_SECRET: 'x', GMAIL_REFRESH_TOKEN: 'x', MANTA_SOUHLAS_KLIC: 'k', DB: { prepare } };
};

let ip = 0;
const posli = (cesta, pole) => worker.fetch(new Request(`https://mantait.cz${cesta}`, {
  method: 'POST', body: new URLSearchParams(pole), headers: { 'cf-connecting-ip': `10.0.${ip >> 8}.${ip++ & 255}` },
}), env, null);
const prihlaska = (email, region = 'Vysočina', obor = 'strojírenství') => posli('/api/hlidac', { email, region, obor, souhlas: 'ano', kontrolni_udaj: '' });

test('vlna z 30. 12.: 24 cizich adres s uzemim US, nic neodejde ani se nezapise', async () => {
  priprav();
  for (let i = 0; i < 24; i++) assert.equal((await prihlaska(`obet${i}@gmail.com`, 'US', 'Michel')).status, 400);
  for (const jinde of ['Austin', 'California', 'Praga', 'Brandenburg', '-']) assert.equal((await prihlaska('obet@gmail.com', jinde)).status, 400, jinde);
  assert.deepEqual([odeslane.length, radky().length], [0, 0]);
});

test('clovek z kterehokoli kraje projde, i bez hacku a s dovetkem', async () => {
  const html = soubor('hlidac-vyzev.html');
  const nabidka = [...html.matchAll(/<option value="([^"]+)">/g)].map((m) => m[1]);
  assert.equal(nabidka.length, 14, 'stranka nabizi 14 kraju');
  for (const kraj of [...nabidka, 'Brno', 'Ústí nad Labem', 'Hradec Králové', 'kraj vysocina', 'OLOMOUCKÝ KRAJ', 'hl. m. Praha', 'Kutná Hora, Středočeský', 'moravskoslezsky']) {
    priprav();
    const r = await prihlaska('jana@firma.cz', kraj);
    assert.equal(r.status, 303, kraj);
    assert.deepEqual([cizim().length, radky().length, radky()[0].region], [1, 1, kraj]);
  }
});

test('na jednu adresu nejvys jeden mail za den, odpoved nic neprozradi', async () => {
  priprav();
  const prvni = await prihlaska('jana@firma.cz');
  const druha = await prihlaska('Jana@Firma.cz', 'Praha');
  assert.deepEqual([druha.status, druha.headers.get('Location')], [prvni.status, prvni.headers.get('Location')]);
  assert.deepEqual([cizim().length, radky().length], [1, 1]);
  mock.timers.tick(25 * HODINA);
  await prihlaska('jana@firma.cz');
  assert.equal(cizim().length, 2, 'druhy den smi znovu');
});

test('kdyz Gmail mail neposle, clovek to smi hned zkusit znovu', async () => {
  priprav();
  gmailLezi = true;
  await prihlaska('jana@firma.cz').finally(() => { gmailLezi = false; });
  assert.equal(radky().length, 0);
  await prihlaska('jana@firma.cz');
  assert.deepEqual([cizim().length, radky().length], [1, 1]);
});

test('strop za den plati pro vsechny dohromady a Petr se o nem dozvi jednim mailem', async () => {
  priprav();
  for (let i = 0; i < STROP + 5; i++) {
    const r = await prihlaska(`clovek${i}@firma.cz`);
    assert.equal(r.status, i < STROP ? 303 : 429, `prihlaska ${i + 1}`);
  }
  assert.deepEqual([cizim().length, radky().length], [STROP, STROP]);
  const varovani = odeslane.filter((m) => m.to === PETR);
  assert.equal(varovani.length, 1);
  assert.match(varovani[0].telo, /20 přihlášek/);
  mock.timers.tick(25 * HODINA);
  assert.equal((await prihlaska('dalsi@firma.cz')).status, 303, 'druhy den zase bere');
});

test('soubezne prihlasky strop ani jednu adresu nepreskoci', async () => {
  priprav();
  for (let i = 0; i < STROP - 2; i++) await prihlaska(`clovek${i}@firma.cz`);
  const stav = await Promise.all(['jana', 'jana', 'petra', 'eva', 'ota'].map((x) => prihlaska(`${x}@firma.cz`).then((r) => r.status)));
  assert.deepEqual(stav, [303, 303, 303, 429, 429], 'jana dvakrat stejna odpoved, petra se vesla, dalsi ne');
  assert.deepEqual([cizim().length, new Set(cizim().map((m) => m.to)).size, radky().length], [STROP, STROP, STROP]);
  assert.equal(odeslane.filter((m) => m.to === PETR).length, 1, 'jedno upozorneni');
});

test('dvacaty mail neodejde: upozorneni az po tom, ktery odesel', async () => {
  priprav();
  for (let i = 0; i < STROP - 1; i++) await prihlaska(`clovek${i}@firma.cz`);
  gmailLezi = true;
  await prihlaska('jana@firma.cz').finally(() => { gmailLezi = false; });
  assert.deepEqual([radky().length, odeslane.filter((m) => m.to === PETR).length], [STROP - 1, 0]);
  await prihlaska('jana@firma.cz');
  assert.deepEqual([radky().length, odeslane.filter((m) => m.to === PETR).length], [STROP, 1]);
});

test('databaze po zapisu vypadne: mail presto odejde, nikdo neceka do zitrka', async () => {
  priprav();
  const { prepare } = env.DB;
  env.DB = { prepare: (text) => { if (text.startsWith('SELECT')) throw new Error('D1 vypadla'); return prepare(text); } };
  const r = await prihlaska('jana@firma.cz').catch((e) => e);
  assert.deepEqual([r.status, cizim().length, radky().length], [303, 1, 1]);
});

test('dotaznik pres strop neztrati zajemce, jen neposle odkaz', async () => {
  priprav();
  for (let i = 0; i < STROP; i++) await prihlaska(`clovek${i}@firma.cz`);
  odeslane = [];
  const r = await posli('/api/dotaznik', { email: 'zajemce@firma.cz', zamer: 'stroj', mas: 'zalabi', hlidac: 'ano' });
  assert.ok(r.headers.get('Location').endsWith('/dekujeme'));
  assert.deepEqual(odeslane.map((m) => m.to), [PETR, 'zajemce@firma.cz'], 'zprava Petrovi a podekovani, zadny odkaz');
  assert.ok(!odeslane[1].telo.includes('/api/souhlas/'));
});

test('samotne otevreni odkazu nepotvrdi, potvrdi az tlacitko', async () => {
  priprav();
  await prihlaska('jana@firma.cz');
  const odkaz = /https:\/\/mantait\.cz\/api\/souhlas\/potvrd\?t=\S+/.exec(cizim()[0].telo)[0];
  for (const method of ['GET', 'HEAD', 'GET']) {
    const r = await worker.fetch(new Request(odkaz, { method }), env, null);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('Referrer-Policy'), 'no-referrer');
    assert.equal(r.headers.get('Cache-Control'), 'private, no-store');
    if (method === 'GET') assert.match(await r.text(), /<form method="post">\s*<button/);
  }
  assert.deepEqual(radky().map((x) => x.udalost), ['zapsan'], 'ochrana posty odkaz otevrela, souhlas nevznikl');
  const r = await worker.fetch(new Request(odkaz, { method: 'POST' }), env, null);
  assert.ok(r.headers.get('Location').endsWith('/hlidac-vyzev/potvrzeno'));
  assert.deepEqual(radky().map((x) => x.udalost), ['zapsan', 'potvrzen']);
});

test('cizi text se do hlavicky mailu nedostane zadnym formularem', async () => {
  const pasti = ['Vyhrali.jste-na.podvod.com<obet@x.cz>', 'a,b@x.cz', '"vzkaz"<obet@x.cz>', 'obet@x.cz;', 'obet@x', 'x:obet@x.cz'];
  const formulare = [['/api/hlidac', { region: 'Praha', obor: 'x', souhlas: 'ano' }], ['/api/kontakt', { zprava: 'x', telefon: '1' }],
    ['/api/dotaznik', { zamer: 'x' }], ['/api/dodavatel', { ico: '12345678' }], ['/api/pristup', { text: 'x' }]];
  for (const [cesta, pole] of formulare) {
    for (const email of pasti) {
      priprav();
      assert.equal((await posli(cesta, { ...pole, email })).status, 400, `${cesta} ${email}`);
      assert.equal(odeslane.length, 0);
    }
    for (const email of ['jan.novak+dotace@firma-x.co.uk', "o'neil_1@x.cz", 'JAN@FIRMA.CZ']) {
      priprav();
      assert.equal((await posli(cesta, { ...pole, email })).status, 303, `${cesta} ${email}`);
    }
  }
});
