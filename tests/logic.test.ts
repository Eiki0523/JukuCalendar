import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, type AppData, type Lesson, type WeeklyRule } from '../src/types.ts';
import {
  applyRuleChange,
  autoNotes,
  conflictIds,
  creditsFor,
  deleteLesson,
  ensureGenerated,
  findTightNeighbors,
  isTransfer,
  koushuCount,
  koushuStats,
  layoutWeekBands,
  monthStats,
  regularCount,
  regularLabel,
  transferTargets,
  visibleLessons,
} from '../src/logic.ts';

function withRule(rule: Partial<WeeklyRule>): AppData {
  const data = emptyData();
  data.students.push({ id: 's1', name: '生徒A', color: '#f00', online: false, lessonMinutes: 60, memo: '' });
  data.rules.push({
    id: 'r1',
    studentId: 's1',
    weekday: 4, // 木
    start: '17:00',
    minutes: 60,
    perMonth: 4,
    fromDate: '2026-10-01',
    skipDates: [],
    ...rule,
  });
  return data;
}

test('5週ある月でも月4回まで（最後の週は入らない）', () => {
  // 2026年10月の木曜: 1, 8, 15, 22, 29
  const d = ensureGenerated(withRule({}), '2026-10');
  const dates = d.lessons.map((l) => l.date).sort();
  assert.deepEqual(dates, ['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22']);
  assert.equal(d.lessons[0].end, '18:00');
  assert.equal(d.rules[0].generatedThrough, '2026-10');
});

test('作成済みの月は、削除しても埋め直さない', () => {
  let d = ensureGenerated(withRule({}), '2026-10');
  d = deleteLesson(d, d.lessons.find((l) => l.date === '2026-10-08')!.id);
  d = ensureGenerated(d, '2026-11');
  assert.equal(d.lessons.filter((l) => l.quotaMonth === '2026-10').length, 3);
  assert.equal(d.lessons.filter((l) => l.quotaMonth === '2026-11').length, 4);
});

test('ルール変更は今日以降の未変更コマだけ作り直す', () => {
  let d = ensureGenerated(withRule({}), '2026-11');
  const edited = d.lessons.find((l) => l.date === '2026-11-19')!;
  d = { ...d, lessons: d.lessons.map((l) => (l.id === edited.id ? { ...l, note: 'メモ', edited: true } : l)) };
  // 2026-11-10 にルールを火曜 18:15 へ変更
  d = applyRuleChange(d, { ...d.rules[0], weekday: 2, start: '18:15' }, '2026-11-10', '2026-11');
  const nov = d.lessons.filter((l) => l.quotaMonth === '2026-11').map((l) => `${l.date} ${l.start}`).sort();
  // 11/5（過去）と 11/19（編集済み）は残り、残り2回を 11/10 以降の火曜（10, 17）で埋める
  assert.deepEqual(nov, ['2026-11-05 17:00', '2026-11-10 18:15', '2026-11-17 18:15', '2026-11-19 17:00']);
  // 10月はそのまま
  assert.equal(d.lessons.filter((l) => l.quotaMonth === '2026-10').length, 4);
});

test('振替: 元のコマは預かりになり、振替先から辿れる', () => {
  let d = ensureGenerated(withRule({}), '2026-10');
  const src = d.lessons.find((l) => l.date === '2026-10-08')!;
  const target: Lesson = {
    id: 't1', studentId: 's1', date: '2026-10-10', start: '17:00', end: '18:00', kind: 'regular',
    status: 'scheduled', creditUses: [{ fromLessonId: src.id, minutes: 60 }], note: '',
  };
  d = { ...d, lessons: d.lessons.map((l) => (l.id === src.id ? { ...l, status: 'absent' as const } : l)).concat(target) };
  assert.equal(isTransfer(target), true);
  assert.deepEqual(autoNotes(d, target), ['10/8（10月2コマ目）分の振替']);
  assert.deepEqual(transferTargets(d, src.id).map((l) => l.id), ['t1']);
  assert.equal(creditsFor(d, 's1')[0].remaining, 0);
  // 10月の回数は振替元を含めて4のまま
  const st = monthStats(d, 's1', '2026-10');
  assert.equal(st.regular, 4);
  assert.equal(st.absent, 1);
});

test('延長: 預かりコマから30分吸収', () => {
  let d = ensureGenerated(withRule({}), '2026-10');
  const src = d.lessons.find((l) => l.date === '2026-10-08')!;
  d = { ...d, lessons: d.lessons.map((l) => (l.id === src.id ? { ...l, status: 'absent' as const } : l)) };
  const ext = d.lessons.find((l) => l.date === '2026-10-15')!;
  const extended = { ...ext, end: '18:30', creditUses: [{ fromLessonId: src.id, minutes: 30 }] };
  d = { ...d, lessons: d.lessons.map((l) => (l.id === ext.id ? extended : l)) };
  assert.equal(isTransfer(extended), false);
  assert.deepEqual(autoNotes(d, extended), ['10/8（10月2コマ目）振替分から30分吸収']);
  assert.equal(creditsFor(d, 's1')[0].remaining, 30);
  // 編集中のコマ自身の使用分は除外できる
  assert.equal(creditsFor(d, 's1', ext.id)[0].remaining, 60);
});

test('時間の重なり検出', () => {
  const base = { studentId: 's1', kind: 'regular' as const, status: 'scheduled' as const, creditUses: [], note: '' };
  const ls: Lesson[] = [
    { ...base, id: 'a', date: '2026-10-01', start: '17:00', end: '18:00' },
    { ...base, id: 'b', date: '2026-10-01', start: '17:30', end: '18:30' },
    { ...base, id: 'c', date: '2026-10-01', start: '18:30', end: '19:30' },
    { ...base, id: 'd', date: '2026-10-01', start: '17:00', end: '18:00', status: 'absent' },
  ];
  assert.deepEqual([...conflictIds(ls)].sort(), ['a', 'b']);
});

test('前後のコマとの空きが5分以下なら警告', () => {
  const data = emptyData();
  data.students.push({ id: 's1', name: '生徒A', color: '#f00', online: false, lessonMinutes: 60, memo: '' });
  const base = { studentId: 's1', kind: 'regular' as const, status: 'scheduled' as const, creditUses: [], note: '' };
  data.lessons.push(
    { ...base, id: 'a', date: '2026-10-01', start: '17:00', end: '18:00' },
    { ...base, id: 'b', date: '2026-10-01', start: '20:00', end: '21:00' },
    { ...base, id: 'c', date: '2026-10-01', start: '16:00', end: '17:00', status: 'absent' },
  );
  const ids = (start: string, end: string) =>
    findTightNeighbors(data, { date: '2026-10-01', start, end }).map((l) => l.id).sort();
  assert.deepEqual(ids('18:05', '19:00'), ['a']); // 5分空き → 警告
  assert.deepEqual(ids('18:00', '19:55'), ['a', 'b']); // 0分・5分
  assert.deepEqual(ids('18:06', '19:00'), []); // 6分空き → OK
  assert.deepEqual(ids('17:30', '18:30'), []); // 重なりは別の警告
  assert.deepEqual(ids('15:00', '15:58'), []); // お休みのコマは数えない
});

test('帯: 週をまたぐテスト期間と、重なる予定の段分け', () => {
  // 2026-11-29(日)〜12-05(土) の週
  const items = [
    { id: 'long', startDate: '2026-11-27', endDate: '2026-12-02' }, // 前の週から続く
    { id: 'over', startDate: '2026-12-01', endDate: '2026-12-03' }, // long と重なる → 2段目
    { id: 'after', startDate: '2026-12-04', endDate: '2026-12-08' }, // 1段目が空いている → 1段目、次の週へ続く
  ];
  const { segments, lanes } = layoutWeekBands('2026-11-29', items);
  const by = Object.fromEntries(segments.map((s) => [s.item.id, s]));
  assert.equal(lanes, 2);
  assert.deepEqual([by.long.col, by.long.span, by.long.lane, by.long.isStart, by.long.isEnd], [0, 4, 0, false, true]);
  assert.deepEqual([by.over.col, by.over.span, by.over.lane], [2, 3, 1]);
  assert.deepEqual([by.after.col, by.after.span, by.after.lane, by.after.isEnd], [5, 2, 0, false]);
});

test('通常コマの「何月何コマ目」と退塾後の非表示', () => {
  let d = ensureGenerated(withRule({}), '2026-10');
  const third = d.lessons.find((l) => l.date === '2026-10-15')!;
  assert.equal(regularLabel(d, third), '10月3コマ目');
  d = { ...d, students: d.students.map((s) => ({ ...s, archived: true, archivedAt: '2026-10-10' })) };
  assert.deepEqual(visibleLessons(d).map((l) => l.date).sort(), ['2026-10-01', '2026-10-08']);
});

test('講習の何コマ目（お休みは数えない）', () => {
  const base = { studentId: 's1', kind: 'koushu' as const, koushuId: 'k1', status: 'scheduled' as const, creditUses: [], note: '', start: '10:00', end: '11:00' };
  const data = emptyData();
  data.koushu.push({ id: 'k1', studentId: 's1', season: 'winter', year: 2026, count: 9, memo: '' });
  const [x, y, z]: Lesson[] = [
    { ...base, id: 'x', date: '2026-12-26' },
    { ...base, id: 'y', date: '2026-12-24' },
    { ...base, id: 'z', date: '2026-12-25', status: 'absent' },
  ];
  data.lessons.push(x, y, z);
  assert.equal(koushuCount(data, y)?.index, 1);
  assert.equal(koushuCount(data, x)?.index, 2);
  assert.equal(koushuCount(data, x)?.total, 9);
  assert.equal(koushuCount(data, z), undefined);
});

test('消したコマは、ルールを変えても別の日に補充しない', () => {
  // 2026年10月は木曜が5回（1, 8, 15, 22, 29）。22日を消してから、10/5 に時刻を変える
  let d = ensureGenerated(withRule({}), '2026-10');
  const del = d.lessons.find((l) => l.date === '2026-10-22')!;
  d = deleteLesson(d, del.id);
  d = applyRuleChange(d, { ...d.rules[0], start: '18:00' }, '2026-10-05', '2026-10');
  const oct = d.lessons.filter((l) => l.quotaMonth === '2026-10').map((l) => `${l.date} ${l.start}`).sort();
  // 5週目（29日）に補充されない
  assert.deepEqual(oct, ['2026-10-01 17:00', '2026-10-08 18:00', '2026-10-15 18:00']);
});

test('講習: 振替未定のコマを「まだ入れていない」に二重で数えない', () => {
  const data = emptyData();
  data.students.push({ id: 's1', name: '生徒A', color: '#f00', online: false, lessonMinutes: 60, memo: '' });
  const pack = { id: 'k1', studentId: 's1', season: 'winter' as const, year: 2026, count: 3, memo: '' };
  data.koushu.push(pack);
  const base = { studentId: 's1', kind: 'koushu' as const, koushuId: 'k1', status: 'scheduled' as const, creditUses: [], note: '', start: '10:00', end: '11:00' };
  data.lessons.push(
    { ...base, id: 'a', date: '2026-12-24' },
    { ...base, id: 'b', date: '2026-12-25', status: 'absent' },
  );
  const st = koushuStats(data, pack, '2026-12-01');
  assert.equal(st.planned, 1);
  assert.equal(st.pending, 1);
  assert.equal(st.unscheduled, 1);
});

test('月の途中で曜日を変えたら、5週目を使ってでもその月の回数をそろえる', () => {
  // 2026年10月: 木曜は1,8,15,22,29。10/23 に月曜→木曜へ変更（月曜 5,12,19 は終わっている）
  let d = ensureGenerated(withRule({ weekday: 1 }), '2026-10');
  d = applyRuleChange(d, { ...d.rules[0], weekday: 4 }, '2026-10-23', '2026-10');
  const oct = d.lessons.filter((l) => l.quotaMonth === '2026-10').map((l) => l.date).sort();
  assert.deepEqual(oct, ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-29']);
});

test('移動したコマの元の日は、ルールを変えても・移動先で消しても復活しない', () => {
  // 2027年1月の金曜: 1, 8, 15, 22, 29。元日を 1/29 へ移動
  let d = ensureGenerated(withRule({ weekday: 5, fromDate: '2026-12-01' }), '2027-01');
  d = {
    ...d,
    lessons: d.lessons.map((l) =>
      l.date === '2027-01-01' ? { ...l, date: '2027-01-29', edited: true, history: ['2027-01-01'] } : l,
    ),
  };
  const jan = (x: AppData) => x.lessons.filter((l) => l.quotaMonth === '2027-01').map((l) => `${l.date} ${l.start}`).sort();
  const change = (x: AppData) => applyRuleChange(x, { ...x.rules[0], start: '18:00' }, '2026-12-23', '2027-01');
  assert.deepEqual(jan(change(d)), ['2027-01-08 18:00', '2027-01-15 18:00', '2027-01-22 18:00', '2027-01-29 17:00']);
  const deleted = deleteLesson(d, d.lessons.find((l) => l.date === '2027-01-29')!.id);
  assert.deepEqual(jan(change(deleted)), ['2027-01-08 18:00', '2027-01-15 18:00', '2027-01-22 18:00']);
});

test('振替コマを預かりの分より長くしても、振替のまま', () => {
  const base = { studentId: 's1', kind: 'regular' as const, status: 'scheduled' as const, note: '', date: '2026-12-11', start: '18:00', end: '19:30' };
  const uses = [{ fromLessonId: 'o', minutes: 60 }];
  assert.equal(isTransfer({ ...base, id: 'a', creditUses: uses, transfer: true }), true);
  assert.equal(isTransfer({ ...base, id: 'b', creditUses: uses }), false); // 延長分の吸収
});

test('再振替: 消したコマの日付は備考に「から変更」で残る', () => {
  const data = emptyData();
  data.students.push({ id: 's1', name: '生徒A', color: '#f00', online: false, lessonMinutes: 60, memo: '' });
  const base = { studentId: 's1', status: 'scheduled' as const, note: '', start: '18:00', end: '19:00' };
  data.lessons.push(
    { ...base, id: 'o', kind: 'regular', date: '2026-12-07', quotaMonth: '2026-12', status: 'absent', creditUses: [] },
    { ...base, id: 'b', kind: 'regular', date: '2026-12-11', creditUses: [{ fromLessonId: 'o', minutes: 60 }], history: ['2026-12-09'] },
  );
  assert.deepEqual(autoNotes(data, data.lessons[1]), ['12/7（12月1コマ目）分の振替（12/9から変更）']);
  // 元のコマの預かりは B が使っているので残りなし
  assert.equal(creditsFor(data, 's1')[0].remaining, 0);
});

test('移動: 振替にならず元の月の何コマ目のまま、備考に「から移動」', () => {
  // 2026年10月の木曜 1, 8, 15, 22 のうち、10/1 を 10/29 へ移動
  const d = ensureGenerated(withRule({}), '2026-10');
  const first = d.lessons.find((l) => l.date === '2026-10-01')!;
  const moved: Lesson = { ...first, date: '2026-10-29', edited: true, history: ['2026-10-01'] };
  d.lessons = d.lessons.map((l) => (l.id === first.id ? moved : l));
  assert.equal(moved.status, 'scheduled');
  assert.deepEqual(autoNotes(d, moved), ['10/1から移動']);
  assert.deepEqual(regularCount(d, moved), { month: 10, index: 4, total: 4 });
  // その月の回数は変わらない
  assert.equal(monthStats(d, 's1', '2026-10').regular, 4);
});
