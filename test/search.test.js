'use strict';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  bingSearchUrl, decodeBingRedirect, parseBingHtml, parseBingImages,
  parseBingNews, parseBingVideos, parseSuggestions, highlightParts,
  fetchSearch, clearSearchCache,
} = require('../src/lib/search');
const { renderSearchPage, searchHref } = require('../src/lib/searchPage');

const read = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
const fixture = read('bing-search.html');

beforeEach(() => clearSearchCache());

test('parser extracts real results from saved Bing fixture', () => {
  const data = parseBingHtml(fixture);
  assert.ok(data.results.length >= 5, `results=${data.results.length}`);
  assert.match(data.count, /443,000/);
  const first = data.results[0];
  assert.match(first.title, /Orca/);
  assert.equal(first.domain, 'en.m.wikipedia.org');
  assert.ok(first.snippet.length > 20);
  assert.ok(Array.isArray(first.sitelinks));
});

test('result links go direct to sites, never through bing.com', () => {
  const data = parseBingHtml(fixture);
  for (const r of data.results) {
    assert.ok(/^https:\/\//.test(r.url), r.url);
    assert.ok(!r.url.includes('bing.com'), r.url);
    for (const s of r.sitelinks) assert.ok(!s.url.includes('bing.com'), s.url);
  }
});

test('decodeBingRedirect unwraps ck/a and rejects Bing verticals', () => {
  const wrapped = 'https://www.bing.com/ck/a?!&&p=x&u=a1aHR0cHM6Ly9leGFtcGxlLmNvbS9vcmNh&ntb=1';
  assert.equal(decodeBingRedirect(wrapped), 'https://example.com/orca');
  const vertical = 'https://www.bing.com/ck/a?!&&u=a1L2ltYWdlcy9zZWFyY2g_cT1vcmNh';
  assert.equal(decodeBingRedirect(vertical), null);
  assert.equal(decodeBingRedirect('https://example.com/direct'), 'https://example.com/direct');
});

test('blocked/changed Bing HTML yields zero results, nothing invented', () => {
  const data = parseBingHtml('<html><body>captcha</body></html>');
  assert.equal(data.results.length, 0);
  assert.equal(data.featured, null);
  assert.equal(data.didYouMean, '');
});

test('sitelinks, date, featured, didYouMean and related parse when present', () => {
  const html = `<ul>
    <li class="b_ans"><h2>Orca</h2><p>La orca es el delfín más grande del mundo y vive en todos los océanos del planeta.</p>
      <a href="https://example.com/orca">Fuente</a></li>
    <li class="b_algo"><h2><a href="https://example.com/orca">Orca — guía</a></h2>
      <cite>example.com</cite><p>28 dic 2026 · Todo sobre la orca y su hábitat natural.</p>
      <a href="https://example.com/orca/dieta">Dieta</a>
      <a href="https://example.com/orca/dieta">Dieta repetida</a>
      <a href="https://example.com/orca">Orca — guía</a></li>
    <li class="sp_requery"><h2>Quisiste decir: <a href="/search?q=orca+ballena">orca ballena</a></h2></li>
    <li class="b_rs"><ul><li><a href="/search?q=orca+en+cautiverio">orca en cautiverio</a></li>
      <li><a href="/search?q=ballena+asesina">ballena asesina</a></li></ul></li>
  </ul>`;
  const data = parseBingHtml(html);
  assert.equal(data.results.length, 1);
  assert.equal(data.results[0].date, '28 dic 2026');
  assert.ok(!data.results[0].snippet.startsWith('28 dic'));
  assert.deepEqual(data.results[0].sitelinks, [{ title: 'Dieta', url: 'https://example.com/orca/dieta' }]);
  assert.equal(data.featured.title, 'Orca');
  assert.match(data.featured.text, /delfín más grande/);
  assert.equal(data.featured.url, 'https://example.com/orca');
  assert.equal(data.didYouMean, 'orca ballena');
  assert.deepEqual(data.related, ['orca en cautiverio', 'ballena asesina']);
});

test('images parser reads real iusc fixture, direct source links', () => {
  const images = parseBingImages(read('bing-images.html'));
  assert.ok(images.length >= 2, `images=${images.length}`);
  for (const img of images) {
    assert.ok(img.title.length > 2);
    assert.ok(/^https:\/\//.test(img.sourceUrl) && !img.sourceUrl.includes('bing.com'), img.sourceUrl);
    assert.ok(/^https:\/\//.test(img.imageUrl), img.imageUrl);
    assert.ok(/^https:\/\//.test(img.thumb), img.thumb);
    assert.ok(img.domain);
  }
});

test('news parser reads real news-card fixture', () => {
  const news = parseBingNews(read('bing-news.html'));
  assert.ok(news.length >= 2, `news=${news.length}`);
  const first = news[0];
  assert.ok(first.title.length > 5);
  assert.ok(/^https:\/\//.test(first.url) && !first.url.includes('bing.com'), first.url);
  assert.ok(first.source.length > 1);
  assert.ok(first.snippet.length > 10);
  assert.ok(first.date.length > 1, 'fecha relativa');
  assert.match(first.thumb, /^https:\/\/th\.bing\.com\//);
});

test('videos parser reads real mc_vtvc fixture', () => {
  const videos = parseBingVideos(read('bing-videos.html'));
  assert.ok(videos.length >= 2, `videos=${videos.length}`);
  const first = videos[0];
  assert.ok(first.title.length > 3);
  assert.ok(/^https:\/\//.test(first.url) && !first.url.includes('bing.com'), first.url);
  assert.match(first.duration, /^\d+:\d{2}$/);
  assert.ok(first.source.length > 1);
  assert.ok(/^https:\/\//.test(first.thumb), first.thumb);
});

test('bingSearchUrl keeps v1.6 compat and builds type/freshness URLs', () => {
  assert.match(bingSearchUrl('orca', 1), /q=orca/);
  assert.ok(!bingSearchUrl('orca', 1).includes('first='));
  assert.match(bingSearchUrl('orca', 2), /first=11/);
  assert.match(bingSearchUrl('orca', 3), /first=21/);
  // Freshness web verificado en vivo: qft=+filterui:age-lt…
  assert.match(decodeURIComponent(bingSearchUrl('x', { freshness: 'day' })), /qft=\+filterui:age-lt1440/);
  assert.match(decodeURIComponent(bingSearchUrl('x', { freshness: 'week' })), /age-lt10080/);
  assert.match(decodeURIComponent(bingSearchUrl('x', { freshness: 'month' })), /age-lt43200/);
  // Imágenes: async con first=(page-1)*35 y count=35.
  const img = bingSearchUrl('orca', { type: 'images', page: 3 });
  assert.match(img, /bing\.com\/images\/async\?/);
  assert.match(img, /first=70/);
  assert.match(img, /count=35/);
  // Noticias: interval real del filtro de Bing (filterui no filtra ahí).
  assert.match(bingSearchUrl('x', { type: 'news' }), /bing\.com\/news\/search\?/);
  assert.match(decodeURIComponent(bingSearchUrl('x', { type: 'news', freshness: 'day' })), /qft=interval="7"/);
  assert.match(decodeURIComponent(bingSearchUrl('x', { type: 'news', freshness: 'week' })), /interval="8"/);
  assert.match(decodeURIComponent(bingSearchUrl('x', { type: 'news', freshness: 'month' })), /interval="9"/);
  assert.match(bingSearchUrl('x', { type: 'videos', page: 2 }), /bing\.com\/videos\/search\?.*first=11/);
  // Valores inválidos caen a all/''.
  assert.match(bingSearchUrl('x', { type: 'nope', freshness: 'year' }), /bing\.com\/search\?/);
});

test('suggestions parser reads qsonhs payload', () => {
  const payload = JSON.stringify({
    AS: { Results: [{ Suggests: [{ Txt: 'orca whale' }, { Txt: 'orca' }] }] },
  });
  assert.deepEqual(parseSuggestions(payload), ['orca whale', 'orca']);
  assert.deepEqual(parseSuggestions('nope'), []);
});

test('highlightParts marks query terms accent/case-insensitively', () => {
  const parts = highlightParts('orca océano', 'La ORCA vive en el oceano');
  assert.deepEqual(parts.filter((p) => p.match).map((p) => p.text), ['ORCA', 'oceano']);
  assert.equal(parts.map((p) => p.text).join(''), 'La ORCA vive en el oceano');
  assert.deepEqual(highlightParts('', 'hola'), [{ text: 'hola', match: false }]);
});

const okRes = (body) => ({ ok: true, status: 200, text: async () => body });

test('fetchSearch caches session results (TTL) and reports fromCache', async () => {
  let calls = 0;
  const fake = async () => { calls += 1; return okRes(fixture); };
  const first = await fetchSearch(fake, 'killer whale', 1);
  const second = await fetchSearch(fake, 'killer whale', { page: 1, type: 'all' });
  assert.equal(calls, 1);
  assert.equal(first.fromCache, false);
  assert.equal(second.fromCache, true);
  assert.equal(second.type, 'all');
  assert.ok(second.results.length >= 5);
  assert.deepEqual(second.images, []);
  // Otra página/tipo no comparte caché.
  await fetchSearch(fake, 'killer whale', { page: 2 });
  assert.equal(calls, 2);
});

test('fetchSearch retries network and 5xx with backoff, not 4xx', async () => {
  let calls = 0;
  const flaky = async () => {
    calls += 1;
    if (calls === 1) throw new Error('red caída');
    if (calls === 2) return { ok: false, status: 503, text: async () => '' };
    return okRes(read('bing-news.html'));
  };
  const data = await fetchSearch(flaky, 'orca', { type: 'news', retryDelays: [1, 1] });
  assert.equal(calls, 3);
  assert.equal(data.type, 'news');
  assert.ok(data.news.length >= 2);

  let calls4 = 0;
  const notFound = async () => { calls4 += 1; return { ok: false, status: 404, text: async () => '' }; };
  await assert.rejects(fetchSearch(notFound, 'orca', { retryDelays: [1, 1] }), /404/);
  assert.equal(calls4, 1);
});

test('fetchSearch times out via AbortController', async () => {
  const hangs = (url, opts) => new Promise((_, reject) => {
    opts.signal.addEventListener('abort', () => reject(new Error('abortado')));
  });
  await assert.rejects(
    fetchSearch(hangs, 'orca', { timeoutMs: 20, retryDelays: [] }),
    /abortado/,
  );
});

test('results page is Starbish shell loading from internal API', () => {
  const html = renderSearchPage({ query: 'killer whale', page: 1 });
  assert.match(html, /Buscar en Starbish/);
  assert.match(html, /action="starbish:\/\/search"/);
  assert.match(html, /starbish:\/\/api\/search\?/);
  assert.match(html, /resultados de Bing/);
  assert.ok(!html.includes('bing.com/search'), 'no debe enlazar a bing.com/search');
  assert.ok(!html.includes('innerHTML'), 'DOM seguro, sin innerHTML');
  assert.match(html, /textContent/);
  assert.match(html, /img-src https: data:/);
  assert.match(html, /connect-src starbish:/);
  // Pestañas funcionales + chips de tiempo en Todo.
  for (const label of ['Todo', 'Imágenes', 'Noticias', 'Videos']) assert.match(html, new RegExp(label));
  assert.match(html, /type=images/);
  assert.match(html, /Últimas 24 horas/);
  assert.match(html, /fresh=day/);
  // Sugerencias con teclado y error con reintentar.
  assert.match(html, /ArrowDown/);
  assert.match(html, /Escape/);
  assert.match(html, /Reintentar/);
});

test('freshness chips only on Todo/Noticias; tabs keep state', () => {
  const images = renderSearchPage({ query: 'orca', type: 'images', freshness: 'week' });
  assert.ok(!images.includes('Últimas 24 horas'));
  const news = renderSearchPage({ query: 'orca', type: 'news', freshness: 'week' });
  assert.match(news, /Última semana/);
  assert.match(news, /chip active[^>]*>Última semana/);
  assert.equal(searchHref('orca', 1), 'starbish://search?q=orca');
  assert.equal(searchHref('orca', 2, 'news', 'day'),
    'starbish://search?q=orca&type=news&fresh=day&page=2');
});

test('query is escaped in results page', () => {
  const html = renderSearchPage({ query: '<script>alert(1)</script>', page: 1 });
  assert.ok(!html.includes('<script>alert(1)</script>'));
});
