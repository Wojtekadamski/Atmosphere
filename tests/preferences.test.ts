import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePreferences, DEFAULT_PREFERENCES } from '../src/utils/preferences';

test('new dashboards default to simple core forecast and system theme',()=>{
  assert.deepEqual(normalizePreferences(null),DEFAULT_PREFERENCES);
  assert.notEqual(normalizePreferences(null).cards,DEFAULT_PREFERENCES.cards);
});
test('preferences validate persisted fields and preserve selected cards',()=>{
  const prefs=normalizePreferences({theme:'dark',cards:{hourly:false,observations:true,daily:'yes'},startupFavorite:'city-1'});
  assert.equal(prefs.theme,'dark');
  assert.equal(prefs.cards.hourly,false);
  assert.equal(prefs.cards.observations,true);
  assert.equal(prefs.cards.daily,true);
  assert.equal(prefs.startupFavorite,'city-1');
  assert.deepEqual(normalizePreferences({theme:'neon',startupFavorite:42,cards:{advanced:'true'}}),DEFAULT_PREFERENCES);
});
