export type Season = 'spring' | 'summer' | 'winter';
export type LessonKind = 'regular' | 'extra' | 'koushu';
/** scheduled = 通常どおり / absent = 振替済み or 振替未定（預かりコマになる） */
export type LessonStatus = 'scheduled' | 'absent';

export interface Student {
  id: string;
  name: string;
  color: string;
  online: boolean;
  /** 1コマの分数 */
  lessonMinutes: number;
  memo: string;
  archived?: boolean;
  /** 退塾した日（この日以降のコマはカレンダーに出さない） */
  archivedAt?: string;
}

/** 毎週の授業（例: 毎週水曜 17:00 から 60分、月4回） */
export interface WeeklyRule {
  id: string;
  studentId: string;
  weekday: number; // 0=日
  start: string; // HH:mm
  minutes: number;
  perMonth: number;
  fromDate: string; // YYYY-MM-DD
  untilDate?: string;
  /** この月まで自動作成済み（YYYY-MM） */
  generatedThrough?: string;
  /** 作り直しのとき、この日より前には作らない */
  regenFrom?: string;
  /** 削除された自動作成コマの日付（作り直しても復活させない） */
  skipDates: string[];
}

/** 預かりコマ（振替元のコマ）から何分使ったか */
export interface CreditUse {
  fromLessonId: string;
  minutes: number;
}

export interface Lesson {
  id: string;
  studentId: string;
  date: string; // YYYY-MM-DD
  start: string; // HH:mm
  end: string; // HH:mm
  kind: LessonKind;
  status: LessonStatus;
  ruleId?: string;
  /** 再振替で消したコマの日付（古い順）。「12/9から変更」と備考に出す */
  history?: string[];
  /** 月の規定回数に数える月（通常授業のみ） */
  quotaMonth?: string;
  koushuId?: string;
  creditUses: CreditUse[];
  /** 振替として入れたコマ（預かりの分数より長くしても振替のまま扱う） */
  transfer?: boolean;
  note: string;
  /** 手で変更した（自動作成のやり直しで消さない） */
  edited?: boolean;
}

export interface KoushuPack {
  id: string;
  studentId: string;
  season: Season;
  year: number;
  count: number;
  memo: string;
}

export interface TestEvent {
  id: string;
  studentId?: string;
  name: string;
  startDate: string;
  endDate: string;
  memo: string;
}

export interface Settings {
  lastExportAt?: string;
  /** 文字の大きさ（倍率）。無ければ FONT_SCALES の「ふつう」 */
  fontScale?: number;
}

/** 文字の大きさの選択肢（ふつう = 以前の大きさより少し小さい） */
export const FONT_SCALES: { label: string; value: number }[] = [
  { label: '小さめ', value: 0.82 },
  { label: 'ふつう', value: 0.9 },
  { label: '大きめ', value: 1 },
  { label: '特大', value: 1.12 },
];
export const DEFAULT_FONT_SCALE = 0.9;

export interface AppData {
  version: 1;
  students: Student[];
  rules: WeeklyRule[];
  lessons: Lesson[];
  koushu: KoushuPack[];
  tests: TestEvent[];
  settings: Settings;
}

export const SEASON_LABEL: Record<Season, string> = {
  spring: '春期講習',
  summer: '夏期講習',
  winter: '冬期講習',
};

export const SEASON_ICON: Record<Season, string> = {
  spring: '🌸',
  summer: '🌻',
  winter: '⛄',
};

export const KIND_LABEL: Record<LessonKind, string> = {
  regular: '通常',
  extra: '追加コマ',
  koushu: '講習',
};

export function emptyData(): AppData {
  return {
    version: 1,
    students: [],
    rules: [],
    lessons: [],
    koushu: [],
    tests: [],
    settings: {},
  };
}
