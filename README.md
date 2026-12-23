# JukuCalendar

塾の生徒の授業予定を管理するカレンダー（市販アプリ LifeBear の代わり）。
いまはブラウザ版（データは端末の localStorage。ログインすると Supabase にも同期し、変更履歴が残る）。のちに PokeKurabe と同じく Capacitor で iOS アプリ化する予定。

細かい仕様・操作・引き継ぎは [AGENTS.md](AGENTS.md) を参照。

## 起動

```
npm install
npm run dev          # http://127.0.0.1:5173（PC だけ）
npm run dev:phone    # http://192.168.3.45:5174（同じ LAN の iPhone から見る用。ビルド版を配る）
npm test             # ロジックのテスト
npm run build
```

`dev:phone` は開発サーバーではなく `vite build && vite preview`。コードを変えたら `npm run build` して、iPhone で再読み込みすれば新しい版になる。

## 構成

| ファイル | 内容 |
| --- | --- |
| `src/types.ts` | データの形（生徒・毎週の授業・コマ・講習・テスト等・設定） |
| `src/logic.ts` | 自動作成（月N回・5週目は入れない）、振替／預かりコマ、時間の重なり・間が5分以下、講習の n/N、回数集計、帯の段分け、退塾後の非表示（純粋関数） |
| `src/store.ts` | localStorage 保存、1日1回の自動の控え（7日分）、バックアップの書き出し・復元 |
| `src/date.ts` / `src/display.ts` | 日付（`YYYY-MM-DD` 文字列）の計算 / 祝日名・表示用の集計 |
| `src/context.ts` | アプリ全体で使う Context（データ・編集画面の開き方） |
| `src/App.tsx` | 画面全体・下のタブ（カレンダー / 生徒 / ＋ / 振替待ち / 設定）・開いている画面の復元 |
| `src/Calendar.tsx` | スクロールで月が切り替わる月カレンダー（帯つき、振替の矢印） |
| `src/DaySheet.tsx` | 日付タップで下から出る詳細 |
| `src/LessonEditor.tsx` | 授業の追加・編集・振替（延長時の預かりコマからの吸収も） |
| `src/TestEditor.tsx` | テスト等の追加・編集 |
| `src/StudentPage.tsx` | 生徒ページ（基本情報・毎週の授業・回数・預かりコマ・講習・テスト等） |
| `src/Tabs.tsx` | 生徒一覧（左スワイプで退塾）・振替待ち・設定（バックアップ） |
| `src/ColorGrid.tsx` | 生徒の色を選ぶ 12×10 のグリッド |
| `src/TimeReel.tsx` | ループするリール（時刻・分数）。長押しで数字入力 |
| `src/NumField.tsx` | 数字入力（空欄にしてから打ち直せる） |
| `src/StudentPicker.tsx` | 生徒をタップで一覧から選ぶ |
| `src/SwipeRow.tsx` | 左スワイプでボタンが出る行 |
| `src/useSwipeDown.ts` / `src/useLongPress.ts` | 下スワイプで閉じる / 長押しの検出 |
| `tests/logic.test.ts` | ロジックのテスト |

## 仕組みのメモ

- 毎週の授業は月の最初から N 回だけ自動作成（5週目には入れない）。作成済みの月は埋め直さない。
  ルールを変更すると、今日以降の「手を加えていないコマ」だけ作り直す。
- 振替: 元のコマを `status: 'absent'` にすると「預かりコマ」になる。新しいコマの `creditUses` で何分使ったかを記録。
  使った分がコマの長さ以上なら 🔁振替コマ、未満なら「〇/〇振替分から〇分吸収」と表示。振替先が決まっていないものは「振替未定」。
- 再振替（元 → A → B）では A を消し、B の `history` に A の日付を残す。
- 通常コマは `quotaMonth`（何月分か）で月の回数を数える。振替先のコマは元の月で数える。追加コマ（➕）は別に数える。
- 退塾は `archived` / `archivedAt`。退塾日以降のコマは表示しないが、データは残す。
