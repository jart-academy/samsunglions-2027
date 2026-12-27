// KBO 공식 홈페이지에서 삼성 경기 결과와 팀 순위를 가져와 data/*.json 으로 저장
// 사용: node scripts/update.mjs  (SEASON 환경변수로 시즌 변경 가능)
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';

const SEASON = +(process.env.SEASON || 2027);
const TEAM = '삼성', TEAM_ID = 'SS';
const BASE = 'https://www.koreabaseball.com';
const UA = { 'User-Agent': 'Mozilla/5.0 (family schedule app)' };
const out = p => new URL('../data/' + p, import.meta.url);
const strip = s => String(s ?? '').replace(/<[^>]+>/g, '|').split('|').map(x => x.trim()).filter(Boolean);
const nowIso = () => new Date().toISOString();
// 내용이 바뀌었을 때만 저장 (불필요한 커밋 방지)
async function save(file, data, key) {
  const prev = JSON.parse(await readFile(out(file), 'utf8').catch(() => '{}'));
  const pick = o => [].concat(key).map(k => o[k]);
  if (JSON.stringify(pick(prev)) === JSON.stringify(pick(data)) && prev.season === data.season) { console.log(file, '변경 없음'); return; }
  await writeFile(out(file), JSON.stringify(data, null, 1) + '\n');
}

// sr: '0' 정규시즌, '1' 시범경기, '3,4,5,7' 포스트시즌(준PO·WC·PO·KS)
async function fetchMonth(month, sr = '0') {
  const body = new URLSearchParams({ leId: '1', srIdList: sr, seasonId: String(SEASON), gameMonth: String(month).padStart(2, '0'), teamId: TEAM_ID });
  const r = await fetch(`${BASE}/ws/Schedule.asmx/GetScheduleList`, {
    method: 'POST', body,
    headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Referer: `${BASE}/Schedule/Schedule.aspx` },
  });
  if (!r.ok) throw new Error(`schedule ${month}: HTTP ${r.status}`);
  const text = (await r.text()).replace(/^\uFEFF/, '');
  if (!text.trimStart().startsWith('{')) return null; // 아직 공개되지 않은 시즌 → 에러 페이지
  return JSON.parse(text).rows || [];
}

// KBO 일정표의 TV 중계 약어 → 방송사 이름
const TV_NAME = { 'KN-T': 'KBS N SPORTS', 'K-2T': 'KBS2', 'K-1T': 'KBS1', 'MS-T': 'MBC SPORTS+', 'M-T': 'MBC', 'SS-T': 'SBS Sports', 'S-T': 'SBS', 'SPO-T': 'SPOTV', 'SPO-2T': 'SPOTV2' };
function parseRows(rows) {
  const games = [];
  let day = null;
  for (const { row } of rows) {
    if (!row?.length) continue;
    const dayCell = row.find(c => c.Class === 'day');
    if (dayCell) day = dayCell.Text.match(/(\d{2})\.(\d{2})/);
    const play = row.find(c => c.Class === 'play');
    if (!day || !play) continue;
    const t = strip(play.Text);
    const away = t[0], home = t[t.length - 1];
    if (away !== TEAM && home !== TEAM) continue;
    const scores = t.slice(1, -1).filter(x => x !== 'vs');
    const note = strip(row[row.length - 1].Text).join(' ');
    const venue = strip(row[row.length - 2].Text).join(' ');
    const time = strip(row.find(c => c.Class === 'time')?.Text)[0] || null;
    const tv = strip(String(row[row.length - 4]?.Text || '').replace(/<br\s*\/?>/gi, '|')).map(x => TV_NAME[x] || x).filter(x => x && x !== '-');
    const isHome = home === TEAM;
    const g = { date: `${SEASON}-${day[1]}-${day[2]}`, opp: isHome ? away : home, home: isHome, venue, time, status: 'scheduled' };
    if (tv.length) g.tv = tv;
    if (note.includes('취소')) { g.status = 'canceled'; g.reason = note; }
    else if (scores.length === 2) {
      const [a, h] = scores.map(Number);
      g.status = 'final'; g.our = isHome ? h : a; g.their = isHome ? a : h;
    }
    if (note && note !== '-' && !g.reason) g.note = note;
    games.push(g);
  }
  // 더블헤더 표시
  const seen = {};
  for (const g of games) { const k = g.date + g.opp; seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) g.dh = seen[k]; }
  return games;
}

// 오늘·내일 경기의 선발투수 (KBO는 전날 경기 후 다음 날 선발을 발표)
const kstDate = (plusDays = 0) => new Date(Date.now() + 9 * 3600e3 + plusDays * 86400e3).toISOString().slice(0, 10);
async function fetchStarters(date) {
  const body = new URLSearchParams({ leId: '1', srId: '0,1,3,4,5,6,7,8,9', date: date.replaceAll('-', '') });
  const r = await fetch(`${BASE}/ws/Main.asmx/GetKboGameList`, {
    method: 'POST', body,
    headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Referer: `${BASE}/` },
  });
  if (!r.ok) throw new Error(`starters ${date}: HTTP ${r.status}`);
  const text = (await r.text()).replace(/^\uFEFF/, '');
  if (!text.trimStart().startsWith('{')) return [];
  return (JSON.parse(text).game || []).filter(g => g.AWAY_ID === TEAM_ID || g.HOME_ID === TEAM_ID).map(g => {
    const home = g.HOME_ID === TEAM_ID, nm = x => String(x ?? '').trim() || null;
    const away = nm(g.T_PIT_P_NM), homeP = nm(g.B_PIT_P_NM);
    return { dh: +String(g.G_ID).slice(-1) || 0, our: home ? homeP : away, their: home ? away : homeP };
  });
}
async function addStarters(games, prevGames) {
  const k = g => `${g.date}|${g.opp}|${g.dh || 1}`;
  const prev = new Map((prevGames || []).filter(g => g.sp).map(g => [k(g), g.sp]));
  for (const g of games) if (prev.has(k(g))) g.sp = prev.get(k(g));
  for (const date of process.env.SP_DATES?.split(',') || [kstDate(0), kstDate(1)]) {
    const mine = games.filter(g => g.date === date && g.status !== 'canceled');
    if (!mine.length) continue;
    try {
      const list = await fetchStarters(date);
      for (const g of mine) {
        const m = list.find(x => x.dh === (g.dh || 0)) || (mine.length === 1 ? list[0] : null) || list[(g.dh || 1) - 1];
        if (m && (m.our || m.their)) { g.sp = { our: m.our, their: m.their }; console.log(`starters ${date} vs ${g.opp}: ${m.our} / ${m.their}`); }
      }
    } catch (e) { console.error('starters failed:', e.message); }
  }
}

async function updateResults() {
  const all = [];
  let published = false;
  for (let m = 3; m <= 10; m++) {
    const rows = await fetchMonth(m);
    if (rows === null) continue;
    published = true;
    all.push(...parseRows(rows));
  }
  const prev = JSON.parse(await readFile(out('results.json'), 'utf8').catch(() => '{}'));
  if (published) await addStarters(all, prev.games);
  // 시범경기 (2~3월). 성적·직관 기록에는 넣지 않고 일정만 보여 준다
  const pre = [];
  for (const m of [2, 3]) { const rows = await fetchMonth(m, '1').catch(() => null); if (rows) pre.push(...parseRows(rows)); }
  // 포스트시즌: 삼성 경기가 확정되면 들어온다 (note 에 'WC 1차전' 같은 단계가 붙음)
  const post = [];
  for (const m of [9, 10, 11]) { const rows = await fetchMonth(m, '3,4,5,7').catch(() => null); if (rows) post.push(...parseRows(rows)); }
  const data = { season: SEASON, updatedAt: nowIso(), published, source: 'KBO 공식 홈페이지', games: published ? all : prev.games || [], pre: pre.length ? pre : prev.pre || [], post: post.length ? post : prev.post || [] };
  await save('results.json', data, ['games', 'pre', 'post']);
  console.log(`results: 시범경기 ${pre.length}경기${pre.length ? '' : ' (미공개)'} · 포스트시즌 ${post.length}경기`);
  const f = all.filter(g => g.status === 'final');
  console.log(`results: ${published ? '' : '(시즌 일정 미공개) '}${all.length}경기, 종료 ${f.length}, 취소 ${all.filter(g => g.status === 'canceled').length}`);
}

async function updateStandings() {
  const r = await fetch(`${BASE}/Record/TeamRank/TeamRankDaily.aspx`, { headers: UA });
  if (!r.ok) throw new Error('standings HTTP ' + r.status);
  const html = await r.text();
  const date = html.match(/lblSearchDateTitle">(\d{4})\.(\d{2})\.(\d{2})/);
  const table = html.match(/<table[^>]*tData[^>]*>([\s\S]*?)<\/table>/)?.[1];
  if (!table) throw new Error('standings table not found');
  const cells = tr => [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => strip(m[1]).join(' '));
  const rows = [...table.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(m => cells(m[0])).filter(c => c.length >= 10)
    .map(c => ({ rank: +c[0], team: c[1], g: +c[2], w: +c[3], l: +c[4], d: +c[5], pct: c[6], gb: c[7], last10: c[8], streak: c[9], homeRec: c[10], awayRec: c[11] }));
  if (rows.length < 10) throw new Error('standings parse failed: ' + rows.length);
  // 팀간 승패표에서 삼성 줄 → { 키움: '11-4-1', ... }
  const vsTable = [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map(m => m[0]).find(t => t.includes('(승-패-무)'));
  let vs = {};
  if (vsTable) {
    const trs = [...vsTable.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(m => [...m[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(c => strip(c[1]).join(' ')));
    const head = trs[0].map(h => h.replace('(승-패-무)', '').trim());
    const ours = trs.find(r => r[0] === '삼성');
    if (ours) head.forEach((h, i) => { if (i > 0 && h !== '합계' && /^\d+-\d+-\d+$/.test(ours[i] || '')) vs[h] = ours[i]; });
  }
  const data = { season: date ? +date[1] : SEASON, date: date ? `${date[1]}-${date[2]}-${date[3]}` : null, updatedAt: nowIso(), source: 'KBO 공식 홈페이지', rows, vs };
  await save('standings.json', data, ['rows', 'vs']);
  console.log(`standings: ${data.date} ${rows.map(r => r.rank + r.team).join(' ')}`);
}

/* ---------------- 삼성 선수 기록 (타자·투수) ---------------- */
// KBO 기록 페이지는 ASP.NET 폼이라 시즌·팀을 고르는 '포스트백'으로 조회해야 한다
const PB = 'ctl00$ctl00$ctl00$cphContents$cphContents$cphContents$';
class AspPage {
  constructor(path) { this.url = BASE + path; this.cookies = {}; this.html = ''; }
  async req(body) {
    const r = await fetch(this.url, {
      method: body ? 'POST' : 'GET', body: body ? new URLSearchParams(body) : undefined,
      headers: { ...UA, Referer: this.url, Cookie: Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; '),
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    });
    for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.cookies[kv.slice(0, i)] = kv.slice(i + 1); }
    if (!r.ok) throw new Error(`${this.url}: HTTP ${r.status}`);
    this.html = await r.text();
    if (/<title>\s*에러/.test(this.html)) throw new Error(`${this.url}: KBO 에러 페이지`);
    return this;
  }
  open() { return this.req(); }
  form() {
    const f = {};
    for (const m of this.html.matchAll(/<input type="hidden" name="([^"]+)" id="[^"]*" value="([^"]*)"/g)) f[m[1]] = m[2].replace(/&amp;/g, '&');
    for (const m of this.html.matchAll(/<select name="([^"]+)"[\s\S]*?<\/select>/g)) {
      const sel = m[0].match(/<option selected="selected" value="([^"]*)"/) || m[0].match(/<option value="([^"]*)"/);
      if (sel) f[m[1]] = sel[1];
    }
    return f;
  }
  options(name) { const m = this.html.match(new RegExp(`<select name="[^"]*${name.replace(/\$/g, '\\$')}"[\\s\\S]*?</select>`)); return m ? [...m[0].matchAll(/<option[^>]*value="([^"]*)"/g)].map(x => x[1]) : []; }
  post(target, values = {}) { return this.req({ ...this.form(), ...values, __EVENTTARGET: target, __EVENTARGUMENT: '' }); }
  pages() { return [...new Set([...this.html.matchAll(/ucPager\$btnNo(\d+)/g)].map(m => +m[1]))].sort((a, b) => a - b); }
  table(cls) {
    const t = this.html.match(new RegExp(`<table[^>]*${cls}[\\s\\S]*?</table>`))?.[0];
    if (!t) return [];
    const trs = [...t.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(m => m[0]);
    const head = [...trs[0].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(m => strip(m[1]).join(''));
    return trs.slice(1).map(tr => {
      const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => strip(m[1]).join(' ').replace(/&amp;/g, '&'));
      if (!cells.length) return null;
      const o = { id: tr.match(/playerId=(\d+)/)?.[1] || null };
      head.forEach((h, i) => { o[h] = cells[i]; });
      return o;
    }).filter(Boolean);
  }
}
// 시즌·팀(삼성)을 고르고 모든 페이지의 표를 읽는다
async function recordTable(path, season) {
  const pg = await new AspPage(path).open();
  if (String(pg.form()[PB + 'ddlSeason$ddlSeason']) !== String(season)) await pg.post(PB + 'ddlSeason$ddlSeason', { [PB + 'ddlSeason$ddlSeason']: String(season) });
  await pg.post(PB + 'ddlTeam$ddlTeam', { [PB + 'ddlTeam$ddlTeam']: TEAM_ID });
  let rows = pg.table('tData01');
  for (const n of pg.pages().slice(1)) { await pg.post(PB + 'ucPager$btnNo' + n); rows = rows.concat(pg.table('tData01')); }
  return rows;
}
async function roster() {
  const pg = await new AspPage('/Player/Search.aspx').open();
  const v = { [PB + 'ddlTeam']: TEAM_ID, [PB + 'ddlPosition']: '', [PB + 'txtSearchPlayerName']: '' };
  await pg.post(PB + 'ddlTeam', v);
  let rows = pg.table('tEx');
  for (const n of pg.pages().slice(1)) { await pg.post(PB + 'ucPager$btnNo' + n, v); rows = rows.concat(pg.table('tEx')); }
  return rows;
}
const rate = x => (x == null || x === '-' || x === '' ? '-' : String(x).replace(/^0(?=\.)/, ''));
const int = x => +x || 0;
// 선수 개인 페이지의 '최근 10경기' 표 → 최신 경기부터
function recentGames(html, isHit) {
  const t = [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map(m => m[0]).find(x => x.includes('일자') && x.includes('상대'));
  if (!t) return [];
  const rows = [...t.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(m => [...m[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(c => strip(c[1]).join(' ')))
    .filter(c => /^\d{2}\.\d{2}$/.test(c[0]));
  return rows.reverse().map(c => isHit
    ? { d: c[0], home: c[1] === '홈', opp: c[2], PA: int(c[4]), AB: int(c[5]), R: int(c[6]), H: int(c[7]), '2B': int(c[8]), '3B': int(c[9]), HR: int(c[10]), RBI: int(c[11]), SB: int(c[12]), BB: int(c[14]), HBP: int(c[15]), SO: int(c[16]) }
    : { d: c[0], home: c[1] === '홈', opp: c[2], res: c[3] || '', IP: c[6] || '0', TBF: int(c[5]), H: int(c[7]), HR: int(c[8]), BB: int(c[9]), SO: int(c[11]), R: int(c[12]), ER: int(c[13]) });
}
async function updatePlayers() {
  // 아직 시즌 기록이 없으면(개막 전) 가장 최근 시즌 기록을 보여 준다
  const first = await new AspPage('/Record/Player/HitterBasic/Basic1.aspx').open();
  const seasons = first.options('ddlSeason').map(Number).filter(Boolean);
  const season = seasons.includes(SEASON) ? SEASON : Math.max(...seasons.filter(y => y <= SEASON));
  // 페이지마다 쿠키·폼 상태가 따로라 동시에 받아도 섞이지 않는다
  const [h1, h2, run, p1, p2, ros] = await Promise.all([
    recordTable('/Record/Player/HitterBasic/Basic1.aspx', season),
    recordTable('/Record/Player/HitterBasic/Basic2.aspx', season),
    recordTable('/Record/Player/Runner/Basic.aspx', season),
    recordTable('/Record/Player/PitcherBasic/Basic1.aspx', season),
    recordTable('/Record/Player/PitcherBasic/Basic2.aspx', season).catch(() => []),
    roster(),
  ]);
  const byId = rows => new Map(rows.map(r => [r.id, r]));
  const B2 = byId(h2), RUN = byId(run), P2 = byId(p2), NO = new Map(ros.map(r => [r.id, r['등번호'] || '']));
  // 투수가 대주자·수비로만 나온 경우(타석 0)는 타자 목록에서 뺀다
  const pitcherIds = new Set(p1.map(r => r.id));
  const hitters = h1.filter(r => !(pitcherIds.has(r.id) && !int(r.PA))).map(r => {
    const b = B2.get(r.id) || {}, s = RUN.get(r.id) || {};
    return { id: r.id, no: NO.get(r.id) || '', name: r['선수명'], G: int(r.G), PA: int(r.PA), AVG: rate(r.AVG), HR: int(r.HR), RBI: int(r.RBI),
      OBP: rate(b.OBP), SLG: rate(b.SLG), OPS: rate(b.OPS), SB: int(s.SB),
      // 상세 기록 (선수를 누르면 보이는 화면)
      x: { AB: int(r.AB), R: int(r.R), H: int(r.H), '2B': int(r['2B']), '3B': int(r['3B']), TB: int(r.TB), SAC: int(r.SAC), SF: int(r.SF),
        BB: int(b.BB), IBB: int(b.IBB), HBP: int(b.HBP), SO: int(b.SO), GDP: int(b.GDP), MH: int(b.MH), RISP: rate(b.RISP), PHBA: rate(b['PH-BA']),
        CS: int(s.CS), SBP: s['SB%'] || '-' } };
  });
  const pitchers = p1.map(r => ({ id: r.id, no: NO.get(r.id) || '', name: r['선수명'], G: int(r.G), ERA: r.ERA || '-', IP: r.IP || '0',
    W: int(r.W), L: int(r.L), SV: int(r.SV), H: int(r.HLD), K: int(r.SO), WHIP: r.WHIP || '-',
    x: (q => ({ WPCT: rate(r.WPCT), HA: int(r.H), HR: int(r.HR), BB: int(r.BB), HBP: int(r.HBP), R: int(r.R), ER: int(r.ER),
      CG: int(q.CG), SHO: int(q.SHO), QS: int(q.QS), BSV: int(q.BSV), TBF: int(q.TBF), NP: int(q.NP), OAVG: rate(q.AVG), IBB: int(q.IBB), WP: int(q.WP), BK: int(q.BK) }))(P2.get(r.id) || {}) }));
  // 선수 개인 페이지: 최근 10경기 기록 + 명단에 없는 선수(방출·은퇴 등)의 등번호
  const prev = JSON.parse(await readFile(out('players.json'), 'utf8').catch(() => '{}'));
  const prevOf = new Map([...(prev?.hitters || []), ...(prev?.pitchers || [])].map(p => [p.id, p]));
  const jobs = [...hitters.map(p => [p, 'Hitter']), ...pitchers.map(p => [p, 'Pitcher'])];
  const one = async ([p, kind]) => {
    const old = prevOf.get(p.id);
    try {
      const html = await fetch(`${BASE}/Record/Player/${kind}Detail/Basic.aspx?playerId=${p.id}`, { headers: UA }).then(r => r.text());
      if (!p.no) p.no = html.match(/lblBackNo">No\.(\d+)/)?.[1] || old?.no || '';
      p.recent = recentGames(html, kind === 'Hitter');
    } catch { if (!p.no) p.no = old?.no || ''; p.recent = old?.recent || []; }
  };
  for (let k = 0; k < jobs.length; k += 4) await Promise.all(jobs.slice(k, k + 4).map(one));
  if (!hitters.length && !pitchers.length) throw new Error('선수 기록이 비어 있음');
  // 기록은 있지만 지금 등록 명단에 없는 선수(방출·이적·은퇴·군 입대 등) 표시
  const onRoster = new Set(ros.map(r => r.id));
  if (onRoster.size > 30) for (const p of [...hitters, ...pitchers]) if (!onRoster.has(p.id)) p.left = true;
  // 등록 명단에 있지만 1군 기록이 없는 선수(2군·신인·복귀 등): 이름·등번호·포지션·프로필만
  const have = new Set([...hitters, ...pitchers].map(p => p.id));
  const others = ros.filter(r => r.id && !have.has(r.id)).map(r => ({ id: r.id, no: r['등번호'] || '', name: r['선수명'], pos: r['포지션'] || '',
    born: r['생년월일'] || '', body: r['체격'] || '', school: r['출신교'] || '', farm: r['팀명'] !== TEAM }));
  const data = { season, updatedAt: nowIso(), source: 'KBO 공식 홈페이지', hitters, pitchers, others };
  await save('players.json', data, ['hitters', 'pitchers', 'others']);
  console.log(`players: ${season}시즌 타자 ${hitters.length}명, 투수 ${pitchers.length}명, 기록 없는 선수 ${others.length}명`);
}

/* ---------------- 박스스코어 (끝난 삼성 경기마다 data/box/날짜-번째.json 한 번 저장) ---------------- */
const kboPost = async (path, params) => {
  const r = await fetch(BASE + path, { method: 'POST', body: new URLSearchParams(params),
    headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Referer: `${BASE}/` } });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  const t = (await r.text()).replace(/^\uFEFF/, '');
  if (!t.trimStart().startsWith('{')) throw new Error(`${path}: JSON 아님`);
  return JSON.parse(t);
};
const tbl = s => { try { const t = typeof s === 'string' ? JSON.parse(s) : s; return t; } catch { return null; } };
const cellsOf = r => r.row.map(c => strip(String(c.Text ?? '').replace(/&nbsp;/g, ' ')).join(' '));
const rowsOf = t => (tbl(t)?.rows || []).map(cellsOf);
async function fetchBox(gid, season) {
  const q = { leId: '1', srId: '0', seasonId: String(season), gameId: gid };
  const sb = await kboPost('/ws/Schedule.asmx/GetScoreBoardScroll', q);
  const bx = await kboPost('/ws/Schedule.asmx/GetBoxScoreScroll', q);
  const line = rowsOf(sb.table2), rhe = rowsOf(sb.table3);
  const inn = (tbl(sb.table2)?.headers?.[0]?.row || []).map(c => c.Text);
  const hitters = side => {
    const h = bx.arrHitter?.[side]; if (!h) return [];
    const a = rowsOf(h.table1), pa = rowsOf(h.table2), st = rowsOf(h.table3);
    return a.map((x, i) => ({ o: x[0], pos: x[1], name: x[2], pa: (pa[i] || []).map(v => v.trim()), AB: int(st[i]?.[0]), H: int(st[i]?.[1]), RBI: int(st[i]?.[2]), R: int(st[i]?.[3]), AVG: rate(st[i]?.[4]) }));
  };
  const pitchers = side => rowsOf(bx.arrPitcher?.[side]?.table).map(c => ({ name: c[0], app: c[1], res: c[2].trim(), IP: c[6], TBF: int(c[7]), NP: int(c[8]), H: int(c[10]), HR: int(c[11]), BB: int(c[12]), SO: int(c[13]), R: int(c[14]), ER: int(c[15]), ERA: c[16] }));
  return {
    gid, date: sb.G_DT, venue: sb.S_NM, crowd: sb.CROWD_CN, start: sb.START_TM, end: sb.END_TM, dur: sb.USE_TM,
    away: { name: sb.AWAY_NM, id: sb.AWAY_ID, line: line[0] || [], rhe: rhe[0] || [], hitters: hitters(0), pitchers: pitchers(0) },
    home: { name: sb.HOME_NM, id: sb.HOME_ID, line: line[1] || [], rhe: rhe[1] || [], hitters: hitters(1), pitchers: pitchers(1) },
    innings: inn.length ? inn : (line[0] || []).map((_, i) => String(i + 1)),
    etc: rowsOf(bx.tableEtc).filter(r => r[0] && r[1]),
  };
}
async function updateBoxScores() {
  const res = JSON.parse(await readFile(out('results.json'), 'utf8').catch(() => '{}'));
  // 테스트: BOX_TEST="2026-09-22" 처럼 지난 시즌 날짜를 직접 지정
  const want = process.env.BOX_TEST ? process.env.BOX_TEST.split(',').map(d => ({ date: d, dh: 0 }))
    : (res.games || []).filter(g => g.status === 'final');
  await mkdir(new URL('../data/box/', import.meta.url), { recursive: true });
  let n = 0, made = 0;
  const lists = {};
  for (const g of want) {
    const file = `box/${g.date}-${g.dh || 1}.json`;
    if (await access(out(file)).then(() => true, () => false)) continue;
    if (n++ >= 25) break;  // 한 번에 너무 많이 가져오지 않기
    const ymd = g.date.replaceAll('-', '');
    lists[ymd] ||= (await kboPost('/ws/Main.asmx/GetKboGameList', { leId: '1', srId: '0,1,3,4,5,6,7,8,9', date: ymd })).game || [];
    const mine = lists[ymd].filter(x => x.AWAY_ID === TEAM_ID || x.HOME_ID === TEAM_ID).sort((a, b) => a.G_ID.localeCompare(b.G_ID));
    const x = mine[(g.dh || 1) - 1] || mine[0];
    if (!x) continue;
    const box = await fetchBox(x.G_ID, x.SEASON_ID || g.date.slice(0, 4));
    if (!box.away.hitters.length) continue;  // 아직 기록이 없으면 다음 실행 때 다시
    await writeFile(out(file), JSON.stringify(box) + '\n'); made++;
  }
  console.log(`box: 새 박스스코어 ${made}개`);
}

/* ---------------- 알림 보내기 ----------------
   GitHub 저장소 Settings → Secrets → Actions 에 FAMILY_PASSWORD(가족 비밀번호)가 있어야 동작한다.
   가족 공유 데이터에서 구독 기기(push)와 서명 키(pushKey)를 읽어 경기 안내·결과를 보낸다. */
const fsVal = v => v == null ? null : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fsVal(x)]))
  : 'arrayValue' in v ? (v.arrayValue.values || []).map(fsVal) : 'integerValue' in v ? +v.integerValue
  : Object.values(v)[0];
async function familyDoc() {
  // 주석(// ...) 줄은 빼고 읽는다 — 예시 값이 진짜 값보다 먼저 잡히지 않게
  const cfg = (await readFile(new URL('../config.js', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  const apiKey = cfg.match(/apiKey:\s*'([^']+)'/)?.[1], project = cfg.match(/projectId:\s*'([^']+)'/)?.[1], email = cfg.match(/FAMILY_EMAIL\s*=\s*'([^']+)'/)?.[1];
  const auth = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: (process.env.FAMILY_PASSWORD || '').trim(), returnSecureToken: true }) }).then(r => r.json());
  if (!auth.idToken) throw new Error('가족 계정 로그인 실패: ' + (auth.error?.message || '') + ` (입력된 코드 길이 ${(process.env.FAMILY_PASSWORD || '').trim().length}자)`);
  const url = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/families/lions2027`;
  const headers = { Authorization: `Bearer ${auth.idToken}` };
  const doc = await fetch(url, { headers }).then(r => r.json());
  if (!doc.fields) throw new Error('가족 데이터 읽기 실패');
  const removeSub = id => fetch(`${url}?updateMask.fieldPaths=push.${id}`, { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}' });
  return { data: fsVal({ mapValue: { fields: doc.fields } }), removeSub };
}
const memberName = (fam, id) => fam?.members?.[id]?.name || id;
function pushMessages(games, fam, sent) {
  const today = kstDate(), yesterday = kstDate(-1), hour = new Date(Date.now() + 9 * 3600e3).getUTCHours();
  const key = a => `${a.date}|${a.opp}${a.dh > 1 ? '|' + a.dh : ''}`;
  const goers = a => Object.entries(fam.g?.[key(a)]?.attend || {}).filter(([, v]) => v).map(([m]) => m);
  const where = a => a.home ? `대구 vs ${a.opp}` : `${a.venue || ''} @ ${a.opp}`;
  const out = [];
  const inWeek = kstDate(7);
  const md = d => { const [, m, dd] = d.split('-').map(Number); return `${m}/${dd}(${'일월화수목금토'[new Date(d + 'T00:00:00Z').getUTCDay()]})`; };
  for (const a of games) {
    // 예매 알림: 직관 체크한 경기, 7일 전 아침(8~10시 실행) 한 번 — 예매는 7일 전 오전 11시 오픈
    if (a.date === inWeek && a.status === 'scheduled' && hour >= 8 && hour < 11 && !sent['tkt|' + key(a)]) {
      const go = goers(a);
      if (go.length) out.push({ id: 'tkt|' + key(a), kind: 'ticket', go, msg: {
        title: '🎟️ 오늘 오전 11시 예매 오픈!',
        body: `${md(a.date)} ${a.time || ''} ${where(a)} · 직관: ${go.map(m => memberName(fam, m)).join('·')}`.replace(/\s+/g, ' '),
        tag: 'tkt-' + a.date } });
    }
    // 경기 안내: 경기 당일 낮(11~17시) 실행 때 한 번
    if (a.date === today && a.status === 'scheduled' && hour >= 11 && hour < 18 && !sent['pre|' + key(a)]) {
      const sp = a.sp ? `선발 ${a.sp.our || '미정'} vs ${a.sp.their || '미정'}` : '';
      const go = goers(a);
      out.push({ id: 'pre|' + key(a), kind: 'pre', go, msg: { title: `⚾ 오늘 ${a.time || ''} ${where(a)}`.replace(/\s+/g, ' '), body: [sp, go.length ? `직관: ${go.map(m => memberName(fam, m)).join('·')}` : ''].filter(Boolean).join(' · '), tag: 'pre-' + a.date } });
    }
    // 경기 결과·우천취소: 오늘·어제 경기만 (처음 켰을 때 지난 경기가 쏟아지지 않게)
    if ((a.date === today || a.date === yesterday) && (a.status === 'final' || a.status === 'canceled') && !sent['res|' + key(a)]) {
      const go = goers(a);
      let title, body;
      if (a.status === 'canceled') { title = `☔ ${where(a)} 경기 취소`; body = a.reason || '우천취소'; }
      else {
        const r = a.our > a.their ? 'W' : a.our < a.their ? 'L' : 'D';
        title = { W: '🎉 삼성 승리!', L: '삼성 패배', D: '무승부' }[r] + ` ${a.our}:${a.their} ${a.opp}`;
        body = go.length ? `${go.map(m => memberName(fam, m)).join('·')} 직관 ${{ W: '승리 축하해요!', L: '다음엔 꼭 이겨요', D: '무승부였어요' }[r]}` : '눌러서 경기 기록 보기';
      }
      out.push({ id: 'res|' + key(a), kind: 'result', go, msg: { title, body, tag: 'res-' + a.date } });
    }
  }
  return out;
}
// 응원 선수 활약 알림: 오늘·어제 끝난 경기 박스스코어에서 ⭐ 고른 선수의 홈런·맹타·승리·세이브·홀드
async function favMessages(games, fam, sent) {
  const favs = {};
  for (const [m, f] of Object.entries(fam.fav || {})) for (const [pid, on] of Object.entries(f || {})) if (on) (favs[pid] ||= []).push(m);
  if (!Object.keys(favs).length) return [];
  const P = JSON.parse(await readFile(out('players.json'), 'utf8').catch(() => '{}'));
  const nameById = new Map([...(P.hitters || []), ...(P.pitchers || []), ...(P.others || [])].map(p => [p.id, p.name]));
  const days = [kstDate(), kstDate(-1)], msgs = [];
  for (const a of games.filter(g => days.includes(g.date) && g.status === 'final')) {
    const key = `${a.date}|${a.opp}${a.dh > 1 ? '|' + a.dh : ''}`;
    const box = JSON.parse(await readFile(out(`box/${a.date}-${a.dh || 1}.json`), 'utf8').catch(() => 'null'));
    if (!box) continue;
    const side = box.away?.id === TEAM_ID ? box.away : box.home;
    const score = `삼성 ${a.our}:${a.their} ${a.opp}`;
    for (const [pid, who] of Object.entries(favs)) {
      const name = nameById.get(pid), id = `fav|${key}|${pid}`;
      if (!name || sent[id]) continue;
      const h = side.hitters?.find(x => x.name === name), p = side.pitchers?.find(x => x.name === name);
      let title = '', body = '';
      if (h) {
        const hr = (h.pa || []).filter(v => /홈/.test(v)).length;
        title = hr ? `⭐ ${name} ${hr > 1 ? hr + '홈런' : '홈런'}!` : h.H >= 3 ? `⭐ ${name} ${h.H}안타 맹타!` : h.RBI >= 3 ? `⭐ ${name} ${h.RBI}타점!` : '';
        body = `${h.AB}타수 ${h.H}안타${hr ? ` ${hr}홈런` : ''} ${h.RBI}타점 · ${score}`;
      }
      if (!title && p) {
        const r = { 승: '승리투수', 세: '세이브', 홀: '홀드' }[p.res];
        if (r) { title = `⭐ ${name} ${r}!`; body = `${String(p.IP).replace(/ ?([12])\/3/, (m, n) => n === '1' ? '⅓' : '⅔')}이닝 ${p.ER}자책 ${p.SO}삼진 · ${score}`; }
      }
      if (title) msgs.push({ id, kind: 'fav', go: [], only: who, msg: { title, body, tag: 'fav-' + a.date + '-' + pid } });
    }
  }
  return msgs;
}
async function sendPush() {
  if (!process.env.FAMILY_PASSWORD && !process.env.PUSH_DRY) { console.log('push: FAMILY_PASSWORD 없음 — 알림 건너뜀'); return; }
  const res = JSON.parse(await readFile(out('results.json'), 'utf8').catch(() => '{}'));
  const sentFile = JSON.parse(await readFile(out('notified.json'), 'utf8').catch(() => '{}'));
  const sent = sentFile.sent || {};
  const { data: fam, removeSub } = process.env.PUSH_DRY ? { data: JSON.parse(process.env.PUSH_DRY), removeSub: async () => {} } : await familyDoc();
  const msgs = [...pushMessages(res.games || [], fam, sent), ...await favMessages(res.games || [], fam, sent)];
  const subs = Object.entries(fam.push || {});
  if (!msgs.length) { console.log('push: 보낼 알림 없음'); return; }
  if (!fam.pushKey?.pub || !subs.length) { console.log('push: 알림 받는 기기 없음'); return; }
  const webpush = (await import('web-push')).default;
  webpush.setVapidDetails('https://jart-academy.github.io/samsunglions-2027/', fam.pushKey.pub, fam.pushKey.priv);
  let n = 0;
  for (const m of msgs) {
    for (const [id, s] of subs) {
      if (s[m.kind] === false || (m.only && !m.only.includes(s.member))) continue;
      const msg = { ...m.msg, url: './' };
      if (m.go.includes(s.member) && m.kind === 'pre') msg.body = `${memberName(fam, s.member)}님 직관 가는 날! ` + msg.body;
      if (m.go.includes(s.member) && m.kind === 'ticket') msg.body = `${memberName(fam, s.member)}님, 예매 잊지 마세요! ` + msg.body;
      if (process.env.PUSH_DRY) { console.log('DRY', s.member, JSON.stringify(msg)); n++; continue; }
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 6 * 3600 }); n++; }
      catch (e) { if (e.statusCode === 404 || e.statusCode === 410) await removeSub(id); else console.error('push 실패', s.member, e.statusCode || e.message); }
    }
    sent[m.id] = nowIso();
  }
  if (!process.env.PUSH_DRY) await writeFile(out('notified.json'), JSON.stringify({ sent }, null, 1) + '\n');
  console.log(`push: 알림 ${msgs.length}건 · ${n}번 보냄`);
}

/* ---------------- 소식: 언론 기사(네이버 스포츠, 제목·링크만) + 구단 소식(삼성 라이온즈 공식 홈페이지) ---------------- */
const LIONS = 'https://www.samsunglions.com';
const unesc = t => String(t ?? '').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// 구단 소식 목록(라이온즈 소식) → 새 글만 본문 페이지에서 요약·대표 사진을 가져온다
async function clubNews(prev) {
  const get = async url => {
    for (let k = 0; k < 3; k++) {
      if (k) await new Promise(r => setTimeout(r, 2000));
      const html = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) }).then(r => r.ok ? r.text() : '').catch(() => '');
      if (html) return html;
    }
    return '';
  };
  const html = await get(`${LIONS}/intro/intro02.asp`);
  if (!html.includes('act=view')) throw new Error('구단 소식 목록을 읽지 못함');
  const out = new Map();
  for (const m of html.matchAll(/<tr( class="admin")?>\s*<td class="num"[^>]*>[\s\S]*?<\/td>\s*<td class="tit"><a href="\/intro\/intro02\.asp\?act=view&idx=(\d+)[^"]*">([\s\S]*?)<\/a>[\s\S]*?<td class="dat">(\d{4}-\d{2}-\d{2})<\/td>/g)) {
    const [, admin, idx, t, d] = m;
    if (!out.has(idx)) out.set(idx, { id: 'c' + idx, t: unesc(t), d, sum: '', url: `${LIONS}/intro/intro02.asp?act=view&idx=${idx}`, ...(admin ? { notice: 1 } : {}) });
  }
  const old = new Map((prev || []).map(x => [x.id, x]));
  const list = [...out.values()].sort((a, b) => b.d.localeCompare(a.d) || b.id.localeCompare(a.id)).slice(0, 30);
  for (const x of list) {
    const o = old.get(x.id);
    if (o && 'img' in o) { x.sum = o.sum; x.img = o.img; continue; }
    const v = await get(x.url);
    const con = v.match(/<div class="con" id="con">([\s\S]*?)<div class="mButton/)?.[1] || '';
    x.sum = unesc(con.replace(/<br\s*\/?>/gi, ' ')).slice(0, 160);
    x.img = con.match(/<img[^>]+src="(https?:\/\/[^"]+)"/)?.[1] || '';
  }
  return list;
}
const rssTag = (s, t) => s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1]?.replace(/^<!\[CDATA\[|\]\]>$/g, '') ?? '';
const kstStamp = d => { const k = new Date(d.getTime() + 9 * 3600e3).toISOString(); return `${k.slice(0, 4)}.${k.slice(5, 7)}.${k.slice(8, 10)} ${k.slice(11, 16)}`; };
// 언론 기사 1순위: 네이버 검색 API (GitHub 비밀값 NAVER_CLIENT_ID·NAVER_CLIENT_SECRET 이 있을 때)
// 네이버 뉴스(n.news.naver.com·스포츠) 링크가 있는 기사만 — 광고가 적은 네이버 화면으로 열린다
async function naverNews() {
  const id = process.env.NAVER_CLIENT_ID?.trim(), secret = process.env.NAVER_CLIENT_SECRET?.trim();
  if (!id || !secret) { console.log('news: 네이버 키 없음 — 빙 뉴스 사용'); return []; }
  const r = await fetch(`https://openapi.naver.com/v1/search/news.json?query=${encodeURIComponent('삼성 라이온즈')}&display=100&sort=date`,
    { headers: { 'X-Naver-Client-Id': id, 'X-Naver-Client-Secret': secret }, signal: AbortSignal.timeout(15000) });
  const j = await r.json();
  if (!r.ok) { console.log('news: 네이버 API 오류', r.status, j.errorCode || '', j.errorMessage || ''); return []; }
  const seen = new Set(), items = [];
  for (const a of j.items || []) {
    if (!/^https:\/\/(n\.news|m\.sports|sports\.news|news)\.naver\.com\//.test(a.link)) continue;
    const t = unesc(a.title), key = t.replace(/\s+/g, '').slice(0, 24);
    if (!t || seen.has(key)) continue;
    seen.add(key);
    const d = new Date(a.pubDate);
    let host = ''; try { host = new URL(a.originallink).hostname.replace(/^(www|m|news)\./, ''); } catch {}
    items.push({ id: 'n' + (a.link.match(/(\d{3})\/(\d{10})/)?.slice(1).join('-') || key), t, src: host, at: isNaN(d) ? '' : kstStamp(d), sum: unesc(a.description).slice(0, 220), img: '', url: a.link, naver: 1 });
    if (items.length >= 30) break;
  }
  return items;
}
// 언론 기사 2순위: 빙 뉴스 RSS — 원문 주소·요약·사진을 함께 준다
async function bingNews() {
  const q = encodeURIComponent('삼성 라이온즈');
  const xml = await fetch(`https://www.bing.com/news/search?q=${q}&format=rss&setmkt=ko-KR&setlang=ko&qft=sortbydate%3d%221%22`, { headers: UA, signal: AbortSignal.timeout(20000) }).then(r => r.text());
  const seen = new Set(), items = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1], link = unesc(rssTag(it, 'link'));
    let url = link; try { url = new URL(link).searchParams.get('url') || link; } catch {}
    const t = unesc(rssTag(it, 'title')), key = t.replace(/\s+/g, '').slice(0, 24);
    if (!t || seen.has(key) || !/라이온즈/.test(t + rssTag(it, 'description'))) continue;
    seen.add(key);
    const d = new Date(rssTag(it, 'pubDate'));
    let img = unesc(rssTag(it, 'News:Image'));
    if (img && !/^https?:/.test(img)) img = '';
    items.push({ id: 'b' + key, t, src: unesc(rssTag(it, 'News:Source')), at: isNaN(d) ? '' : kstStamp(d), ts: isNaN(d) ? 0 : d.getTime(),
      sum: unesc(rssTag(it, 'description')).slice(0, 220), img, url });
  }
  return items.sort((a, b) => b.ts - a.ts).slice(0, 30).map(({ ts, ...x }) => x);
}
// 미리보기 보강: 원문 페이지의 공유용 요약(og:description)·대표 사진(og:image). 처음 보는 기사만, 한 번에 6개씩
async function enrich(items, prev) {
  const old = new Map((prev || []).map(x => [x.id, x]));
  const meta = (html, p) => unesc(html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']*)["']`, 'i'))?.[1]
    || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${p}["']`, 'i'))?.[1] || '');
  const one = async x => {
    const o = old.get(x.id);
    if (o?.rich) return Object.assign(x, { sum: o.sum || x.sum, img: o.img || x.img, src: o.src || x.src, rich: 1 });
    if (!/^https?:\/\/(?!news\.google\.com)/.test(x.url)) return;
    try {
      const html = (await fetch(x.url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(8000) }).then(r => r.text())).slice(0, 200000);
      const d = meta(html, 'og:description') || meta(html, 'description'), im = meta(html, 'og:image');
      const press = meta(html, 'og:article:author') || meta(html, 'article:author') || meta(html, 'twitter:creator');
      if (x.naver && press) x.src = press.replace(/\s*\|.*$/, '').replace(/^네이버\s*/, '').slice(0, 20);
      if (d.length > (x.sum || '').length) x.sum = d.slice(0, 220);
      if (im && /^https?:/.test(im)) x.img = im;
      x.rich = 1;
    } catch {}
  };
  for (let k = 0; k < items.length; k += 6) await Promise.all(items.slice(k, k + 6).map(one));
  return items;
}
// 언론 기사 3순위: 구글 뉴스 RSS('삼성 라이온즈' 검색, 최신순). 제목·언론사·시간·링크만
async function googleNews() {
  const q = encodeURIComponent('"삼성 라이온즈" OR 삼성라이온즈 when:7d');
  const tag = rssTag, kst = kstStamp;
  const xml = await fetch(`https://news.google.com/rss/search?q=${q}&hl=ko&gl=KR&ceid=KR:ko`, { headers: UA, signal: AbortSignal.timeout(20000) }).then(r => r.text());
  const seen = new Set(), items = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1], src = unesc(tag(it, 'source'));
    let t = unesc(tag(it, 'title'));
    if (src && t.endsWith(' - ' + src)) t = t.slice(0, -(src.length + 3));
    const key = t.replace(/\s+/g, '').slice(0, 24);
    if (!t || seen.has(key)) continue;  // 같은 기사 여러 언론사 중복 제거
    seen.add(key);
    const d = new Date(tag(it, 'pubDate'));
    items.push({ id: unesc(tag(it, 'guid')).slice(-40) || key, t, src, at: isNaN(d) ? '' : kst(d), ts: isNaN(d) ? 0 : d.getTime(), url: unesc(tag(it, 'link')) });
  }
  if (!items.length) console.log('news: 기사 RSS 비어 있음', xml.slice(0, 120));
  return items.sort((a, b) => b.ts - a.ts).slice(0, 30).map(({ ts, ...x }) => x);
}
// 기사마다 네이버 모바일 뉴스 검색 맨 위 결과의 네이버뉴스 주소를 찾아 둔다(링크만 저장, 본문은 저장 안 함).
// 앱의 '네이버에서 보기'가 검색 화면 대신 기사로 바로 열린다. 못 찾으면 앱은 검색 화면으로 연다.
async function naverLinks(items, prev) {
  const old = new Map((prev || []).map(x => [x.id, x]));
  const MUA = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36', 'Accept-Language': 'ko-KR,ko;q=0.9' };
  let tried = 0, found = 0, err = '';
  const one = async x => {
    if (x.naver) return;
    const o = old.get(x.id);
    if (o && 'nv' in o) { x.nv = o.nv; return; }
    tried++;
    try {
      const q = encodeURIComponent(`"${x.t.slice(0, 40)}"`);
      const r = await fetch(`https://m.search.naver.com/search.naver?where=m_news&sm=mtb_jum&query=${q}`, { headers: MUA, signal: AbortSignal.timeout(8000) });
      if (!r.ok) { err = 'HTTP ' + r.status; return; }
      const html = await r.text();
      const m = html.match(/https?:\/\/(?:n\.news\.naver\.com\/(?:mnews\/)?article\/\d+\/\d+|m\.sports\.naver\.com\/[a-z]+\/article\/\d+\/\d+|m\.entertain\.naver\.com\/article\/\d+\/\d+)/);
      x.nv = m ? m[0] : '';
      if (m) found++;
    } catch (e) { err = e.message; }
  };
  for (let k = 0; k < items.length; k += 4) await Promise.all(items.slice(k, k + 4).map(one));
  console.log(`news: 네이버 링크 새로 ${tried}개 찾기 → ${found}개 찾음${err ? ' (오류: ' + err + ')' : ''}`);
  return items;
}
async function mediaNews(prev) {
  let list = await naverNews().catch(e => { console.log('news: 네이버 실패', e.message); return []; });
  if (list.length) console.log(`news: 네이버 기사 ${list.length}개`);
  if (list.length < 5) { list = await bingNews().catch(e => { console.log('news: 빙 실패', e.message); return []; }); console.log(`news: 빙 기사 ${list.length}개`); }
  if (list.length < 5) list = await googleNews().catch(e => { console.log('news: 구글 실패', e.message); return []; });
  await enrich(list, prev);
  await naverLinks(list, prev);
  // 네이버에서 못 찾은 기사(작은 언론사 등)는 목록에서 뺀다. 다 빠지면 그대로 둔다.
  const onNaver = list.filter(x => x.nv !== '');
  if (onNaver.length) { console.log(`news: 네이버에 없는 기사 ${list.length - onNaver.length}개 뺌`); list = onNaver; }
  console.log(`news: 요약 ${list.filter(x => x.sum).length}개 · 사진 ${list.filter(x => x.img).length}개`);
  return list;
}
async function updateNews() {
  const prev = JSON.parse(await readFile(out('news.json'), 'utf8').catch(() => '{}'));
  const [club, media] = await Promise.all([clubNews(prev.club).catch(e => { console.log('news: 구단 소식 실패', e.message); return []; }),
    mediaNews(prev.media).catch(e => { console.log('news: 기사 실패', e.message); return []; })]);
  if (!club.length && !media.length) throw new Error('소식이 비어 있음');
  const data = { updatedAt: nowIso(), club: club.length ? club : prev.club || [], media: media.length ? media : prev.media || [] };
  await save('news.json', data, ['club', 'media']);
  console.log(`news: 기사 ${media.length}개${club.length ? `, 구단 소식 ${club.length}개` : ''}`);
}

// 실행할 때마다 data/status.json 에 작업별 성공·실패를 남긴다.
// 앱은 이걸 보고 업데이트가 멈췄는지 알려 주고, 매일 커밋이 생겨 GitHub 예약 실행도 꺼지지 않는다.
let failed = 0;
const jobs = { results: updateResults, standings: updateStandings, players: updatePlayers, box: updateBoxScores, news: updateNews, push: sendPush };
const status = JSON.parse(await readFile(out('status.json'), 'utf8').catch(() => '{}'));
status.jobs ||= {};
async function run(name) {
  const j = status.jobs[name] ||= {};
  try { await jobs[name](); j.ok = true; j.lastOk = nowIso(); delete j.error; }
  catch (e) { failed++; j.ok = false; j.error = String(e.message).slice(0, 200); console.error(name, 'failed:', e.message); }
}
// 서로 독립인 작업은 동시에. 박스스코어는 results.json 을, 알림은 모든 데이터를 읽으므로 그 뒤에 실행한다.
await Promise.all([run('results').then(() => run('box')), run('standings'), run('players'), run('news')]);
await run('push');
status.checkedAt = nowIso();
await writeFile(out('status.json'), JSON.stringify(status, null, 1) + '\n');
process.exit(failed === Object.keys(jobs).length ? 1 : 0);
