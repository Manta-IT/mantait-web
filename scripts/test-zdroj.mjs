// T0924-185: lead z /kalkulacka musi nest zdroj a utm_campaign az do mailu
// a presmerovani na /dekujeme?zdroj=... (konverze Ads). Gmail API je podvrzene.
//   node web/scripts/test-zdroj.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import worker from '../worker.js';

const dekoduj = (b) => new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
const odeslane = [];
globalThis.fetch = async (url, init) => {
  if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 't' }));
  const text = dekoduj(JSON.parse(init.body).raw.replace(/-/g, '+').replace(/_/g, '/'));
  const [hlavicky, telo] = text.split('\r\n\r\n');
  odeslane.push({ to: /^To: (.*)$/m.exec(hlavicky)[1], telo: dekoduj(telo.trim()) });
  return new Response('{}');
};
const env = { GMAIL_CLIENT_ID: 'x', GMAIL_CLIENT_SECRET: 'x', GMAIL_REFRESH_TOKEN: 'x' };

async function posli(formular, pole) {
  odeslane.length = 0;
  const res = await worker.fetch(new Request(`https://mantait.cz/api/${formular}`, {
    method: 'POST', body: new URLSearchParams(pole),
    headers: { 'cf-connecting-ip': String(Math.random()) },
  }), env, null);
  assert.equal(res.status, 303);
  return { location: res.headers.get('Location'), notifikace: odeslane[0].telo };
}

const zaklad = { cesta: 'zprava', kontrolni_udaj: '', jmeno: 'Jan', telefon: '777 123 456', zprava: 'Spocital jsem si to.' };

let r = await posli('kontakt', { ...zaklad, zdroj: 'kalkulacka', utm_campaign: 'ai-kalkulacka' });
assert.match(r.notifikace, /^zdroj: kalkulacka$/m);
assert.match(r.notifikace, /^utm_campaign: ai-kalkulacka$/m);
assert.ok(r.location.endsWith('/dekujeme?zdroj=kalkulacka'), r.location);
console.log('kontakt se zdrojem: pole v mailu + /dekujeme?zdroj=kalkulacka OK');

r = await posli('kontakt', zaklad);
assert.ok(r.location.endsWith('/dekujeme'), r.location);
assert.doesNotMatch(r.notifikace, /^zdroj:/m);
console.log('kontakt bez zdroje: /dekujeme beze zmeny OK');

r = await posli('kontakt', { ...zaklad, zdroj: '<script>' });
assert.ok(r.location.endsWith('/dekujeme'), r.location);
console.log('neplatny zdroj do URL neprojde OK');

r = await posli('dotaznik', { email: 'a@b.cz', zdroj: 'kalkulacka' });
assert.ok(r.location.endsWith('/dekujeme'), r.location);
assert.doesNotMatch(r.notifikace, /zdroj/);
console.log('dotaznik: zdroj ignorovan OK');

const slug = 'nukib-hlasi-vyzvy-123';
r = await posli('kontakt', { ...zaklad, odkud: slug });
assert.match(r.notifikace, new RegExp(`^odkud: ${slug}$`, 'm'));
assert.ok(r.location.endsWith('/dekujeme'), r.location);
r = await posli('dotaznik', { email: 'a@b.cz', odkud: slug });
assert.match(r.notifikace, new RegExp(`^odkud: ${slug}$`, 'm'));
console.log('odkud platny: kontakt i dotaznik nesou radek v mailu OK');

for (const spatne of ['<script>', '/clanky/../x', 'a'.repeat(121)]) {
  r = await posli('kontakt', { ...zaklad, odkud: spatne });
  assert.doesNotMatch(r.notifikace, /^odkud:/m);
  r = await posli('dotaznik', { email: 'a@b.cz', odkud: spatne });
  assert.doesNotMatch(r.notifikace, /^odkud:/m);
}
console.log('odkud neplatny: tise zahozen, 303 OK');

r = await posli('kontakt', zaklad);
assert.doesNotMatch(r.notifikace, /^odkud:/m);
r = await posli('dotaznik', { email: 'a@b.cz' });
assert.doesNotMatch(r.notifikace, /^odkud:/m);
console.log('odkud chybejici: bez radku OK');

const kodOdkud = fs.readFileSync(new URL('../odkud.js', import.meta.url), 'utf8');
assert.ok(Buffer.byteLength(kodOdkud) < 2048, 'odkud.js >= 2 KB'); // T1204-9, P2 ve specs/clanky-lidi
for (const zakazano of ['localStorage', 'sessionStorage', 'document.cookie']) {
  assert.ok(!kodOdkud.includes(zakazano), zakazano);
}
const ctx = { URL, URLSearchParams };
vm.runInNewContext(kodOdkud, ctx);
const O = 'https://mantait.cz';
assert.equal(ctx.slugZReferreru(`${O}/clanky/x-1`, O), 'x-1');
for (const ref of ['https://jinde.cz/clanky/x-1', `${O}/clanky/../x`, `${O}/clanky/seznamy/x`, `${O}/dotace-mas`, '']) {
  assert.equal(ctx.slugZReferreru(ref, O), '', ref);
}
console.log('odkud.js: slugZReferreru, velikost, bez uloziste OK');

// T1204-9: ?z=<slug> z URL ma prednost pred referrerem; na clanku se ?z= pridava k odkazum pri kliknuti.
for (const [vstup, cekam] of [
  ['?z=x-1', 'x-1'], ['?a=1&z=x-1', 'x-1'], ['?z=X-1', ''], ['?z=<script>', ''], ['?z=../x', ''],
  [`?z=${'a'.repeat(121)}`, ''], [`?z=${'a'.repeat(120)}`, 'a'.repeat(120)], ['', ''], ['?z=', ''], ['?zz=x-1', ''],
]) assert.equal(ctx.slugZUrl(vstup), cekam, vstup);
for (const [href, z, cekam] of [
  ['/reseni-vedeni-it', 'x-1', `${O}/reseni-vedeni-it?z=x-1`],
  ['/#napiste', 'x-1', `${O}/?z=x-1#napiste`],
  ['/dotace-mas?mas=a#overeni', 'x-1', `${O}/dotace-mas?mas=a&z=x-1#overeni`],
  ['/kontakt?z=stary', 'x-1', `${O}/kontakt?z=x-1`],
  [`${O}/kontakt`, 'x-1', `${O}/kontakt?z=x-1`],
  ['/clanky/jiny', 'x-1', ''], ['/clanky/seznamy/x', 'x-1', ''], ['#sekce', 'x-1', ''],
  ['https://jinde.cz/x', 'x-1', ''], ['mailto:a@b.cz', 'x-1', ''], ['tel:+420', 'x-1', ''],
  ['/kontakt', '', ''], ['', 'x-1', ''], [null, 'x-1', ''], ['http://[', 'x-1', ''],
]) assert.equal(ctx.sZ(href, O, z), cekam, `${href} z=${z}`);
console.log('odkud.js: slugZUrl a sZ OK');

function spustHandler(referrer, { pathname = '/kontakt', search = '' } = {}) {
  const inputy = [{ value: '' }, { value: '' }];
  const selektory = [];
  const handlery = {};
  const kontext = {
    URL, URLSearchParams,
    location: { origin: O, pathname, search },
    document: {
      referrer,
      addEventListener: (ev, fn, capture) => { handlery[ev] = { fn, capture }; },
      querySelectorAll: (sel) => { selektory.push(sel); return sel === 'input[name="odkud"]' ? inputy : []; },
    },
  };
  vm.runInNewContext(kodOdkud, kontext);
  assert.equal(typeof handlery.DOMContentLoaded?.fn, 'function', 'odkud.js neregistruje DOMContentLoaded');
  handlery.DOMContentLoaded.fn();
  return { inputy, selektory, handlery };
}

const platny = spustHandler(`${O}/clanky/x-1`);
assert.deepEqual(platny.inputy.map((i) => i.value), ['x-1', 'x-1']);
assert.ok(platny.selektory.includes('input[name="odkud"]'), platny.selektory.join());
for (const ref of ['https://jinde.cz/clanky/x-1', `${O}/dotace-mas`]) {
  assert.deepEqual(spustHandler(ref).inputy.map((i) => i.value), ['', ''], ref);
}
for (const [search, ref, cekam] of [
  ['?z=x-2', `${O}/clanky/x-1`, 'x-2'],
  ['?z=<script>', `${O}/clanky/x-1`, 'x-1'],
  ['', `${O}/dotace-mas`, ''],
  ['?z=x-2', '', 'x-2'],
]) assert.deepEqual(spustHandler(ref, { search }).inputy.map((i) => i.value), [cekam, cekam], `${search} ${ref}`);
console.log('odkud.js: handler plni input[name="odkud"], ?z= ma prednost OK');

function klikni(pathname, search, href, { aux = false, bezOdkazu = false } = {}) {
  const { handlery } = spustHandler('', { pathname, search });
  const ev = aux ? 'auxclick' : 'click';
  assert.equal(handlery[ev]?.capture, true, `${ev} musi byt v capture fazi`);
  const a = { href: `puvodni:${href}`, getAttribute: (jm) => (jm === 'href' ? href : null) };
  const target = { closest: (sel) => (sel === 'a[href]' && !bezOdkazu ? a : null) };
  handlery[ev].fn({ target });
  return a.href;
}
assert.equal(klikni('/clanky/x-1', '', '/reseni-mapa-firmy'), `${O}/reseni-mapa-firmy?z=x-1`);
assert.equal(klikni('/clanky/x-1', '', '/reseni-mapa-firmy', { aux: true }), `${O}/reseni-mapa-firmy?z=x-1`);
assert.equal(klikni('/clanky/x-1', '?z=jiny', '/kontakt'), `${O}/kontakt?z=x-1`);
assert.equal(klikni('/clanky/x-1', '', '/clanky/jiny'), 'puvodni:/clanky/jiny');
assert.equal(klikni('/clanky/index', '', '/kontakt'), 'puvodni:/kontakt');
assert.equal(klikni('/reseni-vedeni-it', '?z=x-1', '/#napiste'), `${O}/?z=x-1#napiste`);
assert.equal(klikni('/reseni-vedeni-it', '', '/#napiste'), 'puvodni:/#napiste');
assert.equal(klikni('/clanky/x-1', '', '/kontakt', { bezOdkazu: true }), 'puvodni:/kontakt');
const { handlery: hl } = spustHandler('', { pathname: '/clanky/x-1' });
hl.click.fn({ target: null });
hl.click.fn({ target: {} });
console.log('odkud.js: klik na clanku a sluzbe predava ?z= OK');

for (const [soubor, id] of [['../dotace-mas.html', 'dotaznik'], ['../index.html', 'formular'], ['../kontakt.html', 'kontakt-form']]) {
  const html = fs.readFileSync(new URL(soubor, import.meta.url), 'utf8');
  const m = new RegExp(`<form[^>]*id="${id}"[^>]*>([\\s\\S]*?)</form>`).exec(html);
  assert.ok(m, `${soubor}: formular #${id} nenalezen`);
  assert.match(m[1], /<input type="hidden" name="odkud" value="">/, soubor);
  assert.match(html, /<script src="\/odkud\.js(\?v=[0-9a-f]+)?" defer><\/script>/, soubor);
}
console.log('odkud: input ve formularich a skript ve strankach OK');

// T1204-9: kazdy formular kontakt/dotaznik nese skryte odkud, stranka nacita odkud.js; clanky a stranky z prenosu taky.
const WEB = new URL('../', import.meta.url);
const SKRIPT_RE = /<script src="\/odkud\.js(\?v=[0-9a-f]+)?" defer><\/script>/;
const FORM_RE = /<form\b[^>]*action="\/api\/(?:kontakt|dotaznik)"[^>]*>([\s\S]*?)<\/form>/g;
const stranky = [
  ...fs.readdirSync(WEB).filter((f) => f.endsWith('.html')),
  ...fs.readdirSync(new URL('clanky/', WEB)).filter((f) => f.endsWith('.html')).map((f) => `clanky/${f}`),
];
let formularu = 0;
for (const soubor of stranky) {
  const html = fs.readFileSync(new URL(soubor, WEB), 'utf8');
  const formy = [...html.matchAll(FORM_RE)];
  for (const f of formy) assert.match(f[1], /<input type="hidden" name="odkud" value="">/, `${soubor}: formular bez odkud`);
  formularu += formy.length;
  const musi = formy.length > 0 || (soubor.startsWith('clanky/') && soubor !== 'clanky/index.html');
  if (musi) assert.match(html, SKRIPT_RE, `${soubor}: nenacita /odkud.js`);
}
assert.ok(formularu >= 13, `formularu ${formularu}`);
const prenos = fs.readFileSync(new URL('../specs/web-redesign/prenos.py', WEB), 'utf8');
const cile = [...prenos.matchAll(/'[^']+\.html':\s*\('([^']+\.html)'/g)].map((m) => m[1]);
assert.ok(cile.length >= 12 && cile.includes('index.html') && cile.includes('o-mne.html'), cile.join());
for (const cil of cile) assert.match(fs.readFileSync(new URL(cil, WEB), 'utf8'), SKRIPT_RE, `${cil}: nenacita /odkud.js`);
console.log(`odkud: ${formularu} formularu s odkud, clanky a stranky z prenosu nacitaji odkud.js OK`);
