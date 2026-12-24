// queue.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runQueue } from './queue.js';

class ApiError extends Error { constructor(s, m){ super(m); this.status = s; } }

const noSleep = async () => {};

test('retries after 409 then succeeds', async () => {
  let calls = 0;
  const api = { async send() { calls++; if (calls === 1) throw new ApiError(409, 'waiting for the robot to upload the edited map'); } };
  const phases = [];
  const r = await runQueue([{ kind: 'no_go' }], { api, sleep: noSleep, report: (s) => phases.push(s.phase) });
  assert.equal(r.done, true);
  assert.equal(calls, 2);
  assert.ok(phases.includes('waiting'));
});

test('gives up after the retry cap on persistent 409', async () => {
  let calls = 0;
  const api = { async send() { calls++; throw new ApiError(409, 'waiting for the robot to upload the edited map'); } };
  const r = await runQueue([{ kind: 'no_go' }], { api, sleep: noSleep, timeoutMs: 12000, retryDelayMs: 4000 });
  assert.equal(r.done, false);
  assert.equal(r.failedIndex, 0);
  assert.equal(r.error.status, 409);
  assert.equal(calls, 4); // 1 initial + maxRetries(=12000/4000=3)
});

test('stops on non-409 error', async () => {
  const api = { async send() { throw new ApiError(400, 'bad'); } };
  const r = await runQueue([{ kind: 'no_go' }, { kind: 'walls' }], { api, sleep: noSleep, report: () => {} });
  assert.equal(r.done, false);
  assert.equal(r.failedIndex, 0);
  assert.equal(r.error.status, 400);
});
