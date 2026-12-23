import { useEffect, useMemo, useState } from 'react';
import { useApp } from './context.ts';
import { fetchHistory, type Cloud } from './cloud.ts';
import { groupHistory, type HistoryRow } from './cloudCore.ts';

/** 設定タブの「クラウド」: ログイン・同期の状態・変更履歴 */
export function CloudSection({ cloud }: { cloud: Cloud }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  if (!cloud.email) {
    return (
      <section>
        <h3>クラウド</h3>
        <p className="muted small">ログインすると、ほかの端末でも同じ予定が見られて、変更履歴も残ります。</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const err = await cloud.signIn(email, password);
            setBusy(false);
            setError(err);
            if (!err) setPassword('');
          }}
        >
          <label className="field">
            <span>メール</span>
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span>パスワード</span>
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <div className="note warn">{error}</div>}
          <button type="submit" className="btn block primary" disabled={busy || !email.trim() || !password}>
            {busy ? 'ログイン中…' : 'ログイン'}
          </button>
        </form>
      </section>
    );
  }

  return (
    <section>
      <h3>クラウド</h3>
      <div className="info">
        {cloud.status === 'error'
          ? `❗ 同期できていません: ${cloud.error}`
          : cloud.status === 'syncing'
            ? '同期中…'
            : `同期済み${cloud.lastSyncAt ? `（${cloud.lastSyncAt.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}）` : ''}`}
        <div className="muted small">{cloud.email}</div>
      </div>
      <div className="link-list">
        <button className="link-row" onClick={() => setShowHistory(true)}>
          <span>変更履歴</span>
          <span className="chev">›</span>
        </button>
        <button className="link-row" onClick={cloud.syncNow}>
          <span>今すぐ同期</span>
        </button>
        <button
          className="link-row"
          onClick={() => {
            if (confirm('ログアウトしますか？\n予定はこの端末にも残りますが、同期は止まります。')) cloud.signOut();
          }}
        >
          <span>ログアウト</span>
        </button>
      </div>
      {showHistory && <HistoryPage onClose={() => setShowHistory(false)} />}
    </section>
  );
}

const MAX_LINES = 6;

function HistoryPage({ onClose }: { onClose: () => void }) {
  const { data } = useApp();
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (before?: number) => {
    setLoading(true);
    try {
      const got = await fetchHistory(before);
      setRows((cur) => (before ? [...cur, ...got] : got));
      setMore(got.length === 300);
      setError(null);
    } catch {
      setError('読み込めませんでした。電波のあるところで開き直してください');
    }
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);

  const groups = useMemo(() => groupHistory(rows, data.students), [rows, data.students]);

  return (
    <div className="page">
      <div className="page-head">
        <button className="btn link" onClick={onClose}>‹ 戻る</button>
        <div className="page-title">変更履歴</div>
        <div style={{ width: 60 }} />
      </div>
      <div className="page-body">
        {groups.map((g) => (
          <div className="history-row" key={g.key}>
            <div className="muted small">
              {new Date(g.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              {g.actor === 'claude' && <span className="count-badge">Claude</span>}
            </div>
            {g.lines.slice(0, MAX_LINES).map((l, i) => (
              <div key={i}>{l}</div>
            ))}
            {g.lines.length > MAX_LINES && <div className="muted small">ほか{g.lines.length - MAX_LINES}件</div>}
          </div>
        ))}
        {error && <div className="note warn">{error}</div>}
        {loading && <div className="empty">読み込み中…</div>}
        {!loading && !error && groups.length === 0 && <div className="empty">まだ変更はありません</div>}
        {!loading && more && <button className="btn block" onClick={() => load(rows[rows.length - 1].id)}>もっと前を見る</button>}
      </div>
    </div>
  );
}
