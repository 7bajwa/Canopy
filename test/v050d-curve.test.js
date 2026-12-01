// v0.50, fourth round: a point is added only on or near the curve line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { curveDistance } from '../src/app/curveedit.js';

const W = 320; const H = 190;
const toX = (x) => x * W; const toY = (y) => H - y * H;
const flat = [[0, 0.5, 's'], [1, 0.5, 's']];

test('curve hit: distance to the drawn line in pixels', () => {
  assert.ok(curveDistance(flat, toX, toY, 160, 95) < 0.5);
  assert.ok(Math.abs(curveDistance(flat, toX, toY, 160, 85) - 10) < 0.5);
  assert.ok(curveDistance(flat, toX, toY, 160, 20) > 20);
});

test('curve hit: follows a sloped curve and ends at the box edges', () => {
  const down = [[0, 1, 's'], [1, 0, 's']];
  assert.ok(curveDistance(down, toX, toY, toX(0.5), toY(0.5)) < 2);
  assert.ok(curveDistance(down, toX, toY, toX(0.2), toY(0.8)) < 2);
  assert.ok(curveDistance(down, toX, toY, toX(0.2), toY(0.2)) > 20);
  // Past the right end of the line the nearest spot is its end point.
  assert.ok(Math.abs(curveDistance(flat, toX, toY, W + 15, 95) - 15) < 0.5);
});
