// 기본 일정 + 자동 결과(data/results.json) + 가족 수동 기록을 합쳐 최종 경기 목록을 만든다
import { BASE_GAMES, TBD_GAMES, AWAY_VENUE } from './schedule.js';

const resultOf = (our, their) =>
  our == null || their == null ? null : our > their ? 'W' : our < their ? 'L' : 'D';

export function buildGames(auto, rec) {
  const g = rec.g || {}, extra = rec.extra || {};
  const map = new Map();
  for (const b of BASE_GAMES) map.set(b.key, { ...b });

  // 사용자가 추가한 경기(순연 경기, 미편성 날짜 지정)
  for (const [key, e] of Object.entries(extra)) {
    if (!map.has(key)) map.set(key, {
      key, date: e.date, opp: e.opp, home: e.home,
      venue: e.home ? '대구' : AWAY_VENUE[e.opp], from: e.from, extra: 'manual',
    });
  }
  // 자동 결과
  for (const a of auto?.games || []) {
    const key = `${a.date}|${a.opp}${a.dh > 1 ? '|' + a.dh : ''}`;
    let x = map.get(key);
    if (!x) {
      x = { key, date: a.date, opp: a.opp, home: a.home, venue: a.venue || (a.home ? '대구' : AWAY_VENUE[a.opp]), extra: 'auto' };
      map.set(key, x);
    }
    x.auto = a;
  }

  // 미편성 경기: 날짜가 정해진 만큼 목록에서 숨김
  const tbdShown = [];
  const groups = {};
  for (const t of TBD_GAMES) (groups[t.opp + t.home] ||= []).push(t);
  for (const list of Object.values(groups)) {
    const { opp, home } = list[0];
    const all = [...map.values()].filter(x => x.opp === opp && x.home === home);
    const extras = all.filter(x => x.extra);
    const fromTbd = extras.filter(x => x.from?.startsWith('tbd|')).length;
    const makeupManual = extras.filter(x => x.from && !x.from.startsWith('tbd|')).length;
    const autoOnly = extras.filter(x => !x.from).length;
    const canceled = all.filter(x => effStatus(x, g[x.key]) === 'canceled').length;
    const autoTbd = Math.max(0, autoOnly - Math.max(0, canceled - makeupManual));
    const hide = fromTbd + autoTbd;
    list.slice(hide).forEach(t => tbdShown.push({ ...t }));
  }

  const games = [...map.values()].sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  return [...games, ...tbdShown].map(x => finalize(x, g[x.key] || {}, extra));
}

function effStatus(x, u = {}) {
  if (u.status) return u.status;
  return x.auto?.status || 'scheduled';
}

function finalize(x, u, extra) {
  let status = effStatus(x, u), our = null, their = null, result = null, src = null;
  if (status !== 'canceled') {
    if (u.result || (u.our != null && u.their != null)) {
      our = u.our ?? null; their = u.their ?? null;
      result = u.result || resultOf(our, their); src = 'manual';
    } else if (x.auto?.status === 'final') {
      our = x.auto.our; their = x.auto.their; result = resultOf(our, their); src = 'auto';
    }
    if (result) status = 'final';
  }
  const attend = Object.keys(u.attend || {}).filter(m => u.attend[m]);
  const makeup = Object.entries(extra).find(([, e]) => e.from === x.key)?.[0];
  return {
    ...x, status, result, our, their, src,
    attend, memo: u.memo || '', seat: u.seat || '', price: +u.price || 0, movedTo: makeup ? makeup.split('|')[0] : null,
    time: x.auto?.time || null, sp: x.auto?.sp || null, manual: u,
  };
}

export function record(games) {
  const r = { W: 0, L: 0, D: 0 };
  for (const x of games) if (x.result) r[x.result]++;
  r.n = r.W + r.L + r.D;
  r.pct = r.W + r.L ? r.W / (r.W + r.L) : null;
  return r;
}
