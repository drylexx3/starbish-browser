'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeInput, isSafeUrl, isSearchUrl, searchUrl, securityState, nextZoom, NEWTAB_URL } = require('../src/lib/url');

test('empty input opens new tab', () => {
  assert.equal(normalizeInput(''), NEWTAB_URL);
  assert.equal(normalizeInput('   '), NEWTAB_URL);
});

test('explicit https URL passes through', () => {
  assert.equal(normalizeInput('https://example.com/a?b=1'), 'https://example.com/a?b=1');
});

test('bare domain gets https', () => {
  assert.equal(normalizeInput('example.com'), 'https://example.com/');
  assert.equal(normalizeInput('es.wikipedia.org/wiki/Orca'), 'https://es.wikipedia.org/wiki/Orca');
});

test('localhost and private IPs get http', () => {
  assert.equal(normalizeInput('localhost:3000'), 'http://localhost:3000/');
  assert.equal(normalizeInput('192.168.1.10:8080/x'), 'http://192.168.1.10:8080/x');
});

test('plain words become a Starbish search, never bing.com', () => {
  assert.equal(normalizeInput('orca asesina'), 'starbish://search?q=orca+asesina');
  assert.equal(normalizeInput('qué es dns'), 'starbish://search?q=qu%C3%A9+es+dns');
  assert.ok(!normalizeInput('orca asesina').includes('bing.com'));
});

test('dangerous schemes never navigate, they become searches', () => {
  for (const input of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,hi', 'chrome://settings']) {
    const out = normalizeInput(input);
    assert.ok(out.startsWith('starbish://search?q='), `${input} -> ${out}`);
  }
});

test('searchUrl builds internal pages with pagination', () => {
  assert.equal(searchUrl('orca'), 'starbish://search?q=orca');
  assert.equal(searchUrl('orca', 3), 'starbish://search?q=orca&page=3');
  assert.equal(isSearchUrl('starbish://search?q=orca'), true);
  assert.equal(isSearchUrl('https://www.bing.com/search?q=orca'), false);
  assert.equal(normalizeInput('starbish://search?q=orca&page=2'), 'starbish://search?q=orca&page=2');
});

test('isSafeUrl only allows http/https/about:blank and internal Starbish', () => {
  assert.equal(isSafeUrl('starbish://search?q=orca'), true);
  assert.equal(isSafeUrl('starbish://newtab'), true);
  assert.equal(isSafeUrl('starbish://api/suggest?q=orca'), false);
  assert.equal(isSafeUrl('starbish://settings'), true);
  assert.equal(isSafeUrl('starbish://bookmarks'), true);
  assert.equal(isSafeUrl('starbish://shortcuts'), true);
  assert.equal(normalizeInput('starbish://settings'), 'starbish://settings');
  assert.equal(normalizeInput('starbish://settings#rewards'), 'starbish://settings#rewards');
  assert.equal(searchUrl('orca', 2, { type: 'images' }), 'starbish://search?q=orca&type=images&page=2');
  assert.equal(isSafeUrl('https://example.com'), true);
  assert.equal(isSafeUrl('http://example.com'), true);
  assert.equal(isSafeUrl('about:blank'), true);
  assert.equal(isSafeUrl('file:///etc/passwd'), false);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('not a url'), false);
});

test('securityState classifies URLs', () => {
  assert.equal(securityState('https://example.com'), 'secure');
  assert.equal(securityState('http://example.com'), 'insecure');
  assert.equal(securityState('http://localhost:3000'), 'local');
  assert.equal(securityState(NEWTAB_URL), 'internal');
});

test('zoom steps clamp at both ends', () => {
  assert.equal(nextZoom(1, 1), 1.1);
  assert.equal(nextZoom(1, -1), 0.9);
  assert.equal(nextZoom(5, 1), 5);
  assert.equal(nextZoom(0.25, -1), 0.25);
});
