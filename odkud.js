const ODKUD_RE = /^\/clanky\/([a-z0-9-]{1,120})$/;
const Z_RE = /^[a-z0-9-]{1,120}$/;
function slugZReferreru(referrer, origin) {
  try {
    const u = new URL(referrer);
    if (u.origin !== origin) return '';
    const m = ODKUD_RE.exec(u.pathname);
    return m ? m[1] : '';
  } catch { return ''; }
}
function slugZUrl(search) {
  try {
    const z = new URLSearchParams(search).get('z') || '';
    return Z_RE.test(z) ? z : '';
  } catch { return ''; }
}
// T1204-9: ?z=<slug> se pridava az pri kliknuti, staticke href zustava (SEO, kontrola E6).
function sZ(href, origin, z) {
  if (!z || !href || href.startsWith('#')) return '';
  try {
    const u = new URL(href, origin);
    if (u.origin !== origin || u.pathname.startsWith('/clanky/')) return '';
    u.searchParams.set('z', z);
    return u.href;
  } catch { return ''; }
}
if (typeof document !== 'undefined') {
  const m = ODKUD_RE.exec(location.pathname);
  const z = m && m[1] !== 'index' ? m[1] : slugZUrl(location.search);
  const klik = (e) => {
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    const h = a && sZ(a.getAttribute('href'), location.origin, z);
    if (h) a.href = h;
  };
  document.addEventListener('click', klik, true);
  document.addEventListener('auxclick', klik, true);
  document.addEventListener('DOMContentLoaded', () => {
    const s = slugZUrl(location.search) || slugZReferreru(document.referrer, location.origin);
    if (s) document.querySelectorAll('input[name="odkud"]').forEach((i) => { i.value = s; });
  });
}
