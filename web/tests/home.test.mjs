import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poseAt } from '../src/scripts/kg.ts';
import { DEMO_CHATS, demoFrame } from '../src/lib/demo-chats.ts';

const KEYS = [{ at: 0, x: 0, y: 0.3, s: 1, frame: 60 }, { at: 0.5, x: 1, y: 0, s: 1, frame: 50 }];

test('KG holds its first and last pose outside the keyed range', () => {
  assert.equal(poseAt(KEYS, 0).frame, 60);
  assert.equal(poseAt(KEYS, 1).frame, 50);
});

test('KG is halfway between two poses at their midpoint', () => {
  const pose = poseAt(KEYS, 0.25);
  assert.equal(pose.x, 0.5); assert.equal(pose.frame, 55);
});

test('a recorded chat types, searches, then shows the whole answer', () => {
  const chat = DEMO_CHATS[0];
  assert.deepEqual([demoFrame(chat, 0).draft, demoFrame(chat, 0).sent], ['', false]);
  const searching = demoFrame(chat, chat.question.length * 24 + 500);
  assert.deepEqual([searching.sent, searching.status, searching.answer], [true, 'thinking', '']);
  const end = demoFrame(chat, Number.MAX_SAFE_INTEGER);
  assert.deepEqual([end.status, end.answer, end.cited, end.over], ['done', chat.answer, true, true]);
});
