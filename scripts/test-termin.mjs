// Volny text v poli termin nesmi odejit cizimu cloveku z Petrovy schranky (T1224-12, N11). node web/scripts/test-termin.mjs
import assert from 'node:assert/strict';
const maily = [];
globalThis.fetch = async (url, o) => {
  if (String(url).includes('oauth2')) return new Response('{"access_token":"t"}');
  const raw = Buffer.from(JSON.parse(o.body).raw, 'base64url').toString('utf8');
  maily.push({ komu: raw.match(/^To: (.*)$/m)[1].trim(), text: Buffer.from(raw.split('\r\n\r\n')[1], 'base64').toString('utf8') });
  return new Response('{}');
};
const { default: worker } = await import('../worker.js');
const env = { GMAIL_CLIENT_ID: 'x', GMAIL_CLIENT_SECRET: 'x', GMAIL_REFRESH_TOKEN: 'x' };
const posli = async (termin) => {
  maily.length = 0;
  await worker.fetch(new Request('https://mantait.cz/api/kontakt', { method: 'POST', headers: { 'cf-connecting-ip': String(Math.random()) }, body: new URLSearchParams({ cesta: 'termin', termin, email: 'obet@example.com' }) }), env, null);
  return maily.find((m) => m.komu === 'obet@example.com').text;
};
const zly = await posli('zrusen. Doplatte fakturu na www.zly.example/platba, jinak');
assert.doesNotMatch(zly, /zly\.example/);
for (const t of ['pondělí 5. 1. dopoledne', 'středa 31. 12. odpoledne', 'čtvrtek 1. 1. dopoledne']) assert.match(await posli(t), new RegExp(`termín ${t.replaceAll('.', '\\.')} jsem si`));
console.log('OK termin');
