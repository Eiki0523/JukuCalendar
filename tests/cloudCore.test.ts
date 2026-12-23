import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, type AppData, type Lesson } from '../src/types.ts';
import { applyPull, groupHistory, hashOf, localChanges, markSynced, type Row } from '../src/cloudCore.ts';
import { ensureGenerated } from '../src/logic.ts';

const lesson = (id: string, x: Partial<Lesson> = {}): Lesson => ({
  id, studentId: 's1', date: '2026-12-24', start: '18:00', end: '19:00', kind: 'regular', status: 'scheduled', creditUses: [], note: '', ...x,
});
function sample(): AppData {
  const d = emptyData();
  d.students.push({ id: 's1', name: '生徒A', color: '#f00', online: false, lessonMinutes: 60, memo: '' });
  d.lessons.push(lesson('a'), lesson('b', { date: '2026-12-25' }));
  return d;
}
const row = (l: Lesson, deleted = false): Row => ({ kind: 'lessons', id: l.id, data: deleted ? {} : { ...l }, deleted });

test('同期: 項目の順番や undefined では「変わった」とみなさない', () => {
  assert.equal(hashOf({ a: 1, b: undefined, c: { x: 1, y: 2 } }), hashOf({ c: { y: 2, x: 1 }, a: 1 }));
  assert.notEqual(hashOf({ a: 1 }), hashOf({ a: 2 }));
});

test('同期: 送ったあとは変更なし、変えた・消したものだけが出る', () => {
  const d = sample();
  const first = localChanges(d, {});
  assert.equal(first.length, 3);
  const base = markSynced({}, first);
  assert.deepEqual(localChanges(d, base), []);
  const d2 = { ...d, lessons: [{ ...d.lessons[0], note: 'メモ' }] };
  assert.deepEqual(localChanges(d2, base).map((r) => [r.id, r.deleted]), [['a', false], ['b', true]]);
});

test('同期: 2台の間で追加・変更・削除が伝わる', () => {
  const d = sample();
  const base = markSynced({}, localChanges(d, {}));
  const r = applyPull(d, base, [row(lesson('a', { start: '20:00', end: '21:00' })), row(lesson('b'), true), row(lesson('c'))]);
  assert.deepEqual(r.data.lessons.map((l) => `${l.id} ${l.start}`).sort(), ['a 20:00', 'c 18:00']);
  assert.deepEqual(localChanges(r.data, r.base), []);
});

test('同期: まだ送っていないこの端末の変更は、取り込みで消えない', () => {
  const d = sample();
  const base = markSynced({}, localChanges(d, {}));
  // a はこの端末で変更、b はこの端末で削除。クラウドでも両方変わっている
  const mine = { ...d, lessons: [{ ...d.lessons[0], note: 'この端末' }] };
  const r = applyPull(mine, base, [row(lesson('a', { note: '別の端末' })), row(lesson('b', { note: '別の端末' }))]);
  assert.deepEqual(r.data.lessons.map((l) => l.note), ['この端末']);
  assert.deepEqual(localChanges(r.data, r.base).map((x) => [x.id, x.deleted]), [['a', false], ['b', true]]);
});

test('同期: 自動作成のコマは、どの端末で作っても同じIDになる', () => {
  const make = () => {
    const d = sample();
    d.rules.push({ id: 'r1', studentId: 's1', weekday: 4, start: '17:00', minutes: 60, perMonth: 4, fromDate: '2026-10-01', skipDates: [] });
    return ensureGenerated(d, '2026-10').lessons.map((l) => l.id);
  };
  assert.deepEqual(make(), make());
  assert.equal(new Set(make()).size, 6);
});

test('履歴: 同じ操作はまとめて、日本語で出す', () => {
  const a = lesson('a');
  const h = (id: number, tx: number, before: Lesson | null, after: Lesson | null) =>
    ({ id, tx, at: '', actor: 'app', kind: 'lessons' as const, record_id: 'x', before: before as never, after: after as never });
  const g = groupHistory(
    [h(3, 2, a, { ...a, date: '2026-12-26' }), h(2, 1, null, lesson('t', { date: '2026-12-27', transfer: true })), h(1, 1, a, { ...a, status: 'absent' })],
    [{ id: 's1', name: '生徒A' }],
  );
  assert.deepEqual(g.map((x) => x.lines), [
    ['生徒A 12/24 18:00〜19:00 → 12/26 18:00〜19:00 に変更'],
    ['生徒A 12/27 18:00〜19:00 に振替を追加', '生徒A 12/24 18:00〜19:00 をお休み（振替）に'],
  ]);
});
