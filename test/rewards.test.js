'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const rewards = require('../src/lib/rewards');
const store = require('../src/lib/store');
const search = require('../src/lib/search');
const { renderSettingsPage } = require('../src/lib/internalPages');

test('rewards mode is off by default and only true enables it', () => {
  assert.equal(store.DEFAULT_SETTINGS.rewardsEnabled, false);
  assert.equal(store.cleanSettings({}).rewardsEnabled, false);
  assert.equal(store.cleanSettings({ rewardsEnabled: 'yes' }).rewardsEnabled, false);
  assert.equal(store.cleanSettings({ rewardsEnabled: 1 }).rewardsEnabled, false);
  assert.equal(store.cleanSettings({ rewardsEnabled: true }).rewardsEnabled, true);
});

test('rewards session lives in its own persistent partition', () => {
  assert.equal(rewards.REWARDS_PARTITION, 'persist:starbish-rewards');
  assert.match(rewards.REWARDS_LOGIN_URL, /^https:\/\/rewards\.bing\.com\//);
});

test('signed-in detection needs a real Microsoft auth cookie', () => {
  assert.equal(rewards.isSignedIn([]), false);
  assert.equal(rewards.isSignedIn(null), false);
  // MUID existe también anónimo: no cuenta como sesión.
  assert.equal(rewards.isSignedIn([
    { name: 'MUID', value: 'abc', domain: '.bing.com' },
  ]), false);
  assert.equal(rewards.isSignedIn([
    { name: '_U', value: 'token', domain: '.bing.com' },
  ]), true);
  assert.equal(rewards.isSignedIn([
    { name: 'RPSSecAuth', value: 'token', domain: 'rewards.bing.com' },
  ]), true);
  // Cookie con nombre de auth pero de otro dominio: no cuenta.
  assert.equal(rewards.isSignedIn([
    { name: '_U', value: 'token', domain: '.example.com' },
  ]), false);
  assert.equal(rewards.isSignedIn([
    { name: '_U', value: '', domain: '.bing.com' },
  ]), false);
});

test('cookies only travel with mode on AND signed in', () => {
  assert.equal(rewards.shouldUseRewards({ rewardsEnabled: false }, true), false);
  assert.equal(rewards.shouldUseRewards({ rewardsEnabled: true }, false), false);
  assert.equal(rewards.shouldUseRewards({}, true), false);
  assert.equal(rewards.shouldUseRewards({ rewardsEnabled: true }, true), true);
});

test('cookie header only includes matching, unexpired cookies', () => {
  const cookies = [
    { name: '_U', value: 'a', domain: '.bing.com', path: '/', secure: true },
    { name: 'MUID', value: 'b', domain: '.bing.com', path: '/' },
    { name: 'other', value: 'c', domain: '.example.com', path: '/' },
    { name: 'old', value: 'd', domain: '.bing.com', path: '/', expirationDate: 1 },
    { name: 'deep', value: 'e', domain: 'www.bing.com', path: '/search' },
  ];
  assert.equal(
    rewards.cookieHeaderForUrl(cookies, 'https://www.bing.com/search?q=orca'),
    '_U=a; MUID=b; deep=e',
  );
  assert.equal(rewards.cookieHeaderForUrl(cookies, 'https://example.org/'), '');
  assert.equal(rewards.cookieHeaderForUrl(null, 'https://www.bing.com/'), '');
});

test('points parser reads structured data and never invents', () => {
  assert.deepEqual(
    rewards.parseRewardsStatus('{"pointsBalance": 6500, "dailyPointsEarned": 30, "dailyPointsGoal": 60}'),
    { points: 6500, dailyEarned: 30, dailyGoal: 60 },
  );
  assert.equal(rewards.parseRewardsStatus('{"availablePoints":"1,234"}').points, 1234);
  assert.deepEqual(
    rewards.parseRewardsStatus('<html>sin datos de puntos</html>'),
    { points: null, dailyEarned: null, dailyGoal: null },
  );
  assert.equal(rewards.parseRewardsStatus('').points, null);
});

test('search sends cookies only when given, and cache separates anon/rewards', async () => {
  search.clearSearchCache();
  const seen = [];
  const fixture = '<li class="b_algo"><h2><a href="https://example.com/">Ejemplo</a></h2><p>Texto</p></li>';
  const fetchImpl = async (url, options) => {
    seen.push(options.headers.Cookie || null);
    return { ok: true, status: 200, text: async () => fixture };
  };
  await search.fetchSearch(fetchImpl, 'orca rewards test', { retryDelays: [0] });
  await search.fetchSearch(fetchImpl, 'orca rewards test', {
    retryDelays: [0], rewards: true, cookieHeader: '_U=token',
  });
  // La segunda no salió de la caché anónima: hubo dos peticiones.
  assert.deepEqual(seen, [null, '_U=token']);
  search.clearSearchCache();
});

test('suggestions carry cookies only when given', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push(options.headers.Cookie || null);
    return { ok: true, status: 200, text: async () => '["orca",[]]' };
  };
  await search.fetchSuggestions(fetchImpl, 'orca');
  await search.fetchSuggestions(fetchImpl, 'orca', { cookieHeader: '_U=token' });
  assert.deepEqual(seen, [null, '_U=token']);
});

test('settings page renders rewards off by default with honest copy', () => {
  const html = renderSettingsPage({
    settings: { ...store.DEFAULT_SETTINGS },
    rewards: { enabled: false, signedIn: false, points: null },
    version: '1.8.0',
  });
  assert.match(html, /Microsoft Rewards/);
  assert.match(html, /apagado por defecto/);
  assert.match(html, /recompensa o anonimato/);
  assert.match(html, /id="rewards-toggle"[^>]*>/);
  assert.doesNotMatch(html, /id="rewards-toggle"[^>]*checked/);
  assert.match(html, /Iniciar sesión en Microsoft/);
  assert.match(html, /Cerrar sesión y borrar/);
  assert.match(html, /Nueva Identidad no la toca/);
  // Sin sesión no hay puntos que enseñar ni botones de sesión que mostrar.
  assert.match(html, /id="rewards-points-row" hidden/);
  assert.match(html, /id="rewards-open-btn" hidden/);
  assert.match(html, /id="rewards-logout-btn" hidden/);
  assert.match(html, /\[hidden\] \{ display: none !important; \}/);
});

test('settings page shows signed-in state and real points when present', () => {
  const html = renderSettingsPage({
    settings: { ...store.DEFAULT_SETTINGS, rewardsEnabled: true },
    rewards: { enabled: true, signedIn: true, points: 6500, dailyEarned: 30, dailyGoal: 60 },
    version: '1.8.0',
  });
  assert.match(html, /Sesión Microsoft iniciada/);
  assert.match(html, /6\.500/);
  assert.match(html, /30 de 60 puntos hoy/);
  assert.match(html, /Abrir Microsoft Rewards/);
});
