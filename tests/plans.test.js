import test from 'node:test';
import assert from 'node:assert/strict';
import { getPlanDefinition } from '../server/plans.js';

test('тарифы содержат согласованные квоты и ограничения входного текста', () => {
  assert.deepEqual(getPlanDefinition('free'), { texts: 1, maxChars: 5000, days: null });
  assert.deepEqual(getPlanDefinition('single'), { texts: 1, maxChars: 50000, days: 30 });
  assert.deepEqual(getPlanDefinition('session'), { texts: 5, maxChars: 50000, days: 30 });
  assert.deepEqual(getPlanDefinition('term'), { texts: 10, maxChars: 50000, days: 120 });
  assert.deepEqual(getPlanDefinition('halfyear'), { texts: 15, maxChars: 50000, days: 180 });
  assert.equal(getPlanDefinition('unknown'), null);
  assert.equal(getPlanDefinition('constructor'), null);
});
