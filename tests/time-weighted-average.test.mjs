import assert from 'node:assert/strict';
import test from 'node:test';
import { getAvg, getTimeWeightedAvg } from '../src/aggregate.js';

const minute = 60000;
const reading = (minutes, state) => ({
  last_changed: new Date(minutes * minute).toISOString(),
  state,
});
const average = history => getTimeWeightedAvg(history, 0, 60 * minute);

test('irregular reporting leaves the sample average unchanged', () => {
  const history = [reading(0, '20'), reading(55, '120')];
  assert.equal(getAvg(history), 70);
  assert.equal(average(history), (55 * 20 + 5 * 120) / 60);
});

test('exclude gaps and time before the first known reading', () => {
  assert.equal(average([
    reading(10, 20), reading(40, NaN), reading(50, 120),
  ]), 45);
});

test('clip both boundaries and use the latest state at duplicate timestamps', () => {
  assert.equal(average([
    reading(-10, -2), reading(30, 100), reading(30, 0), reading(70, 10),
  ]), -1);
});

test('a lone reading persists until the end of the window', () => {
  assert.equal(average([reading(-5, 42)]), 42);
});

test('return NaN when no numeric reading covers any time', () => {
  assert.ok(Number.isNaN(average([])));
  assert.ok(Number.isNaN(average([reading(0, NaN), reading(60, 10)])));
});
