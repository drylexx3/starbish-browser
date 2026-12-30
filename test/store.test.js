'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addBookmark, removeBookmark, renameBookmark, searchBookmarks, isBookmarked, cleanBookmark, cleanSettings } = require('../src/lib/store');

test('addBookmark adds and dedupes by URL', () => {
  let r = addBookmark([], { title: 'Bing', url: 'https://www.bing.com' });
  assert.equal(r.added, true);
  assert.equal(r.list.length, 1);
  r = addBookmark(r.list, { title: 'Bing otra vez', url: 'https://www.bing.com/' });
  assert.equal(r.added, false);
  assert.equal(r.list.length, 1);
});

test('bookmarks reject non-http(s) URLs', () => {
  assert.equal(cleanBookmark({ title: 'x', url: 'file:///etc/passwd' }), null);
  assert.equal(cleanBookmark({ title: 'x', url: 'javascript:alert(1)' }), null);
  assert.equal(addBookmark([], { title: 'x', url: 'starbish://newtab' }).added, false);
});

test('removeBookmark and isBookmarked', () => {
  const { list } = addBookmark([], { title: 'Wiki', url: 'https://es.wikipedia.org' });
  assert.equal(isBookmarked(list, 'https://es.wikipedia.org/'), true);
  const r = removeBookmark(list, 'https://es.wikipedia.org/');
  assert.equal(r.removed, true);
  assert.equal(r.list.length, 0);
});

test('cleanSettings defaults shield and bookmarks bar on', () => {
  const d = { shieldEnabled: true, bookmarksBar: true, defaultZoom: 1, homePage: 'starbish://newtab', rewardsEnabled: false };
  assert.deepEqual(cleanSettings(null), d);
  assert.deepEqual(cleanSettings({ shieldEnabled: false }), { ...d, shieldEnabled: false });
  assert.deepEqual(cleanSettings({ bookmarksBar: false, junk: 1 }), { ...d, bookmarksBar: false });
  assert.equal(cleanSettings({ defaultZoom: 1.25 }).defaultZoom, 1.25);
  assert.equal(cleanSettings({ defaultZoom: 9 }).defaultZoom, 1);
  assert.equal(cleanSettings({ homePage: 'https://example.com' }).homePage, 'https://example.com/');
  assert.equal(cleanSettings({ homePage: 'javascript:alert(1)' }).homePage, 'starbish://newtab');
  assert.equal(cleanSettings({ homePage: 'starbish://search' }).homePage, 'starbish://search');
});

test('renameBookmark and searchBookmarks', () => {
  let { list } = addBookmark([], { title: 'Wiki', url: 'https://es.wikipedia.org' });
  ({ list } = addBookmark(list, { title: 'GitHub', url: 'https://github.com' }));
  const r = renameBookmark(list, 'https://es.wikipedia.org/', '  Wikipedia ES  ');
  assert.equal(r.renamed, true);
  assert.equal(r.list[0].title, 'Wikipedia ES');
  assert.equal(renameBookmark(list, 'https://nope.example/', 'x').renamed, false);
  assert.equal(renameBookmark(list, 'https://github.com/', '   ').renamed, false);
  assert.equal(searchBookmarks(r.list, 'wiki').length, 1);
  assert.equal(searchBookmarks(r.list, 'github.com').length, 1);
  assert.equal(searchBookmarks(r.list, '').length, 2);
});
