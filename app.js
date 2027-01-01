import { SEASON, ALLSTAR_BREAK, AWAY_VENUE } from './schedule.js';
import { FIREBASE_CONFIG } from './config.js';
import { buildGames, record } from './games.js';
import { Store } from './store.js';
import { recapData, drawRecap } from './recap.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// 달력에 보이는 달: 기본 3~8월 + 경기가 잡힌 다른 달(9·10월 편성, 포스트시즌, 2월 시범경기 등)
const BASE_MONTHS = [3, 4, 5, 6, 7, 8];
function months() {
  const set = new Set(BASE_MONTHS);
  for (const g of [...(S.games || []), ...extraGames()]) if (g.date?.startsWith(SEASON + '-')) set.add(+g.date.slice(5, 7));
  return [...set].sort((a, b) => a - b);
}
const monthSeq = () => [...months(), 0];  // 0 = 미편성
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const RES_TXT = { W: '승', L: '패', D: '무' };
const TEAM_LOGO = { KIA: 'kia.svg', LG: 'lg.svg', 두산: 'doosan.svg', SSG: 'ssg.svg', NC: 'nc.svg', 롯데: 'lotte.svg', 한화: 'hanwha.svg', KT: 'kt.svg', 키움: 'kiwoom.png' };
const logoOf = (opp, cls = 'tlogo') => TEAM_LOGO[opp] ? `<img class="${cls}" src="icons/teams/${TEAM_LOGO[opp]}" alt="" loading="lazy">` : '';

const S = {
  tab: new URLSearchParams(location.search).get('tab') || localStorage.getItem('lions2027:tab') || 'schedule',
  me: localStorage.getItem('lions2027:me'),
  month: null,
  auto: null, standings: null, players: null, box: {}, boxTab: null, pTab: 'hit', pSort: null,
  games: [],
  statFilter: 'all',
};

function todayStr() {
  const d = new Date(Date.now() + 9 * 3600e3); // KST
  return d.toISOString().slice(0, 10);
}
const fmtDate = (d, withDow = true) => {
  if (!d) return '날짜 미정';
  const [, m, dd] = d.split('-').map(Number);
  const w = new Date(d + 'T00:00:00').getDay();
  return `${m}/${dd}${withDow ? ` (${DOW[w]})` : ''}`;
};
const daysUntil = d => Math.round((new Date(d + 'T00:00:00') - new Date(todayStr() + 'T00:00:00')) / 864e5);

/* ---------------- 앱 설치 ---------------- */
let installPrompt = null;
// 마스코트 이미지(블레오 패밀리, 구단 공식 배포 이미지)가 icons/mascot/ 에 있어요. false 로 바꾸면 마스코트 기능이 통째로 꺼져요.
const MASCOT_FILES = true;
const prefs = JSON.parse(localStorage.getItem('lions2027:prefs') || '{}');
const savePrefs = () => localStorage.setItem('lions2027:prefs', JSON.stringify(prefs));
function applyTheme() {
  const t = prefs.theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
  document.documentElement.dataset.mascot = MASCOT_FILES && prefs.mascot !== false ? 'on' : 'off';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'dark' ? '#003a74' : '#005aa5');
}
applyTheme();
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function inAppBrowser() {
  const ua = navigator.userAgent;
  if (/KAKAOTALK/i.test(ua)) return '카카오톡';
  if (/NAVER\(inapp|; NAVER/i.test(ua)) return '네이버 앱';
  if (/Instagram/i.test(ua)) return '인스타그램';
  if (/FBAN|FBAV/i.test(ua)) return '페이스북';
  if (/\bLine\//i.test(ua)) return '라인';
  if (/DaumApps/i.test(ua)) return '다음 앱';
  if (/; wv\)/.test(ua) && /Android/.test(ua)) return '앱';
  if (/Whale\//i.test(ua) && /Android/i.test(ua)) return '웨일';
  return null;
}
const needsChrome = () => {
  const ua = navigator.userAgent;
  return /Android/i.test(ua) && (!!inAppBrowser() || !/Chrome\//.test(ua) || /SamsungBrowser|Whale|EdgA|OPR|Firefox/i.test(ua));
};
const needsSafari = () => isIOS() && (!!inAppBrowser() || /CriOS|FxiOS|EdgiOS|NAVER|KAKAOTALK/i.test(navigator.userAgent));
function openExternally() {
  const u = new URL(location.href);
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) {
    location.href = `intent://${u.host}${u.pathname}${u.search}${u.hash}#Intent;scheme=${u.protocol.replace(':', '')};package=com.android.chrome;end`;
  } else if (/KAKAOTALK/i.test(ua)) {
    location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(u.href);
    // 넘어가지 않으면(카톡 버전에 따라) 직접 여는 방법 안내
    setTimeout(() => { if (!document.hidden) alert('사파리로 넘어가지 않으면:\n오른쪽 아래 ··· (또는 공유) 버튼 → "다른 브라우저로 열기" 또는 "Safari로 열기"를 눌러 주세요.'); }, 1500);
  } else {
    alert('오른쪽 아래(또는 위)의 공유·더보기 버튼 → "Safari로 열기"(또는 "기본 브라우저로 열기")를 눌러 주세요.');
  }
}
// 설치 단계: 카카오톡 등 앱 안 브라우저 → 크롬/사파리로 열기 → 앱으로 설치하기/홈 화면에 추가
const isAndroid = () => /Android/i.test(navigator.userAgent);
function installMode() {
  if (isStandalone()) return null;
  if (installPrompt) return 'install';
  if (needsChrome()) return 'chrome';
  if (needsSafari()) return 'safari';
  if (isIOS()) return 'ios';
  if (isAndroid()) return 'android';  // 크롬인데 설치 창이 아직 안 뜬 경우: 메뉴로 설치하는 방법 안내
  return null;
}
const OPEN_BTN = { chrome: '<button class="btn" data-action="open-ext">크롬에서 열기</button>', safari: '<button class="btn" data-action="open-ext">사파리에서 열기</button>' };
const INSTALL_BTN = { install: '<button class="btn" data-action="install">앱으로 설치하기</button>',
  android: '<button class="btn" data-action="guide-android">앱으로 설치하기</button>', ios: '<button class="btn" data-action="guide-ios">홈 화면에 추가</button>' };
function installBanner() {
  const mode = installMode();
  // 앱 안 브라우저(카카오톡 등)에서는 닫아 둔 적이 있어도 항상 보여 준다 (거기서는 설치가 안 되니까)
  const inApp = mode === 'chrome' || mode === 'safari';
  if (!mode || (prefs.installHidden && !inApp)) return '';
  const where = inAppBrowser() || '이 브라우저';
  const title = inApp ? `${mode === 'chrome' ? '크롬' : '사파리'}에서 열어 주세요` : '직관 노트를 앱으로 설치하세요';
  const sub = inApp ? `${esc(where)} 안에서는 앱 설치가 안 돼요. ${mode === 'chrome' ? '크롬' : '사파리'}에서 열면 <b>${mode === 'chrome' ? '앱으로 설치하기' : '홈 화면에 추가'}</b>를 할 수 있어요`
    : { install: '홈 화면에서 바로 열리고, 주소창 없이 앱처럼 써요', android: '홈 화면에서 바로 열리고, 주소창 없이 앱처럼 써요',
        ios: '홈 화면에서 바로 열리고, 알림도 받을 수 있어요' }[mode];
  return `<section class="card install-cta${inApp ? ' in-app' : ''}">
    <span class="install-emoji" aria-hidden="true">${inApp ? '🧭' : '📲'}</span>
    <span class="install-text"><b>${title}</b><span class="muted small">${sub}</span></span>
    ${OPEN_BTN[mode] || INSTALL_BTN[mode] || ''}
    ${inApp ? '' : '<button class="x-btn" data-action="install-hide" aria-label="닫기" title="다시 보지 않기">✕</button>'}
  </section>`;
}
function installCardBody() {
  if (isStandalone()) return '<p class="small muted">✅ 지금 앱으로 실행 중이에요. 이미 설치되어 있어요.</p>';
  const mode = installMode();
  if (mode === 'install') return `<p class="small muted">이 기기에 직관 노트를 앱으로 설치할 수 있어요.</p>${INSTALL_BTN.install}`;
  if (mode === 'chrome') return `<p class="small muted">앱 설치는 <b>크롬</b>에서 할 수 있어요.</p>${OPEN_BTN.chrome}`;
  if (mode === 'safari') return `<p class="small muted">아이폰은 <b>사파리</b>에서 홈 화면에 추가할 수 있어요.</p>${OPEN_BTN.safari}`;
  if (mode === 'ios') return `<p class="small muted">사파리 공유 버튼 <b>⬆︎</b>(iOS 26은 <b>···</b> → 공유) → 목록을 위로 올려 <b>홈 화면에 추가</b> → <b>추가</b></p>${INSTALL_BTN.ios}`;
  if (mode === 'android') return `<p class="small muted">크롬 메뉴(⋮) → <b>앱 설치</b> 또는 <b>홈 화면에 추가</b></p>${INSTALL_BTN.android}`;
  return `<p class="small muted">설치 버튼이 안 보이면:<br>
    · 이미 설치되어 있을 수 있어요. 홈 화면이나 앱 목록에서 <b>라이온즈 직관</b>을 찾아 보세요.<br>
    · 안드로이드 크롬: 메뉴(⋮) → <b>앱 설치</b> 또는 <b>홈 화면에 추가</b> → <b>설치</b><br>
    · 윈도우 크롬·엣지: 주소창 오른쪽의 <b>설치</b> 아이콘</p>`;
}
// 설치 방법 안내 (아이폰 사파리는 버튼으로 바로 설치할 수 없어서 순서를 보여 준다)
function installGuide(kind) {
  document.querySelector('.guide-wrap')?.remove();
  const steps = kind === 'ios'
    ? [['⬆︎', '사파리 아래쪽 <b>공유 ⬆︎</b> 버튼을 눌러요<br><span class="muted">공유 버튼이 없으면(iOS 26) 오른쪽 아래 <b>···</b> → <b>공유</b></span>'],
       ['👆', '나온 목록을 <b>위로 끝까지</b> 올려요<br><span class="muted">위쪽 아이콘 줄이 아니라 아래 글자 목록이에요. 줄에 <b>더 보기</b>가 있으면 눌러요</span>'],
       ['➕', '<b>홈 화면에 추가</b>를 눌러요<br><span class="muted">그래도 없으면 목록 맨 아래 <b>작업 편집…</b>에서 홈 화면에 추가 옆 ➕</span>'],
       ['✅', '오른쪽 위 <b>추가</b>를 누르면 끝!']]
    : [['⋮', '오른쪽 위 <b>메뉴(⋮)</b>를 눌러요'], ['📲', '<b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 눌러요'], ['✅', '<b>설치</b>를 누르면 끝!']];
  const el = document.createElement('div');
  el.className = 'sheet-wrap guide-wrap';
  el.innerHTML = `<div class="sheet guide-sheet" role="dialog" aria-label="설치 방법"><div class="grab"></div>
    <div class="guide-head">${mImg('sd3', 'guide-m')}<h3 class="sheet-title">${kind === 'ios' ? '홈 화면에 추가하기' : '앱으로 설치하기'}</h3></div>
    <ol class="guide">${steps.map(([i, s]) => `<li><span class="g-ic">${i}</span><span>${s}</span></li>`).join('')}</ol>
    ${kind === 'ios' ? '<p class="small muted">⚠️ 꼭 <b>사파리</b>에서 해야 해요. 카카오톡 안에서 열었다면 먼저 오른쪽 아래 <b>···</b> → <b>다른 브라우저로 열기</b>(Safari)를 눌러요.</p>' : ''}
    ${kind === 'android' ? '<p class="small muted">이미 설치했다면 홈 화면이나 앱 목록에서 <b>라이온즈 직관</b>을 찾아 열어 주세요.</p>' : '<p class="small muted">홈 화면에 생긴 <b>라이온즈 직관</b> 아이콘으로 열면 알림도 받을 수 있어요.</p>'}
    <button class="btn" data-guide-close>알겠어요</button></div>`;
  el.addEventListener('click', e => { if (e.target === el || e.target.closest('[data-guide-close]')) el.remove(); });
  document.body.appendChild(el);
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; render(); });
window.addEventListener('appinstalled', () => { installPrompt = null; toast('설치 완료! 홈 화면에서 열어 보세요'); render(); });

const store = new Store(() => {
  if (store.pendingInvite && store.status === 'synced') {
    if (store.data.invite !== store.pendingInvite) store.patch({ invite: store.pendingInvite }).catch(() => {});
    store.pendingInvite = null;
  }
  claimOwner();
  recompute(); render();
});

function recompute() {
  S.games = buildGames(S.auto, store.data);
  const ord = memberIds();
  for (const g of S.games) g.attend.sort((a, b) => ord.indexOf(a) - ord.indexOf(b));
}

async function loadJSON(path) {
  try {
    const r = await fetch(`${path}?t=${Date.now()}`, { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
async function loadAuto() {
  const [a, s, p, u, n] = await Promise.all(['results', 'standings', 'players', 'status', 'news'].map(f => loadJSON(`data/${f}.json`)));
  S.auto = a; S.standings = s; S.players = p; S.upd = u; S.news = n; S.autoLoaded = true;
  recompute(); render();
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 1800);
}

/* ---------------- 공통 렌더 ---------------- */
function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  $('#meBtn').innerHTML = S.me && memberIds().includes(S.me) ? `${esc(nameOf(S.me))} ▾` : '누구세요? ▾';
  $('#syncBar').textContent = syncText();
  const stale = staleText();
  $('#syncBar').classList.toggle('warn', !!stale);
  if (stale) $('#syncBar').textContent = '⚠️ ' + stale;
  if (store.status === 'login') return renderLogin();
  if (store.status === 'connecting' && !store.data.members) return $('#view').innerHTML = `<div class="card"><div class="empty">${mEmpty('sd3')}기록을 불러오는 중이에요…</div></div>`;
  // 명단이 비었으면 바로 이름 등록 (데이터가 늦게 와서 명단이 생기면 원래 화면으로)
  if (S.autoJoin && members().length) { S.autoJoin = false; if (S.joining === 'new' && !S.joinName) S.joining = null; }
  if (!S.me || !memberIds().includes(S.me)) { if (!members().length) { S.joining = 'new'; S.autoJoin = true; } else if (!S.joining) return renderWho(); }
  if (S.joining) return renderJoin();
  (({ schedule: renderSchedule, stats: renderStats, players: renderPlayers, standings: renderStandings, news: renderNews, settings: renderSettings })[S.tab] || renderSchedule)();
  if (S.openKey) renderSheet();
  else if (S.openPlayer) renderPlayerSheet();
  else if (S.openNews) renderNewsSheet();
  checkCelebrate();
}

// ── 승리 축하(블레오) / 패배 위로(핑크레오): 어제·오늘 경기는 기기마다 한 번 자동으로 ──
function checkCelebrate() {
  if (!mascotOn() || !S.autoLoaded || document.querySelector('.party') || !S.me) return;
  const t = todayStr(), y = new Date(Date.now() + 9 * 3600e3 - 864e5).toISOString().slice(0, 10);
  const seen = JSON.parse(localStorage.getItem('lions2027:celebrated') || '[]');
  const mark = k => localStorage.setItem('lions2027:celebrated', JSON.stringify([...seen, k].slice(-40)));
  const g = [...S.games].reverse().find(x => (['W', 'L', 'D'].includes(x.result) || x.status === 'canceled') && (x.date === t || x.date === y));
  if (g && !seen.includes(g.key)) { mark(g.key); return celebrate(g); }
  // 직관 가는 날: 오늘 경기에 내가 직관 체크했으면 경기 전 한 번 응원
  const c = S.games.find(x => x.date === t && !x.result && x.status !== 'canceled' && x.attend.includes(S.me));
  if (c && !seen.includes('cheer|' + c.key)) { mark('cheer|' + c.key); return cheer(c); }
}
function cheer(g) {
  document.querySelector('.party')?.remove();
  const others = g.attend.filter(m => m !== S.me).map(nameOf);
  const shouts = ['삼성!', '라이온즈!', '파이팅!', '⚾', '최강 삼성!', '안타!', '홈런!', '✦'];
  const bits = Array.from({ length: 18 }, (_, i) => `<em style="left:${(i * 37 + 5) % 92}%;animation-delay:${(i % 9) * 0.35}s;animation-duration:${3.2 + (i % 4) * 0.5}s;font-size:${13 + (i % 3) * 4}px;--x:${((i * 23) % 40) - 20}px">${shouts[i % shouts.length]}</em>`).join('');
  const el = document.createElement('div');
  el.className = 'party cheer'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '직관 가는 날 응원');
  el.innerHTML = `<div class="confetti" aria-hidden="true">${bits}</div>
    <div class="party-card">
      <div class="burst" aria-hidden="true"></div>
      <div class="cheer-m"><img class="party-m" src="icons/mascot/tuk.webp" alt="블레오"><span class="flag" aria-hidden="true">LIONS</span></div>
      <div class="party-win">직관 가는 날!</div>
      <div class="party-score num"><span>${g.home ? 'vs' : '@'} ${esc(g.opp)}${g.time ? ' · ' + esc(g.time) : ''}${g.venue ? ' · ' + esc(g.venue) : ''}</span></div>
      <p>${others.length ? `${esc(nameOf(S.me))}·${esc(others.join('·'))} 함께 가요!` : `${esc(nameOf(S.me))}님, 오늘 응원 부탁해요!`}</p>
      <p class="sub">블레오: 목 터져라 같이 응원해요! 📣</p>
      <small>눌러서 닫기</small>
    </div>`;
  el.onclick = () => { el.classList.add('bye'); setTimeout(() => el.remove(), 300); };
  document.body.appendChild(el);
  navigator.vibrate?.([40, 60, 40, 60, 40]);
  setTimeout(() => el.isConnected && el.onclick(), 7000);
}
function celebrate(g) {
  document.querySelector('.party')?.remove();
  const rain = g.status === 'canceled', win = !rain && g.result === 'W', draw = !rain && g.result === 'D';
  const names = g.attend.map(nameOf).join('·');
  const msg = rain ? (names ? `${names}, 다음 직관을 기약해요` : '비 때문에 오늘은 쉬어요')
    : win ? (names ? names + ' 직관 승리!' : '오늘도 라이온즈 최고!')
    : draw ? (names ? `${names}, 끝까지 함께해서 고마워요` : '끝까지 팽팽했던 승부!')
    : (names ? `${names}, 오늘도 응원 고마워요` : '다음 경기에서 꼭 이겨요!');
  const colors = ['#d2d4d7', '#3a8ee0', '#ffffff', '#5f90bb', '#0066b3'];
  const bits = rain
    ? Array.from({ length: 60 }, (_, i) => `<u style="left:${(i * 31 + 3) % 100}%;animation-delay:${(i % 15) * 0.07}s;animation-duration:${0.55 + (i % 5) * 0.08}s;height:${14 + (i % 4) * 6}px"></u>`).join('')
    : win || draw
    ? Array.from({ length: draw ? 24 : 46 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${colors[i % 5]};animation-delay:${(i % 12) * 0.09}s;animation-duration:${2.2 + (i % 7) * 0.25}s;--r:${(i % 2 ? 1 : -1) * (180 + i * 17)}deg;--x:${((i * 53) % 80) - 40}px"></i>`).join('')
    : Array.from({ length: 16 }, (_, i) => `<b style="left:${(i * 41 + 7) % 96}%;animation-delay:${(i % 8) * 0.45}s;animation-duration:${4 + (i % 5) * 0.6}s;font-size:${14 + (i % 4) * 5}px;--x:${((i * 29) % 40) - 20}px">${i % 3 ? '♥' : '✦'}</b>`).join('');
  const el = document.createElement('div');
  el.className = 'party' + (rain ? ' rain' : win ? '' : draw ? ' draw' : ' lose'); el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', rain ? '우천취소' : win ? '삼성 승리 축하' : draw ? '무승부' : '핑크레오의 위로');
  el.innerHTML = `<div class="confetti" aria-hidden="true">${bits}</div>
    <div class="party-card">
      <div class="burst" aria-hidden="true"></div>
      ${rain ? umbDong('party-m') : draw ? `<div class="duo"><img class="party-m tuk" src="icons/mascot/sd1.webp" alt="라온"><img class="party-m dong" src="icons/mascot/sd2.webp" alt="핑크레오"></div>`
        : `<img class="party-m" src="icons/mascot/${win ? 'a2' : 'sd4'}.webp" alt="${win ? '블레오' : '핑크레오'}">`}
      <div class="party-win">${rain ? '우천취소' : win ? 'WIN!' : draw ? 'DRAW' : '괜찮아요!'}</div>
      <div class="party-score num">${rain ? `<span>${esc(g.opp)}전 · ${esc(g.auto?.reason || '우천')}</span>` : `${g.our != null ? `${g.our} : ${g.their}` : ''} <span>${esc(g.opp)}전</span>`}</div>
      <p>${esc(msg)}</p>
      ${win ? '' : `<p class="sub">${rain ? '핑크레오: 비 그치면 다시 만나요! ☂' : draw ? '라온·핑크레오: 비긴 만큼 다음엔 꼭 이겨요!' : '핑크레오가 꼭 안아줄게요. 다음엔 이길 거예요!'}</p>`}
      <small>눌러서 닫기</small>
    </div>`;
  el.onclick = () => { el.classList.add('bye'); setTimeout(() => el.remove(), 300); };
  document.body.appendChild(el);
  if (win && !rain) navigator.vibrate?.([60, 40, 60]);
  setTimeout(() => el.isConnected && el.onclick(), win ? 6000 : 7000);
}

// 자동 업데이트가 멈췄는지: 하루 세 번 도니까 30시간 넘게 성공이 없으면 알린다
const STALE_H = 30;
const JOB_NAME = { results: '경기 결과', standings: '순위', players: '선수 기록', box: '박스스코어', push: '알림 보내기', news: '뉴스' };
const hoursSince = t => t ? (Date.now() - new Date(t)) / 36e5 : Infinity;
const hm = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const shortTime = t => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function staleText() {
  const u = S.upd;
  if (!u) return '';
  const h = hoursSince(u.checkedAt);
  if (h > STALE_H) return `자동 업데이트가 ${h > 48 ? Math.floor(h / 24) + '일' : Math.floor(h) + '시간'}째 멈춰 있어요`;
  const bad = Object.entries(u.jobs || {}).filter(([, j]) => !j.ok && hoursSince(j.lastOk) > STALE_H).map(([k]) => JOB_NAME[k] || k);
  return bad.length ? `${bad.join('·')} 업데이트가 안 되고 있어요` : '';
}
function syncText() {
  const st = store.status;
  const at = S.upd?.checkedAt || S.auto?.updatedAt;
  const up = at ? ` · KBO ${hm(at)}` : '';
  if (st === 'local') return '📱 이 기기에만 저장 중' + up;
  if (st === 'synced') return '☁️ 그룹 공유 중' + up;
  if (st === 'offline') return '📴 오프라인 — 연결되면 자동 동기화' + up;
  if (st === 'connecting') return '연결 중…';
  if (st === 'login') return '로그인이 필요해요';
  return '⚠️ 동기화 오류 (' + st.replace('error:', '') + ')';
}

// 가족 명단: 가족 공유 데이터의 members. 미리 정한 사람 없이, 각자 들어오면서 이름을 등록한다
// MV(명단 버전)가 다르면 예전 명단은 없는 것으로 보고, 첫 사람이 등록할 때 예전 명단·직관 체크를 지운다
const PALETTE = 8, MV = 2;
function members() {
  const m = store.data.members;
  if (store.data.membersV !== MV || !m) return [];
  return Object.entries(m).map(([id, x]) => ({ id, ...x })).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.at).localeCompare(String(b.at)));
}
const memberIds = () => members().map(x => x.id);
// 방장: 처음 이름을 등록한 사람. 권한은 그 사람이 쓰는 기기(pushId)에만 묶인다
const ownerOf = () => store.data.owner?.member;
const isOwner = () => store.mode === 'local' || !store.data.owner || store.data.owner.device === pushId();
const canEdit = id => isOwner() || id === S.me;
// 예전에 만든 그룹(방장 없음): 1번 멤버가 자기 기기에서 열면 그 기기가 방장 기기가 된다
// 방장을 넘겨받은 사람(기기 미정)은 그 사람이 처음 여는 기기가 방장 기기가 된다
function claimOwner() {
  if (store.mode === 'local' || store.status !== 'synced' || !S.me) return;
  const o = store.data.owner;
  if (o ? (!o.device && o.member === S.me) : members()[0]?.id === S.me) store.patch({ owner: { member: S.me, device: pushId() } }).catch(() => {});
}
async function passOwner(to) {
  if (!isOwner() || store.mode === 'local') return;
  const self = to === S.me;
  if (!confirm(self ? '방장 권한을 내 다른 기기로 옮길까요?\n새 기기에서 앱을 열고 내 이름을 고르면 그 기기가 방장 기기가 돼요.\n(이 기기에서는 방장 기능이 사라져요)'
    : `${nameOf(to)}님에게 방장을 넘길까요?\n${nameOf(to)}님이 앱을 열면 그 기기가 방장 기기가 돼요.`)) return;
  await save({ owner: { member: to, device: null } }, self ? '새 기기에서 앱을 열어 주세요' : `${nameOf(to)}님에게 방장을 넘겼어요`);
  S.passOwner = false; render();
}
const nameOf = id => members().find(x => x.id === id)?.name ?? id ?? '';
const mc = m => 'm' + (members().find(x => x.id === m)?.color ?? 0);
const av = (m, cls = 'av') => `<span class="${cls} ${mc(m)}">${esc([...nameOf(m)][0] || '?')}</span>`;
const dotsOf = list => list.map(a => `<i class="dot ${mc(a)}"></i>`).join('');

/* ---------------- 처음: 사용자 선택 ---------------- */
const whoGrid = () => `<div class="who">${members().map(x => `<button data-me="${esc(x.id)}" class="${S.me === x.id ? 'on' : ''}">${av(x.id)}${esc(x.name)}</button>`).join('')}<button class="new" data-join="new"><span class="av">+</span>새로 참여</button></div>`;
// 새로 참여하기 / 이름·색 수정 (S.joining = 'new' 또는 사람 id)
// ── 마스코트 (블레오 패밀리: 블레오·핑크레오·라온·레니, 구단 공식 배포 이미지) ──
const MASCOT = { tuk: '블레오', dong: '핑크레오' };
const POSES = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'sd1', 'sd2', 'sd3', 'sd4'];
const mascotOn = () => MASCOT_FILES && prefs.mascot !== false;
const mImg = (k, cls = '', alt = '') => mascotOn() ? `<img class="mascot ${cls}" src="icons/mascot/${k}.webp" alt="${alt}" aria-hidden="${alt ? 'false' : 'true'}" loading="lazy" decoding="async">` : '';
// 홈 카드에는 카드 안에 쏙 들어가는 포즈만 (옆으로 넓은 a3·a4·a5·a6 제외)
const HERO_POSES = ['a1', 'a2', 'a7', 'a8', 'sd1', 'sd2', 'sd3', 'sd4'];
// 앱을 열 때마다(새로고침 포함) 새 포즈. 쓰는 동안은 그대로, 직전 포즈와는 겹치지 않게
const OPEN_POSE = (() => {
  const last = localStorage.getItem('lions2027:lastPose');
  const pool = HERO_POSES.filter(k => k !== last);
  const k = pool[Math.floor(Math.random() * pool.length)];
  localStorage.setItem('lions2027:lastPose', k);
  return k;
})();
const dayPose = () => OPEN_POSE;
const mPair = () => mascotOn() ? `<div class="mpair">${mImg('tuk', '', '블레오')}${mImg('dong', '', '핑크레오')}</div>` : '';
const mEmpty = (pose = 'sd3') => mascotOn() ? `<img class="mascot empty-m" src="icons/mascot/${pose}.webp" alt="" aria-hidden="true" loading="lazy"><br>` : '';
const UMBRELLA = `<svg class="umb" viewBox="0 -58 100 192.8" aria-hidden="true"><g transform="translate(32 40) rotate(10)"><g class="umb-top" transform="translate(0 -84)">
  <path d="M0 -6 V86" stroke="#00214a" stroke-width="5" stroke-linecap="round"/><path d="M0 -6 V86" stroke="#5f90bb" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M-54 0 C-52 -30 -28 -46 0 -46 C28 -46 52 -30 54 0 C48 -5 41 -5 36 0 C30 -5 23 -5 18 0 C12 -5 6 -5 0 0 C-6 -5 -12 -5 -18 0 C-23 -5 -30 -5 -36 0 C-41 -5 -48 -5 -54 0 Z" fill="#0066b3" stroke="#00214a" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M0 -46 C-10 -36 -17 -18 -18 0 C-12 -5 -6 -5 0 0 C6 -5 12 -5 18 0 C17 -18 10 -36 0 -46 Z" fill="#f5f9fe" stroke="#00214a" stroke-width="2" stroke-linejoin="round"/>
  <path d="M0 -46 C-28 -46 -52 -30 -54 0 C-48 -5 -41 -5 -36 0 C-35 -20 -22 -38 0 -46Z" fill="#3a8ee0" opacity=".6"/>
  <circle cx="0" cy="-48" r="3.2" fill="#d2d4d7" stroke="#00214a" stroke-width="1.8"/></g></g></svg>`;
// 우산 쓴 핑크레오 (우산은 직접 그린 SVG, 글러브 낀 두 손에 손잡이를 맞춤)
const umbDong = (cls = '') => `<span class="umb-dong ${cls}">${UMBRELLA}<img src="icons/mascot/sd2.webp" alt="우산 쓴 핑크레오"></span>`;
const RES_LINE = { W: ['a2', '블레오', '이겼다! 오늘도 라이온즈 최고! (눌러서 축하 다시 보기)'], L: ['sd4', '핑크레오', '괜찮아요, 다음 경기에서 이겨요! (눌러서 위로받기)'], D: ['sd1', '라온·핑크레오', '끝까지 팽팽했던 승부! (눌러서 다시 보기)'] };

function renderJoin() {
  const id = S.joining, me = id !== 'new' ? members().find(x => x.id === id) : null;
  const used = members().filter(x => x.id !== id).map(x => x.color);
  S.joinColor ??= me ? me.color : [...Array(PALETTE).keys()].find(i => !used.includes(i)) ?? 0;
  const name = S.joinName ?? me?.name ?? '';
  const first = !members().length;
  $('#view').innerHTML = (me ? '' : installBanner()) + `<div class="card">${first ? mPair() : ''}<h2>${me ? '이름·색 바꾸기' : first ? '반가워요! 이름을 정해 주세요' : '새로 참여하기'}</h2>
    ${first ? '<p class="small muted" style="margin-top:-4px">그룹에 처음 들어왔어요. 앱에서 쓸 내 이름과 색을 정하면 바로 시작해요.</p>' : ''}
    <div class="join-prev"><span class="av m${S.joinColor}">${esc([...name][0] || '?')}</span><b>${esc(name) || '&nbsp;'}</b></div>
    <span class="lbl2">이름 (앱에 보일 이름)</span>
    <input class="field" id="joinName" maxlength="8" placeholder="예: 수아" value="${esc(name)}">
    <span class="lbl2">내 색</span>
    <div class="pal">${[...Array(PALETTE).keys()].map(i => `<button class="m${i} ${i === S.joinColor ? 'on' : ''} ${used.includes(i) ? 'used' : ''}" data-color="${i}" aria-label="색 ${i + 1}"></button>`).join('')}</div>
    <p class="small muted">흐린 색은 다른 멤버가 쓰고 있어요. 달력 점·직관 기록에 이 색이 쓰여요.</p>
    <p class="small" id="joinErr" style="color:var(--lose)"></p>
    <div class="btnrow">${first ? '' : '<button class="btn line" id="joinCancel">취소</button>'}<button class="btn" id="joinOk"${first ? ' style="grid-column:1/-1"' : ''}>${me ? '저장' : '참여하기'}</button></div>
    ${me && members().length > 1 && isOwner() && me.id !== ownerOf() ? `<button class="linkbtn danger" id="joinDel">${esc(me.name)} 그룹에서 빼기</button>` : ''}</div>`;
  const inp = $('#joinName');
  inp.oninput = () => { S.joinName = inp.value; $('.join-prev b').textContent = inp.value || ' '; $('.join-prev .av').textContent = [...inp.value.trim()][0] || '?'; };
  if (!me) inp.focus();
}
async function joinSave() {
  const id = S.joining, name = ($('#joinName').value || '').trim();
  if (!name) return $('#joinErr').textContent = '이름을 적어 주세요';
  if (members().some(x => x.id !== id && x.name === name)) return $('#joinErr').textContent = '같은 이름의 멤버가 이미 있어요';
  const reset = store.data.membersV !== MV;
  const all = reset ? {} : Object.fromEntries(members().map(x => [x.id, { name: x.name, color: x.color, order: x.order ?? 0 }]));
  const newId = id === 'new' ? 'u' + Date.now().toString(36) : id;
  all[newId] = { ...(all[newId] || { order: Math.max(-1, ...Object.values(all).map(x => x.order ?? 0)) + 1, at: new Date().toISOString() }), name, color: S.joinColor };
  const patch = { members: all };
  if (reset) {  // 예전 명단(기본 3명 등)과 그 사람들의 직관 체크·즐겨찾기를 비우고 새 명단으로 시작
    for (const k of Object.keys(store.data.members || {})) if (!(k in all)) patch.members[k] = null;
    patch.membersV = MV; patch.fav = null; patch.g = {};
    if (id === 'new') patch.owner = { member: newId, device: pushId() };
    for (const [k, v] of Object.entries(store.data.g || {})) if (v?.attend) patch.g[k] = { attend: null };
  }
  if (id === 'new' && myPush()) patch.push = { [pushId()]: { member: newId } };  // 이 기기 알림도 새 이름으로
  await save(patch, id === 'new' ? `${name}님, 환영해요!` : '저장했어요');
  if (id === 'new') { S.me = newId; localStorage.setItem('lions2027:me', newId); }
  S.joining = null; S.joinName = null; S.joinColor = null; render();
}
async function joinDelete() {
  const id = S.joining, m = members().find(x => x.id === id);
  if (!m || members().length <= 1 || !isOwner() || id === ownerOf()) return;
  const n = S.games.filter(g => g.attend.includes(id)).length;
  if (!confirm(`${m.name}님을 그룹에서 뺄까요?${n ? `\n${m.name}님의 직관 체크 ${n}경기도 함께 지워져요.` : ''}`)) return;
  const g = {};
  for (const [k, v] of Object.entries(store.data.g || {})) if (v?.attend && id in v.attend) g[k] = { attend: { [id]: null } };
  await save({ members: { [id]: null }, g, fav: { [id]: null } }, `${m.name}님을 그룹에서 뺐어요`);
  if (S.me === id) { S.me = null; localStorage.removeItem('lions2027:me'); }
  S.joining = null; S.joinName = null; S.joinColor = null; render();
}
function familyCards(part) {
  const list = members(), code = store.data.invite;
  const count = id => S.games.filter(g => g.attend.includes(id) && g.status !== 'canceled').length;
  const invite = store.mode === 'local' ? '' : `<div class="card"><h2>멤버 초대</h2>
    <p class="small" style="margin:0">아래 코드를 알려주면 멤버가 들어와서 자기 이름을 정할 수 있어요.</p>
    ${code ? `<div class="code"><b>${esc(code)}</b></div>
    <div class="btnrow"><button class="btn" id="invShare">💬 초대 보내기</button><button class="btn line" id="invCopy">코드 복사</button></div>
    <p class="small muted" style="margin-bottom:0">"초대 보내기"를 누르면 카톡·문자로 앱 주소와 코드를 함께 보낼 수 있어요.</p>`
    : `<p class="small muted">이 기기에서 한 번 더 로그인하거나 아래에서 코드를 새로 정하면 여기에 코드가 보여요.</p>`}</div>`;
  const fam = `<div class="card"><div class="row between"><h2 style="margin:0">우리 그룹</h2><span class="small muted">${list.length}명</span></div>
    ${list.map(x => `<div class="mrow">${av(x.id)}<b>${esc(x.name)}${x.id === ownerOf() ? ' <span title="방장">👑</span>' : ''}${x.id === S.me ? ' <span class="small muted">(나)</span>' : ''}</b><span class="small muted">직관 ${count(x.id)}경기</span>${canEdit(x.id) ? `<button class="btn ghost mini" data-join="${esc(x.id)}">수정</button>` : '<span class="mini-sp"></span>'}</div>`).join('')}
    <p class="small muted" style="margin-bottom:0">이름이나 색을 바꿔도 직관 기록은 그대로 따라가요.${isOwner() ? '' : ' 다른 멤버 수정·빼기와 코드 바꾸기는 방장 👑만 할 수 있어요.'}</p>
    ${store.data.owner && !store.data.owner.device ? `<p class="small" style="margin:8px 0 0">👑 ${esc(nameOf(store.data.owner.member))}님이 앱을 열면 방장 기기가 정해져요.</p>` : ''}
    ${isOwner() && store.mode !== 'local' && store.data.owner ? (S.passOwner
      ? `<div class="lbl2" style="margin-top:12px">누구에게 넘길까요?</div><div class="who">${list.map(x => `<button data-owner-to="${esc(x.id)}">${av(x.id)}${x.id === S.me ? '내 다른 기기' : esc(x.name)}</button>`).join('')}</div>
         <button class="linkbtn" id="passOwnerCancel">취소</button>`
      : '<button class="linkbtn" id="passOwner">👑 방장 넘기기 · 기기 옮기기</button>') : ''}</div>`;
  const change = store.mode === 'local' || !isOwner() ? '' : `<div class="card"><h2>초대 코드 바꾸기</h2>
    <p class="small" style="margin:0">코드를 바꾸면 새 코드를 아는 사람만 들어올 수 있어요. 이미 들어와 있는 기기는 그대로예요.<br>
    <span class="muted">알림을 쓰고 있다면 GitHub의 FAMILY_PASSWORD 도 새 코드로 바꿔 주세요.</span></p>
    <div style="height:10px"></div><button class="btn line" id="codeChange">코드 바꾸기</button></div>`;
  return part === 'group' ? fam : invite + change;
}
async function shareInvite() {
  const url = location.origin + location.pathname, code = store.data.invite;
  const text = `⚾ 삼성 라이온즈 직관 노트에 초대해요!\n앱 주소: ${url}\n초대 코드: ${code}`;
  if (navigator.share) { try { await navigator.share({ title: '삼성 직관 노트 초대', text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  await navigator.clipboard?.writeText(text); toast('초대 문구를 복사했어요. 카톡에 붙여넣기 하세요');
}
async function changeCode() {
  const code = prompt('새 초대 코드 (6자 이상)');
  if (code == null) return;
  if (code.trim().length < 6) return toast('코드는 6자 이상이어야 해요');
  try { await store.changeCode(code.trim()); toast('초대 코드를 바꿨어요'); }
  catch (e) { toast(e.code === 'auth/requires-recent-login' ? '보안을 위해 로그아웃 후 다시 들어와서 바꿔 주세요' : '바꾸기 실패: ' + (e.code || e.message)); }
}

function renderWho() {
  $('#view').innerHTML = installBanner() + `
    <div class="card">
      ${mPair()}
      <h2>누가 사용하나요?</h2>
      <p class="muted small" style="margin-top:-4px">이 기기를 쓰는 사람을 골라주세요. 처음이면 <b>새로 참여</b>를 눌러요.</p>
      ${whoGrid()}
    </div>`;
}

function renderLogin() {
  $('#view').innerHTML = installBanner() + `
    <div class="card">
      ${mascotOn() ? mPair() : '<img class="login-logo" src="icons/emblem.png" alt="삼성 라이온즈 엠블럼">'}
      <h2>로그인</h2>
      <p class="muted small">받은 <b>초대 코드</b>를 입력하세요.</p>
      <form id="loginForm">
        <input class="field code-field" type="text" id="pw" placeholder="초대 코드" autocomplete="off" autocapitalize="characters" spellcheck="false" required>
        <div style="height:10px"></div>
        <button class="btn">들어가기</button>
        <p class="small muted" style="margin-bottom:0">처음 만드는 그룹이라면 원하는 코드를 정해서 입력하세요 (6자 이상). 그 코드로 멤버를 초대해요.</p>
        <p id="loginErr" class="small" style="color:var(--lose)"></p>
      </form>
    </div>`;
  $('#loginForm').onsubmit = async e => {
    e.preventDefault();
    const code = $('#pw').value.trim();
    try {
      const r = await store.login(code);
      store.pendingInvite = code;  // 접속되면 가족 데이터에 초대 코드를 적어 둔다 (설정에서 보여 주기)
      if (r === 'created') toast('그룹을 만들었어요. 설정에서 멤버를 초대하세요!');
    }
    catch (err) {
      const msg = { 'auth/invalid-credential': '초대 코드가 맞지 않아요', 'auth/weak-password': '코드는 6자 이상이어야 해요',
        'auth/operation-not-allowed': 'Firebase에서 이메일/비밀번호 로그인이 아직 꺼져 있어요', 'auth/network-request-failed': '인터넷 연결을 확인해 주세요' }[err.code];
      $('#loginErr').textContent = msg || '로그인 실패 (' + err.code + ')';
    }
  };
}

/* ---------------- 일정 ---------------- */
function defaultMonth() {
  const t = todayStr();
  if (t < `${SEASON}-03-01`) return 3;
  const m = +t.slice(5, 7);
  const ms = months();
  return ms.includes(m) ? m : (t.slice(0, 4) > SEASON || m > ms[ms.length - 1] ? ms[ms.length - 1] : 3);
}

function renderSchedule() {
  if (S.month == null) S.month = defaultMonth();
  const t = todayStr();
  const dated = S.games.filter(g => g.date);
  const rec = record(S.games);
  const next = dated.find(g => g.date >= t && g.status !== 'canceled' && g.status !== 'final');
  S.nextKey = next?.key || null;
  const myRec = record(S.games.filter(g => g.attend.includes(S.me)));
  const tbd = S.games.filter(g => !g.date);

  const famGames = S.games.filter(g => g.attend.length && g.status !== 'canceled').length;
  const pctTxt = r => r.pct == null ? '-' : r.pct.toFixed(3).replace(/^0/, '');
  let hero;
  if (next) {
    const dd = daysUntil(next.date);
    const going = next.attend.includes(S.me);
    // 비시즌: 다음 경기가 시즌 첫 경기면 개막 카운트다운
    const opener = next === dated.find(g => g.status !== 'canceled') && dd > 0;
    const tv = (next.auto?.tv || []).filter(x => x !== 'TVING');
    const eyebrow = opener ? `OPENING DAY<br>${SEASON} 개막전 · ${next.home ? '대구 홈' : '원정'}` : `NEXT GAME · ${next.home ? '대구 홈' : '원정'}`;
    const opp = `<div class="hero-opp"><span>${next.home ? 'vs' : '@'}</span>${esc(next.opp)}${TEAM_LOGO[next.opp] ? `<i class="opp-badge">${logoOf(next.opp, 'tlogo')}</i>` : ''}</div>`;
    const when = `${fmtDate(next.date)}${next.time ? ' ' + esc(next.time) : ''} · ${esc(next.venue)}`;
    const np = opener && preGames().find(g => g.date >= t && g.status === 'scheduled');
    const msg = !opener ? '' : np ? `⚾ 시범경기 <b>${fmtDate(np.date)}</b> ${np.home ? 'vs' : '@'} ${esc(np.opp)}`
      : dd > 13 ? `🎉 개막까지 약 <b>${Math.round(dd / 7)}주</b>` : '🎉 곧 개막!';
    const sp = next.sp ? `선발 <b>${esc(next.sp.our || '미정')}</b> vs ${esc(next.sp.their || '미정')}` : '';
    const badge = `<div class="foil dday"><b class="num">${dd === 0 ? 'D-DAY' : 'D-' + dd}</b><small>${dd === 0 ? 'TODAY' : dd === 1 ? 'TOMORROW' : fmtDate(next.date, false)}</small></div>`;
    const btn = `<button class="btn gold" data-key="${esc(next.key)}">경기 정보</button>`;
    const tvTag = tv.length ? `<div class="hero-sub hero-tvl">📺 <b>${tv.map(esc).join(' · ')}</b> 중계</div>` : '';
    // 홈 카드: 왼쪽(글자·버튼) / 오른쪽(D-day·마스코트) 두 칸 정렬
    hero = `<section class="hero hg${opener ? ' opening' : ''}${mascotOn() ? '' : ' no-m'}">
      <div class="shine" aria-hidden="true"></div>
      <div class="hg-main">
        <div class="eyebrow gold">${eyebrow}</div>
        ${opp}
        <div class="hero-sub">${when}</div>
        ${tvTag}
        ${msg ? `<div class="hero-sp">${msg}</div>` : ''}
        ${sp ? `<div class="hero-sp">${sp}</div>` : ''}
        <div class="hero-btns">${btn}</div>
      </div>
      <div class="hg-side">${badge}${mImg(dayPose(), 'hg-m')}</div>
      ${liveLink(next)}
    </section>`;
  } else hero = `<section class="hero">${mImg('a2', 'hero-m')}<div class="eyebrow gold">2027 SEASON</div><div class="hero-opp">시즌 종료</div><div class="hero-sub">${rec.W}승 ${rec.L}패${rec.D ? ` ${rec.D}무` : ''}</div></section>`;

  let html = installBanner() + hero + `
  <div class="kpis">
    <div class="kpi"><span>팀 성적</span><b class="num foil-text">${rec.W}-${rec.L}${rec.D ? '-' + rec.D : ''}</b><small>승률 ${pctTxt(rec)}</small></div>
    <div class="kpi"><span>${esc(nameOf(S.me))} 직관 승률</span><b class="num foil-text">${pctTxt(myRec)}</b><small>${myRec.W}승 ${myRec.L}패</small></div>
    <div class="kpi"><span>우리 직관</span><b class="num foil-text">${famGames}</b><small>경기</small></div>
  </div>
  <div class="months" style="margin-top:12px">
    ${months().map(m => `<button data-month="${m}" class="${S.month === m ? 'on' : ''}">${m}월</button>`).join('')}
    <button data-month="0" class="${S.month === 0 ? 'on' : ''}">미편성 ${tbd.length}</button>
  </div>`;

  if (S.month === 0) {
    html += `<div class="card swipe ${S.slide || ''}"><h2>미편성 경기 <span class="muted small">(날짜 추후 확정)</span></h2>
      <p class="small muted" style="margin-top:-4px">KBO가 날짜를 발표하면 자동으로 일정에 들어가요. 직접 날짜를 지정할 수도 있어요.</p>
      <div class="list">${tbd.map(listItem).join('') || '<div class="empty">모든 경기의 날짜가 정해졌어요</div>'}</div></div>`;
    $('#view').innerHTML = html;
    return;
  }

  const m = S.month;
  const mm = String(m).padStart(2, '0');
  const monthGames = dated.filter(g => g.date.slice(5, 7) === mm);
  const byDate = {}, preBy = {};
  for (const g of monthGames) (byDate[g.date] ||= []).push(g);
  const monthPre = extraGames().filter(g => g.date.slice(5, 7) === mm);
  for (const g of monthPre) preBy[g.date] ||= g;
  const mr = record(monthGames);
  const first = new Date(`${SEASON}-${mm}-01T00:00:00`).getDay();
  const days = new Date(SEASON, m, 0).getDate();

  let cells = DOW.map((d, i) => `<div class="dow ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${d}</div>`).join('');
  for (let i = 0; i < first; i++) cells += '<div class="cell blank"></div>';
  for (let d = 1; d <= days; d++) {
    const ds = `${SEASON}-${mm}-${String(d).padStart(2, '0')}`;
    const w = (first + d - 1) % 7;
    const cls = [w === 0 ? 'sun' : w === 6 ? 'sat' : '', ds === t ? 'today' : '', ds < t ? 'past' : ''];
    const gs = byDate[ds];
    if (!gs && preBy[ds]) {
      const g = preBy[ds];
      const badge = g.result ? `<span class="badge ${g.result}">${RES_TXT[g.result]}</span>` : g.status === 'canceled' ? '<span class="badge R">☔</span>' : '';
      cells += `<div class="cell pre ${cls.join(' ')}"><span class="d">${d}</span>${badge || `<span class="ptag">${esc(g.tag)}</span>`}${logoOf(g.opp)}<span class="opp">${esc(g.opp)}</span></div>`;
      continue;
    }
    if (!gs) {
      let note = '';
      if (ds >= ALLSTAR_BREAK[0] && ds <= ALLSTAR_BREAK[1]) note = '올스타<br>휴식기';
      else if (ds === `${SEASON}-03-19`) note = '개막<br>D-1';
      cells += `<div class="cell ${cls.join(' ')}"><span class="d">${d}</span><span class="note">${note}</span></div>`;
      continue;
    }
    const g = gs[0];
    cls.push('game', g.home ? 'home' : 'away');
    if (g.status === 'canceled') cls.push('canceled');
    let badge = '';
    if (g.result) badge = `<span class="badge ${g.result}">${RES_TXT[g.result]}</span>`;
    else if (g.status === 'canceled') badge = `<span class="badge R">☔</span>`;
    else if (ds < t) badge = `<span class="badge Q">?</span>`;
    const att = [...new Set(gs.flatMap(x => x.attend))];
    cells += `<button class="cell ${cls.join(' ')}" data-key="${esc(g.key)}">
      <span class="d">${d}${gs.length > 1 ? ' DH' : ''}</span>${badge}${logoOf(g.opp)}
      <span class="opp">${esc(g.opp)}</span><span class="ven">${esc(g.venue)}</span>
      <span class="dots">${dotsOf(att)}</span>
    </button>`;
  }

  html += `
  <div class="card swipe ${S.slide || ''}">
    <div class="mhead"><span class="mnav"><button class="mstep" data-month="${monthSeq()[monthSeq().indexOf(m) - 1] ?? ''}" ${m === months()[0] ? 'disabled' : ''} aria-label="이전 달">‹</button><b>${m}월</b><button class="mstep" data-month="${monthSeq()[monthSeq().indexOf(m) + 1]}" aria-label="다음 달">›</button></span><span class="small muted mrec">${(() => { const left = monthGames.filter(g => !g.result && g.status !== 'canceled').length;
      return `<b>${mr.W}승 ${mr.L}패${mr.D ? ` ${mr.D}무` : ''}</b>${left ? ` · 남은 ${left}경기` : ''}`; })()}</span></div>
    <div class="cal">${cells}</div>
    <div class="legend">
      <span><i style="background:linear-gradient(160deg,#508ad5,#113769)"></i>홈(대구)</span>
      <span><i style="background:#fff;border:1px solid var(--line)"></i>원정</span>
      ${memberIds().map(x => `<span><i class="${mc(x)}" style="border-radius:50%"></i>${esc(nameOf(x))}</span>`).join('')}
      <span>☔ 우천취소</span>${monthPre.length ? `<span><i class="pre-i"></i>${[...new Set(monthPre.map(g => g.kind === 'pre' ? '시범경기' : '포스트시즌'))].join('·')}</span>` : ''}
    </div>
  </div>
  ${['pre', 'post'].map(k => { const l = monthPre.filter(g => g.kind === k); return l.length ? `<div class="card"><h2>${m}월 ${k === 'pre' ? '시범경기' : '포스트시즌'} <span class="muted small">${l.length}경기 · 정규시즌 성적·직관 기록엔 안 들어가요</span></h2><div class="list">${l.map(preItem).join('')}</div></div>` : ''; }).join('')}
  ${monthGames.length ? `<div class="card"><h2 class="lm-head"><span>${m}월 경기 목록</span>${monthTalk(m, mr, monthGames.length)}</h2><div class="list">${monthGames.map(listItem).join('')}</div></div>` : ''}`;
  $('#view').innerHTML = html;
}

// 월 목록 머리말: 그달 성적에 맞춰 마스코트가 한마디
function monthTalk(m, r, n) {
  if (!mascotOn() || !n) return '';
  const rec = `${r.W}승 ${r.L}패${r.D ? ` ${r.D}무` : ''}`;
  const [pose, txt] = !r.n ? ['sd3', `${n}경기, 파이팅!`]
    : r.W >= r.L ? ['sd3', `${rec}! 좋아요`] : ['sd4', `${rec}, 힘내요!`];
  return `<span class="lm-bub">${txt}</span>${mImg(pose, 'lm-peek')}`;
}
// 예매: 경기 7일 전 오전 11시 오픈 (알림은 그날 오전 9시)
function ticketLine(g) {
  const d = new Date(g.date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 7);
  const open = d.toISOString().slice(0, 10), t = todayStr();
  const lbl = `${fmtDate(open)} 오전 11시`;
  const txt = open > t ? `예매 오픈 <b>${lbl}</b> · ${g.attend.length ? '그날 오전 9시에 알림' : '직관 체크하면 9시에 알림'}` : open === t ? `<b>오늘 오전 11시 예매 오픈!</b>` : `예매 오픈됨 (${lbl})`;
  return `<div class="vs-line small tkt-line"><span class="lbl">🎟️ 예매</span><span>${txt}</span></div>`;
}
// ── 직관 결산 카드 (이미지로 저장·공유) ──
function recapCard() {
  const months = [...new Set(S.games.filter(g => g.date && g.result).map(g => +g.date.slice(5, 7)))].sort((a, b) => a - b);
  const sel = S.recapSel ?? 'season';
  const any = S.games.some(g => g.result && g.attend.length);
  return `<div class="card recap-card"><div class="row between"><h2 style="margin:0">결산 카드</h2>${mImg('sd3', 'recap-m')}</div>
    <p class="small muted" style="margin:6px 0 10px">우리 직관 기록을 예쁜 카드 이미지로 만들어 저장하거나 카톡으로 보낼 수 있어요.</p>
    <div class="filters">${['season', ...months].map(k => `<button data-recap="${k}" class="${String(sel) === String(k) ? 'on' : ''}">${k === 'season' ? '시즌 전체' : k + '월'}</button>`).join('')}</div>
    <button class="btn" id="recapMake" style="margin-top:10px" ${any ? '' : 'disabled'}>🎴 결산 카드 만들기</button>
    ${any ? '' : '<p class="small muted" style="margin:8px 0 0">경기 결과가 나온 직관이 생기면 만들 수 있어요.</p>'}</div>`;
}
async function openRecap() {
  const k = S.recapSel ?? 'season';
  const month = k === 'season' ? null : +k;
  const btn = $('#recapMake'); if (btn) { btn.disabled = true; btn.textContent = '만드는 중…'; }
  try {
    const cv = await drawRecap({ ...recapData({ games: S.games, members: members(), month, season: SEASON }), mascot: mascotOn() });
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    const name = `삼성직관결산-${SEASON}${month ? '-' + month + '월' : ''}.png`;
    const url = URL.createObjectURL(blob);
    document.querySelector('.recap-view')?.remove();
    const el = document.createElement('div');
    el.className = 'recap-view'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '결산 카드');
    el.innerHTML = `<div class="recap-box"><img src="${url}" alt="${month ? month + '월' : '시즌'} 직관 결산 카드">
      <div class="btnrow"><button class="btn" data-rc="share">💬 공유하기</button><button class="btn line" data-rc="save">저장</button></div>
      <button class="linkbtn" data-rc="close">닫기</button>
      <p class="small" style="margin:4px 0 0;opacity:.8;text-align:center">공유가 안 되면 이미지를 길게 눌러 저장하세요</p></div>`;
    el.onclick = async e => {
      const a = e.target.closest('[data-rc]')?.dataset.rc;
      if (!a && e.target !== el) return;
      if (!a || a === 'close') { el.remove(); URL.revokeObjectURL(url); return; }
      if (a === 'save') { const l = document.createElement('a'); l.href = url; l.download = name; l.click(); return; }
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: '우리 직관 결산' }); } catch {} }
      else { const l = document.createElement('a'); l.href = url; l.download = name; l.click(); toast('공유를 지원하지 않아 이미지로 저장했어요'); }
    };
    document.body.appendChild(el);
  } catch (e) { toast('카드 만들기 실패: ' + e.message); }
  finally { if (btn) { btn.disabled = false; btn.textContent = '🎴 결산 카드 만들기'; } }
}
// 시범경기: data/results.json 의 pre. 성적·직관 기록에는 안 들어가고 일정·결과만 보여 준다
const resOf = a => a.status === 'final' ? (a.our > a.their ? 'W' : a.our < a.their ? 'L' : 'D') : null;
const preGames = () => (S.auto?.pre || []).map(a => ({ ...a, kind: 'pre', tag: '시범', result: resOf(a) }));
// 포스트시즌: note 의 'WC 1차전', '준PO 2차전', 'PO 1차전', 'KS 3차전' 에서 단계만 뽑아 태그로
const postGames = () => (S.auto?.post || []).map(a => ({ ...a, kind: 'post', tag: (a.note || '').match(/WC|준PO|PO|KS/)?.[0] || 'PS', result: resOf(a) }));
const extraGames = () => [...preGames(), ...postGames()];
function preItem(g) {
  const res = g.result ? `<span class="res ${g.result}">${RES_TXT[g.result]}</span>` : g.status === 'canceled' ? '<span class="res R">☔</span>' : '';
  return `<div class="gi pre">
    <span class="small muted" style="width:56px;flex:none">${fmtDate(g.date)}</span>
    <span class="ha P">${esc(g.tag)}</span>
    ${logoOf(g.opp, 'tlogo li-logo')}<span class="grow"><b>${esc(g.opp)}</b> <span class="small muted">${esc(g.venue)}${g.time && !g.result ? ' · ' + esc(g.time) : ''}</span></span>
    <span class="small" style="min-width:34px;text-align:right">${g.our != null ? `${g.our}:${g.their}` : ''}</span>${res}
  </div>`;
}
function listItem(g) {
  let res = '';
  if (g.result) res = `<span class="res ${g.result}">${RES_TXT[g.result]}</span>`;
  else if (g.status === 'canceled') res = `<span class="res R">☔</span>`;
  const score = g.our != null ? `${g.our}:${g.their}` : '';
  const isNext = g.key === S.nextKey;
  return `<button class="gi${isNext ? ' nextg' : ''}" data-key="${esc(g.key)}">${isNext ? '<span class="nx-tag">NEXT</span>' : ''}
    <span class="small muted" style="width:56px;flex:none">${fmtDate(g.date)}</span>
    <span class="ha ${g.home ? 'H' : 'A'}">${g.home ? '홈' : '원정'}</span>
    ${logoOf(g.opp, 'tlogo li-logo')}<span class="grow"><b>${esc(g.opp)}</b> <span class="small muted">${esc(g.venue)}${g.movedTo ? ` → ${fmtDate(g.movedTo, false)} 순연` : ''}${g.from ? ' · 순연/추가' : ''}</span></span>${g.attend.length ? `<span class="dots in">${dotsOf(g.attend)}</span>` : ''}
    <span class="small" style="min-width:34px;text-align:right">${score}</span>${res}${isNext ? mImg('a2', 'nx-m') : ''}
  </button>`;
}

/* ---------------- 박스스코어 (data/box/날짜-번째.json) ---------------- */
const boxPath = g => `data/box/${g.date}-${g.auto?.dh || 1}.json`;
function loadBox(g) {
  const k = g.key;
  if (S.box[k] !== undefined) return;
  S.box[k] = 'loading';
  loadJSON(boxPath(g)).then(b => {
    S.box[k] = b || null;
    if (S.openKey === k && $('#boxSlot')) $('#boxSlot').innerHTML = boxHtml(g);
  });
}
// 타석 결과 중 안타·볼넷을 구분해서 색칠
const paCls = t => /홈/.test(t) ? 'hr' : /[안2-3]$|[안]|2$|3$/.test(t) && !/병|땅|비|직|파|희/.test(t) ? 'hit' : /4구|사구|고4/.test(t) ? 'bb' : /삼진|낫/.test(t) ? 'k' : '';
function boxHtml(g) {
  loadBox(g);
  const b = S.box[g.key];
  if (b === 'loading' || b === undefined) return `<div class="sec box-wait small muted">경기 기록 불러오는 중…</div>`;
  if (!b) return '';
  const ours = b.home.id === 'SS' ? 'home' : 'away', theirs = ours === 'home' ? 'away' : 'home';
  const last = Math.max(9, ...[b.away.line, b.home.line].map(l => l.reduce((m, v, i) => v !== '-' && v !== '' ? i + 1 : m, 0)));
  const inns = b.innings.slice(0, last);
  const lineRow = side => { const t = b[side]; return `<tr class="${side === ours ? 'us' : ''}"><th>${side === ours ? '<img class="tlogo st-logo" src="icons/emblem.png" alt="">' : logoOf(t.name, 'tlogo st-logo')}${esc(t.name)}</th>${t.line.slice(0, last).map(v => `<td>${esc(v)}</td>`).join('')}${t.rhe.slice(0, 3).map((v, i) => `<td class="${i === 0 ? 'r' : 'he'}">${esc(v)}</td>`).join('')}</tr>`; };
  const tab = S.boxTab || 'hit-us';
  const [kind, who] = tab.split('-'), side = who === 'us' ? ours : theirs;
  const T = b[side];
  const list = kind === 'hit'
    ? T.hitters.map(h => `<div class="bh"><span class="bo num">${esc(h.o)}</span><span class="bpos">${esc(h.pos.replace(/[一二三]/g, c => ({ 一: '1', 二: '2', 三: '3' }[c])))}</span><b class="bn">${esc(h.name)}</b>
        <span class="bpa">${h.pa.filter(Boolean).map(t => `<i class="${paCls(t)}">${esc(t)}</i>`).join('')}</span>
        <span class="bst num"><b class="${h.H >= 2 ? 'multi' : h.H ? 'hit' : ''}">${h.H}/${h.AB}</b>${h.RBI ? `<small>${h.RBI}타점</small>` : ''}</span></div>`).join('')
    : T.pitchers.map(p => `<div class="bh"><b class="bn">${esc(p.name)}</b>${p.res ? `<span class="badge-res r-${{ 승: 'W', 패: 'L', 세: 'S', 세이브: 'S', 홀드: 'H' }[p.res] || 'x'}">${esc(p.res)}</span>` : ''}<span class="bapp small muted">${p.app === '선발' ? '선발' : ''}</span>
        <span class="bpa"><i>${p.H}피안타</i><i>${p.SO}K</i>${p.BB ? `<i>${p.BB}볼넷</i>` : ''}<i>${p.NP}구</i></span>
        <span class="bst num"><b class="${p.ER === 0 ? 'zero' : p.ER >= 4 ? 'bad' : ''}">${esc(ipTxt(p.IP))}</b><small>이닝 ${p.ER}자책</small></span></div>`).join('');
  const tabs = [['hit-us', '삼성 타자'], ['pit-us', '삼성 투수'], ['hit-them', `${b[theirs].name} 타자`], ['pit-them', `${b[theirs].name} 투수`]];
  return `<div class="sec"><div class="row between"><span class="lbl" style="margin:0">경기 기록</span><span class="small muted">${esc(b.venue)}${b.crowd ? ` · 관중 ${esc(b.crowd)}` : ''}${b.dur ? ` · ${esc(b.dur)}` : ''}</span></div>
    <div class="line-wrap"><table class="line"><tr><th></th>${inns.map(i => `<th>${esc(i)}</th>`).join('')}<th class="r">R</th><th>H</th><th>E</th></tr>${lineRow('away')}${lineRow('home')}</table></div>
    ${b.etc.length ? `<div class="etc">${b.etc.map(([k, v]) => `<div><b>${esc(k)}</b><span>${esc(v)}</span></div>`).join('')}</div>` : ''}
    <div class="box-tabs">${tabs.map(([k, l]) => `<button data-boxtab="${k}" class="${k === tab ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
    <div class="blist">${list}</div>
    <p class="small muted" style="text-align:center;margin:6px 0 0">출처: KBO 공식 홈페이지</p></div>`;
}

/* ---------------- 경기 상세 시트 ---------------- */
// 스코어보드 팀 칸: opp가 null이면 삼성
const teamTile = (opp, side) => opp
  ? `<div class="team"><i class="logo">${logoOf(opp, 'bd-logo') || esc(opp)}</i><small>${esc(opp)} · ${side}</small></div>`
  : `<div class="team us"><i class="logo"><img class="bd-logo" src="icons/emblem.png" alt=""></i><small>삼성 · ${side}</small></div>`;
function openSheet(key) { S.openKey = key; S.editRes = false; renderSheet(); }
function closeSheet() { S.openKey = null; const s = $('#sheet'); s.hidden = true; s.innerHTML = ''; s.dataset.key = ''; }

// 선발투수 (KBO가 전날 밤 발표하면 자동으로 들어옴)
function spLine(g) {
  if (!g.sp) return '';
  return `<div class="sp-line"><span class="lbl">선발</span><span><small>삼성</small><b>${esc(g.sp.our || '미정')}</b></span><i>vs</i><span><small>${esc(g.opp)}</small><b>${esc(g.sp.their || '미정')}</b></span></div>`;
}

function renderSheet() {
  const g = S.games.find(x => x.key === S.openKey);
  if (!g) return closeSheet();
  const u = g.manual || {};
  const t = todayStr();
  const sheet = $('#sheet');
  const keep = sheet.dataset.key === g.key
    ? Object.fromEntries(['memo', 'seat', 'price', 'our', 'their', 'newDate'].map(id => [id, $('#' + id)?.value])) : null;
  const scroll = sheet.firstElementChild?.scrollTop || 0;
  sheet.dataset.key = g.key;
  sheet.hidden = false;
  const upcoming = !!g.date && g.date >= t && !g.result && g.status !== 'canceled';
  const needsResult = !!g.date && !upcoming && !g.result && g.status !== 'canceled';
  const manualRes = !!(u.result || u.status || u.our != null);
  const showEditor = !!g.date && !upcoming && (needsResult || S.editRes);
  const going = g.attend.includes(S.me);
  const dd = g.date ? daysUntil(g.date) : null;
  const ddTxt = dd == null ? '' : dd === 0 ? 'D-DAY' : 'D-' + dd;
  const ddSub = dd === 0 ? 'TODAY' : dd === 1 ? 'TOMORROW' : g.date ? fmtDate(g.date, false) : '';

  const head = `
    <div class="row between" style="align-items:flex-start">
      <div>
        <div class="small muted">${g.date ? fmtDate(g.date) : '날짜 미정 (미편성)'}${g.time ? ' ' + esc(g.time) : ''} · ${esc(g.venue)}</div>
        <div class="row" style="gap:8px;margin-top:4px">
          ${logoOf(g.opp, 'tlogo sh-logo')}<h3 class="sheet-title"><span>${g.home ? 'vs' : '@'}</span>${esc(g.opp)}</h3>
          <span class="ha ${g.home ? 'H' : 'A'}">${g.home ? '대구 홈' : '원정'}</span>
        </div>
      </div>
      ${upcoming ? `<div class="foil dday sm"><b class="num">${ddTxt}</b><small>${ddSub}</small></div>` : ''}
    </div>
    ${spLine(g)}
    ${(r => r ? `<div class="vs-line small"><span class="lbl">상대 전적</span><b>${esc(g.opp)}</b> 상대 ${S.standings.season}시즌 <b class="num ${r.w > r.l ? 'up' : r.w < r.l ? 'down' : ''}">${vsTxt(r)}</b></div>` : '')(vsOf(g.opp))}${upcoming ? ticketLine(g) : ''}`;

  const goBtn = upcoming ? (going ? `
    <div class="ticket">
      <div class="shine" aria-hidden="true"></div>
      <span class="spark" style="top:12px;right:90px;font-size:12px" aria-hidden="true">✦</span>
      <span class="spark" style="bottom:12px;right:126px;font-size:8px;animation-delay:.7s" aria-hidden="true">✦</span>
      <div><div class="eyebrow gold">MY TICKET</div><b>${esc(nameOf(S.me))} 직관 확정 ✓</b><small>${dd === 0 ? '오늘' : dd === 1 ? '내일' : fmtDate(g.date, false) + '에'} ${esc(g.venue)}에서 만나요!</small></div>
      <button class="btn glass sm" data-go="${esc(g.key)}">취소</button>
    </div>` : `
    <button class="go-btn" data-go="${esc(g.key)}">
      <span class="shine" aria-hidden="true"></span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9V6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a3 3 0 0 0 0 6v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a3 3 0 0 0 0-6z"/><path d="M13 5v2M13 11v2M13 17v2"/></svg>
      <span><b>직관 갈래요</b><small>누르면 ${esc(nameOf(S.me))} 직관으로 바로 체크돼요</small></span>
    </button>`) : '';

  const board = !upcoming && g.date ? `
    <div class="board ${g.result ? 'res-' + g.result : ''}">
      ${g.result ? `<div class="ribbon foil">${{ W: 'WIN', L: 'LOSE', D: 'DRAW' }[g.result]}</div>` : g.status === 'canceled' ? '<div class="ribbon rain">우천취소</div>' : ''}
      ${teamTile(g.home ? g.opp : null, '원정')}
      <div class="score num">${g.our != null ? (g.home ? `<b>${g.their}</b><em>:</em><b class="our">${g.our}</b>` : `<b class="our">${g.our}</b><em>:</em><b>${g.their}</b>`) : `<em class="vs">${g.result ? RES_TXT[g.result] : g.status === 'canceled' ? '☂' : '?'}</em>`}</div>
      ${teamTile(g.home ? null : g.opp, '홈')}
    </div>
    <div style="text-align:center;margin-top:8px">${g.src === 'auto' ? '<span class="tag auto">✓ KBO 자동 기록</span>'
      : g.src === 'manual' ? '<span class="tag manual">직접 입력</span>'
      : g.status === 'canceled' ? `<span class="tag">${g.auto ? 'KBO 발표 · ' : ''}${esc(g.auto?.reason || '우천취소')}</span>`
      : '<span class="small muted">아직 자동 결과가 없어요</span>'}</div>
    ${g.status === 'canceled' && mascotOn() ? `<div class="m-say rain" data-party="${esc(g.key)}" role="button" title="다시 보기">${umbDong('mini')}<p><b>핑크레오</b>비 그치면 다시 만나요! (눌러서 다시 보기)</p></div>` : ''}
    ${g.result && mascotOn() ? `<div class="m-say res-${g.result}"${['W', 'L', 'D'].includes(g.result) ? ` data-party="${esc(g.key)}" role="button" title="${g.result === 'W' ? '다시 축하하기' : g.result === 'D' ? '다시 보기' : '위로받기'}"` : ''}>${g.result === 'D' ? `<span class="m-duo">${mImg('sd1')}${mImg('sd2')}</span>` : mImg(RES_LINE[g.result][0])}<p><b>${RES_LINE[g.result][1]}</b>${RES_LINE[g.result][2]}</p></div>` : ''}` : '';

  const famLbl = upcoming ? '함께 가는 멤버' : '직관한 멤버';
  const nAtt = g.attend.length;
  const fam = `
    <div class="sec"><div class="row between"><span class="lbl" style="margin:0">${famLbl}</span><span class="small muted">${nAtt ? `${nAtt}명 ${upcoming ? '직관 예정' : '직관'}` : upcoming ? '아직 아무도 없어요' : ''}</span></div>
      <div class="seg att" style="margin-top:8px">${memberIds().map(m => { const on = g.attend.includes(m);
        return `<button data-att="${esc(m)}" class="${on ? 'on' : ''}" aria-pressed="${on}">${av(m)}${esc(nameOf(m))}<small class="st">${on ? (upcoming ? '갈래요 ✓' : '직관 ✓') : (upcoming ? '미정' : '안 감')}</small></button>`; }).join('')}</div>
    </div>`;

  const editor = showEditor ? `
    <div class="sec editor">
      <span class="lbl">${needsResult ? '결과 직접 입력' : '결과 직접 수정'}</span>
      ${needsResult ? '<p class="small muted" style="margin:-2px 0 8px">자동 결과가 아직 없어요. 급하면 직접 넣고, 나중에 자동 결과가 오면 직접 넣은 값이 우선이에요.</p>' : ''}
      <div class="seg">
        ${['W', 'L', 'D'].map(r => `<button data-res="${r}" class="${r} ${g.result === r ? 'on' : ''}">${RES_TXT[r]}</button>`).join('')}
        <button data-res="R" class="R ${g.status === 'canceled' ? 'on' : ''}">우천취소</button>
      </div>
      <div class="score" style="margin-top:10px">
        <span>삼성</span><input id="our" type="number" inputmode="numeric" min="0" value="${g.our ?? ''}" aria-label="삼성 점수">
        <span>:</span><input id="their" type="number" inputmode="numeric" min="0" value="${g.their ?? ''}" aria-label="${esc(g.opp)} 점수"><span>${esc(g.opp)}</span>
      </div>
      <div class="row" style="margin-top:8px;flex-wrap:wrap">
        <button class="btn line sm" id="saveScore">점수 저장</button>
        ${manualRes ? `<button class="btn line sm" id="resetRes">↺ ${g.auto ? '자동 결과로 되돌리기' : '결과 지우기'}</button>` : ''}
      </div>
    </div>` : '';

  const fixLink = !upcoming && g.date && !showEditor
    ? `<div style="text-align:center;margin-top:14px"><button class="text-link" id="editRes">결과가 틀렸나요? 직접 수정</button>${manualRes ? ` · <button class="text-link" id="resetRes">↺ ${g.auto ? '자동 결과로 되돌리기' : '결과 지우기'}</button>` : ''}</div>` : '';

  const dateSet = (g.status === 'canceled' && !g.movedTo) || !g.date ? `
    <div class="sec"><span class="lbl">${g.date ? '순연 경기 날짜' : '경기 날짜 지정'}</span>
      <p class="small muted" style="margin:-2px 0 8px">KBO가 발표하면 자동으로 일정에 들어가요. 미리 알면 직접 넣어도 돼요.</p>
      <div class="row"><input id="newDate" class="field grow" type="date" min="${SEASON}-03-01" max="${SEASON}-10-31" aria-label="날짜">
      <button class="btn sm" id="setDate">추가</button></div>
    </div>` : '';

  sheet.innerHTML = `<div class="sheet" role="dialog" aria-label="${esc(g.opp)} 경기">
    <div class="grab"></div>
    ${head}
    ${goBtn}
    ${board}
    ${g.auto?.status === 'final' ? `<div id="boxSlot">${boxHtml(g)}</div>` : ''}
    ${g.movedTo ? `<div class="info" style="margin-top:12px">☂ 우천취소 → <b>${fmtDate(g.movedTo)}</b> 순연 경기</div>` : ''}
    ${g.from ? `<div class="info" style="margin-top:12px">${g.from.startsWith('tbd|') ? '미편성 경기 · 날짜 지정됨' : `☂ ${fmtDate(g.from.split('|')[0])} 우천취소 경기의 순연 경기`}</div>` : ''}
    ${fam}
    ${editor}
    ${dateSet}
    ${g.extra === 'manual' ? `<div class="sec"><button class="btn line" id="delExtra">이 추가 경기 삭제</button></div>` : ''}
    ${g.attend.length ? `<div class="sec"><span class="lbl">티켓 · 좌석</span>
      <div class="tix"><input id="seat" class="field" maxlength="40" placeholder="좌석 (예: 3루 블루존 12구역)" value="${esc(g.seat)}">
        <label class="price"><input id="price" class="field" inputmode="numeric" maxlength="9" placeholder="티켓값 합계" value="${g.price ? g.price.toLocaleString('ko-KR') : ''}"><span>원</span></label></div>
      <p class="small muted" style="margin:6px 0 0">${g.attend.length}명 합계 금액을 적으면 직관 탭에 올해 쓴 티켓값이 모여요.</p>
    </div>` : ''}
    <div class="sec"><span class="lbl">메모</span>
      <textarea id="memo" class="field" rows="2" placeholder="함께 간 사람, 그날의 MVP, 먹은 것…">${esc(g.memo)}</textarea>
    </div>
    ${fixLink}
    <div class="sec"><button class="btn" id="closeSheet">닫기</button></div>
  </div>`;
  if (keep) {
    for (const [id, v] of Object.entries(keep)) if (v != null && $('#' + id) && id !== 'our' && id !== 'their') $('#' + id).value = v;
    sheet.firstElementChild.scrollTop = scroll;
  }
}

async function save(patch, msg) {
  try { await store.patch(patch); if (msg) toast(msg); }
  catch (e) { toast('저장 실패: ' + (e.code || e.message)); }
}

function sheetClick(e) {
  const g = S.games.find(x => x.key === S.openKey);
  if (!g) return;
  const k = g.key;
  const b = e.target.closest('button');
  if (e.target.id === 'sheet') return saveMemoAndClose(g);
  if (!b) return;
  if (b.id === 'closeSheet') return saveMemoAndClose(g);
  if (b.dataset.go) {
    const on = !g.attend.includes(S.me);
    return save({ g: { [k]: { attend: { [S.me]: on ? true : null } } } }, on ? `${nameOf(S.me)} 직관 확정 ✓` : `${nameOf(S.me)} 직관 취소`);
  }
  if (b.id === 'editRes') { S.editRes = true; return renderSheet(); }
  if (b.dataset.boxtab) { S.boxTab = b.dataset.boxtab; $('#boxSlot').innerHTML = boxHtml(g); return; }
  if (b.dataset.att) {
    const m = b.dataset.att, on = !g.attend.includes(m);
    return save({ g: { [k]: { attend: { [m]: on ? true : null } } } }, on ? `${m} 직관 ✓` : `${m} 직관 취소`);
  }
  if (b.dataset.res) {
    const r = b.dataset.res;
    if (r === 'R') {
      const on = g.status !== 'canceled';
      return save({ g: { [k]: on ? { status: 'canceled', result: null, our: null, their: null } : { status: null } } });
    }
    return save({ g: { [k]: { result: r, status: 'final' } } });
  }
  if (b.id === 'saveScore') {
    const our = $('#our').value, their = $('#their').value;
    if (our === '' || their === '') return toast('양 팀 점수를 모두 입력해주세요');
    const o = +our, th = +their;
    return save({ g: { [k]: { our: o, their: th, result: o > th ? 'W' : o < th ? 'L' : 'D', status: 'final' } } }, '저장했어요');
  }
  if (b.id === 'resetRes') { S.editRes = false; return save({ g: { [k]: { result: null, status: null, our: null, their: null } } }, '되돌렸어요'); }
  if (b.id === 'setDate') {
    const d = $('#newDate').value;
    if (!d) return toast('날짜를 골라주세요');
    const nk = `${d}|${g.opp}`;
    if (S.games.some(x => x.key === nk)) return toast('그날 같은 상대 경기가 이미 있어요');
    return save({ extra: { [nk]: { date: d, opp: g.opp, home: g.home, from: k } } }, `${fmtDate(d)} 경기 추가`)
      .then(() => { S.openKey = nk; render(); });
  }
  if (b.id === 'delExtra') {
    if (!confirm('이 경기를 삭제할까요? (직관·결과 기록도 함께 삭제)')) return;
    return save({ extra: { [k]: null }, g: { [k]: null } }, '삭제했어요').then(closeSheet);
  }
}
function saveMemoAndClose(g) {
  const v = $('#memo')?.value ?? '', p = {};
  if (v !== g.memo) p.memo = v || null;
  if ($('#seat')) {
    const seat = $('#seat').value.trim(), price = +String($('#price').value).replace(/[^\d]/g, '') || 0;
    if (seat !== g.seat) p.seat = seat || null;
    if (price !== g.price) p.price = price || null;
  }
  if (Object.keys(p).length) save({ g: { [g.key]: p } });
  closeSheet();
}

/* ---------------- 직관 통계 ---------------- */
function renderStats() {
  const done = S.games.filter(g => g.result);
  const statsFor = list => ({ all: record(list), home: record(list.filter(g => g.home)), away: record(list.filter(g => !g.home)), cnt: list.length });
  const pct = r => r.pct == null ? '-' : r.pct.toFixed(3).replace(/^0/, '');
  const bar = r => r.n ? `<div class="bar"><i style="width:${r.W / r.n * 100}%;background:var(--win)"></i><i style="width:${r.D / r.n * 100}%;background:var(--draw)"></i><i style="width:${r.L / r.n * 100}%;background:var(--lose)"></i></div>` : '<div class="bar"></div>';
  const wl = r => `${r.W}승 ${r.L}패${r.D ? ` ${r.D}무` : ''}`;

  const ranked = memberIds().map(m => ({ m, r: record(S.games.filter(g => g.attend.includes(m) && g.result)) }))
    .sort((a, b) => (b.r.pct ?? -1) - (a.r.pct ?? -1) || b.r.n - a.r.n);
  const rankOf = m => { const me = ranked.find(x => x.m === m).r; if (me.pct == null) return null; return ranked.filter(x => x.r.pct != null && (x.r.pct > me.pct || (x.r.pct === me.pct && x.r.n > me.n))).length; };
  const MEDAL = ['gold', 'silver', 'bronze'];
  // 승률·경기 수가 같으면 같은 순위
  const C = 2 * Math.PI * 36;
  const people = memberIds().map(m => {
    const list = S.games.filter(g => g.attend.includes(m));
    const st = statsFor(list.filter(g => g.result));
    const rk = rankOf(m);
    const p = st.all.pct ?? 0;
    return `<div class="card pcard${rk === 0 && st.all.n ? ' top1' : ''}">${rk === 0 && st.all.n ? mImg('a2', 'top1-m') : ''}
      <div class="pc">
        <div class="ring"><svg viewBox="0 0 86 86" aria-hidden="true"><circle cx="43" cy="43" r="36" class="track"></circle><circle cx="43" cy="43" r="36" class="arc ${mc(m)}s" stroke-dasharray="${(C * p).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 43 43)"></circle></svg>${av(m, 'av big3d')}</div>
        <div>
          <div class="row between"><b style="font-size:17px">${esc(nameOf(m))}</b>${rk != null ? `<span class="medal ${MEDAL[rk]}">${rk === 0 ? '승률 1위' : rk + 1 + '위'}</span>` : ''}</div>
          <div class="row" style="gap:8px;align-items:baseline"><span class="num foil-text pctbig">${pct(st.all)}</span><span class="small muted">직관 ${list.filter(g => g.status !== 'canceled').length}경기</span></div>
          <div class="chips"><span class="c-w">${st.all.W}승</span><span class="c-l">${st.all.L}패</span><span class="c-d">${st.all.D}무</span></div>
        </div>
      </div>
      <div class="split"><div>대구(홈)<b>${pct(st.home)}</b>${wl(st.home)}</div><div>원정<b>${pct(st.away)}</b>${wl(st.away)}</div><div>예정<b>${list.filter(g => !g.result && g.status !== 'canceled').length}</b>경기</div></div>
    </div>`;
  }).join('');

  const fam = S.games.filter(g => g.attend.length && g.result);
  const together = S.games.filter(g => g.attend.length === memberIds().length && g.result);
  const team = record(done), famR = record(fam), togR = record(together);

  const f = S.statFilter;
  const shown = S.games.filter(g => g.attend.length && (f === 'all' || g.attend.includes(f)));
  // 맨 위 한마디: 가족 직관 성적에 맞춰 마스코트
  const yet = S.games.filter(g => g.attend.length && !g.result && g.status !== 'canceled').length;
  const [tp, tw, tt] = !famR.n
    ? ['sd3', '레니', yet ? `직관 예정 ${yet}경기! 첫 승리 같이 봐요` : '일정에서 경기를 눌러 첫 직관을 체크해요!']
    : famR.pct >= (team.pct ?? .5) ? ['a2', '블레오', `우리 직관 ${famR.n}경기 ${wl(famR)}! 우리가 가면 이겨요`]
    : ['sd4', '핑크레오', `우리 직관 ${famR.n}경기 ${wl(famR)}. 다음 직관엔 꼭 이겨요!`];
  const talk = mascotOn() ? `<div class="m-say stat-say">${mImg(tp)}<p><b>${tw}</b>${esc(tt)}</p></div>` : '';
  return $('#view').innerHTML = `
    ${talk}
    <div class="people">${people}</div>
    <section class="hero fam">
      <div class="shine" aria-hidden="true"></div>
      <div class="row between">
        <div><div class="eyebrow gold">FAMILY TOGETHER</div><div style="font-size:16px;font-weight:900;margin-top:4px">모두 함께 간 날</div>
          <div class="hero-sub">${togR.n}경기 · ${wl(togR)}</div>
          ${togR.pct != null && team.pct != null ? `<div class="small gold" style="margin-top:6px;font-weight:700">팀 전체 ${pct(team)}보다 ${togR.pct >= team.pct ? '+' : ''}${(togR.pct - team.pct).toFixed(3).replace('0.', '.')}</div>` : ''}</div>
        <div style="text-align:right">${mImg(togR.pct != null && togR.pct >= .5 ? 'a2' : 'sd2', 'fam-m')}<div class="num glow">${pct(togR)}</div>${togR.pct != null && togR.pct >= .5 ? '<div class="small gold" style="font-weight:700">승리 요정 ✦</div>' : ''}</div>
      </div>
    </section>
    <div class="card">
      <h2>우리 기록</h2>
      <table>
        <tr><th></th><th>경기</th><th>승</th><th>패</th><th>무</th><th>승률</th></tr>
        <tr><td class="t">누구라도 직관</td><td>${famR.n}</td><td>${famR.W}</td><td>${famR.L}</td><td>${famR.D}</td><td><b>${pct(famR)}</b></td></tr>
        <tr><td class="t">모두 함께 직관</td><td>${togR.n}</td><td>${togR.W}</td><td>${togR.L}</td><td>${togR.D}</td><td><b>${pct(togR)}</b></td></tr>
        <tr><td class="t">팀 전체 (비교)</td><td>${team.n}</td><td>${team.W}</td><td>${team.L}</td><td>${team.D}</td><td>${pct(team)}</td></tr>
      </table>
      ${(() => { const paid = S.games.filter(g => g.price && g.attend.length && g.status !== 'canceled'), sum = paid.reduce((t, g) => t + g.price, 0);
        return sum ? `<div class="tix-sum">🎟️ 티켓값 <b class="num">${sum.toLocaleString('ko-KR')}원</b><span class="small muted">${paid.length}경기 · 경기당 ${Math.round(sum / paid.length).toLocaleString('ko-KR')}원</span></div>` : ''; })()}
    </div>
    <div class="card">
      <h2>직관 경기</h2>
      <div class="filters">${['all', ...memberIds()].map(x => `<button data-sf="${esc(x)}" class="${f === x ? 'on' : ''}">${x === 'all' ? '전체' : esc(nameOf(x))}</button>`).join('')}</div>
      <div class="list">${shown.map(listItem).join('') || '<div class="empty">' + mEmpty('sd2') + '아직 직관 기록이 없어요.<br>일정에서 경기를 눌러 직관 체크!</div>'}</div>
    </div>
    ${recapCard()}`;
}

/* ---------------- 순위 ---------------- */
// 삼성 상대 전적 (KBO 팀간 승패표)
const vsOf = (opp, st = S.standings) => { const v = st?.vs?.[opp]; if (!v) return null; const [w, l, d] = v.split('-').map(Number); return { w, l, d }; };
const vsTxt = r => `${r.w}승 ${r.l}패${r.d ? ` ${r.d}무` : ''}`;
function vsCard(st) {
  if (!st?.vs || !Object.keys(st.vs).length) return '';
  const teams = st.rows.map(r => r.team).filter(t => t !== '삼성' && st.vs[t]);
  return `<div class="card"><div class="row between"><h2 style="margin:0">삼성 상대 전적</h2><span class="small muted">${st.season}시즌</span></div>
    <div class="vs-list">${teams.map(t => { const r = vsOf(t, st), pct = r.w + r.l ? r.w / (r.w + r.l) : 0; return `
      <div class="vs-row">${logoOf(t, 'tlogo st-logo')}<b>${esc(t)}</b>
        <span class="vs-bar"><i style="width:${(pct * 100).toFixed(1)}%"></i></span>
        <span class="vs-rec num ${r.w > r.l ? 'up' : r.w < r.l ? 'down' : ''}">${vsTxt(r)}</span></div>`; }).join('')}</div>
    <p class="small muted" style="margin-bottom:0">막대는 삼성이 이긴 비율이에요 (무승부 제외)</p></div>`;
}
/* ---------------- 소식: 기사(네이버 스포츠 링크) · 구단 소식(공식 홈페이지) ---------------- */
const NEWS_TAGS = ['트레이드', 'FA', '영입', '계약', '연봉', '부상', '복귀', '선발', '신인', '방출', '은퇴', '코치', '감독', '결혼'];
function ago(s) {
  // "2026.12.19 10:23" 또는 "2026-12-19"
  const m = String(s).match(/(\d{4})[.-](\d{2})[.-](\d{2})(?:\D+(\d{2}):(\d{2}))?/);
  if (!m) return esc(s);
  const t = Date.UTC(+m[1], m[2] - 1, +m[3], (+m[4] || 0) - 9, +m[5] || 0), d = (Date.now() - t) / 60000;
  if (m[4] && d < 60) return `${Math.max(1, Math.round(d))}분 전`;
  if (m[4] && d < 1440) return `${Math.round(d / 60)}시간 전`;
  return `${+m[2]}/${+m[3]}`;
}
function newsFavs(text) {
  const P = S.players; if (!P) return [];
  const ids = new Set(memberIds().flatMap(m => Object.keys(store.data.fav?.[m] || {})));
  return [...ids].map(id => findPlayer(id)[0]).filter(p => p && p.name.length > 1 && text.includes(p.name));
}
function newsItem(x, club) {
  const text = x.t + ' ' + (x.sum || ''), favs = newsFavs(text), tags = NEWS_TAGS.filter(k => x.t.includes(k)).slice(0, 2);
  return `<button class="nitem ${favs.length ? 'nfav' : ''}" data-news="${esc(x.id)}">
    ${x.img ? `<img class="nthumb" src="${esc(x.img)}" alt="" loading="lazy" onload="if(this.naturalHeight>this.naturalWidth)this.classList.add('tall')" onerror="this.remove()">` : ''}
    <span class="grow"><b>${esc(x.t)}</b>
      ${club && x.sum ? `<small class="nsum">${esc(x.sum)}</small>` : ''}
      ${!club && x.sum ? `<small class="nsum">${esc(x.sum)}</small>` : ''}
      <small class="muted">${club ? '구단 소식' : esc(x.src)} · ${ago(club ? x.d : x.at)}
        ${favs.map(p => `<span class="ntag star">★ ${esc(p.name)}</span>`).join('')}${tags.map(k => `<span class="ntag">${esc(k)}</span>`).join('')}</small></span></button>`;
}
// 경기 중(시작 30분 전 ~ 5시간 뒤): 네이버 스포츠 실시간 중계로 바로 가기
const NAVER_TEAM = { 삼성: 'SS', SSG: 'SK', 두산: 'OB', KIA: 'HT', 키움: 'WO', 롯데: 'LT', NC: 'NC', KT: 'KT', 한화: 'HH', LG: 'LG' };
function liveLink(g) {
  if (!g?.time || g.date !== todayStr() || g.status === 'canceled' || g.result) return '';
  const [h, m] = g.time.split(':').map(Number), start = Date.UTC(+g.date.slice(0, 4), +g.date.slice(5, 7) - 1, +g.date.slice(8, 10), h - 9, m);
  const now = Date.now(); if (now < start - 30 * 60e3 || now > start + 5 * 3600e3) return '';
  const opp = NAVER_TEAM[g.opp]; if (!opp) return '';
  const id = `${g.date.replaceAll('-', '')}${g.home ? opp + 'SS' : 'SS' + opp}${g.dh > 1 ? g.dh : 0}${g.date.slice(0, 4)}`;
  const live = now >= start;
  return `<a class="live-btn" href="https://m.sports.naver.com/game/${id}/relay" target="_blank" rel="noopener"><i></i>${live ? 'LIVE · 실시간 중계 보기' : '곧 시작 · 중계 미리 열기'}</a>`;
}
// 기사 미리보기: 사진·제목·요약을 앱 안에서 먼저 보고, 원할 때만 원문(광고 많은 언론사 페이지)으로
function newsById(id) { const N = S.news || {}; const m = (N.media || []).find(x => x.id === id); if (m) return [m, false]; return [(N.club || []).find(x => x.id === id), true]; }
function renderNewsSheet() {
  const [x, club] = newsById(S.openNews);
  if (!x) return closeNews();
  const sheet = $('#sheet');
  sheet.innerHTML = `<div class="sheet nsheet" role="dialog" aria-label="기사 미리보기">
    <div class="grab"></div>
    ${x.img ? `<img class="nhero" src="${esc(x.img)}" alt="" onload="if(this.naturalHeight>this.naturalWidth)this.classList.add('tall')" onerror="this.remove()">` : ''}
    <div class="small muted">${club ? '삼성 라이온즈 구단 소식' : esc(x.src)} · ${ago(club ? x.d : x.at)}</div>
    <h3 class="sheet-title ntitle">${esc(x.t)}</h3>
    ${x.sum ? `<p class="nbody">${esc(x.sum)}</p>` : '<p class="nbody muted">요약이 없는 기사예요. 원문에서 확인해 주세요.</p>'}
    ${(() => { const f = newsFavs(x.t + ' ' + (x.sum || '')); return f.length ? `<div class="small" style="margin-top:8px">${f.map(p => `<span class="ntag star" style="margin:0 6px 0 0">★ ${esc(p.name)}</span>`).join('')}응원 선수가 나오는 기사예요</div>` : ''; })()}
    <div class="sec btnrow">
      <button class="btn line" id="closeNews">닫기</button>
      ${club || x.naver ? `<a class="btn" href="${esc(x.naver ? x.url : club ? chromeUrl(x.url) : readerUrl(x.url))}" target="_blank" rel="noopener">${x.naver ? '네이버 뉴스로 보기 ↗' : '원문 보기 ↗'}</a>`
        : `<a class="btn naver" href="${esc(x.nv || 'https://m.search.naver.com/search.naver?where=m_news&sm=mtb_jum&query=' + encodeURIComponent('"' + x.t.slice(0, 40) + '"'))}" target="_blank" rel="noopener"><b>N</b> 네이버에서 보기</a>`}
    </div>
    ${club || x.naver ? '' : `<p class="small muted" style="margin:10px 0 0">${x.nv ? '네이버뉴스 기사로 바로 열려요. 광고 적은 화면으로 읽을 수 있어요.' : '네이버 검색에서 같은 기사를 찾아 <b>네이버뉴스</b>를 누르면 광고 적은 화면으로 읽을 수 있어요.'}
      <a class="nlink" href="${esc(readerUrl(x.url))}" target="_blank" rel="noopener">언론사 원문 보기 ↗</a></p>`}
    ${!x.naver && !club && (IS_ANDROID || IN_SAMSUNG) ? `<p class="small muted" style="margin:6px 0 0">📖 원문은 삼성 인터넷으로 열려요. 주소창 옆 <b>읽기 모드</b> 아이콘을 누르면 광고 없이 볼 수 있어요.</p>` : ''}
  </div>`;
  sheet.hidden = false;
}
const IS_ANDROID = /Android/i.test(navigator.userAgent), IN_SAMSUNG = /SamsungBrowser/i.test(navigator.userAgent);
// 안드로이드: 구단 소식 원문은 크롬으로 열기(없으면 기본 브라우저로)
function chromeUrl(url) {
  if (!IS_ANDROID || !/^https?:\/\//.test(url)) return url;
  const scheme = url.split(':')[0];
  return `intent://${url.replace(/^https?:\/\//, '')}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
}
// 안드로이드: 원문을 삼성 인터넷으로 열기(없으면 기본 브라우저로)
function readerUrl(url) {
  if (!IS_ANDROID || IN_SAMSUNG || !/^https?:\/\//.test(url)) return url;
  const scheme = url.split(':')[0];
  return `intent://${url.replace(/^https?:\/\//, '')}#Intent;scheme=${scheme};package=com.sec.android.app.sbrowser;S.browser_fallback_url=${encodeURIComponent(url)};end`;
}
function closeNews() { S.openNews = null; const s = $('#sheet'); s.hidden = true; s.innerHTML = ''; }
function newsSheetClick(e) {
  if (e.target.id === 'sheet' || e.target.closest('#closeNews')) return closeNews();
}
function renderNews() {
  const N = S.news, media = N?.media || [], club = N?.club || [];
  if (!media.length && !club.length) {
    $('#view').innerHTML = `<div class="card"><h2>소식</h2><div class="empty">${mEmpty('sd3')}소식을 불러오는 중이에요.<br>하루 몇 번 자동으로 업데이트돼요.</div></div>`;
    return;
  }
  const tab = S.nTab === 'club' || !media.length ? 'club' : 'media';
  const list = tab === 'club' ? club : media;
  $('#view').innerHTML = `
    ${media.length && club.length ? `<div class="ptabs"><button data-ntab="media" class="${tab === 'media' ? 'on' : ''}">기사</button><button data-ntab="club" class="${tab === 'club' ? 'on' : ''}">구단 소식</button></div>` : club.length ? '<div class="fav-head"><b>구단 소식</b></div>' : ''}
    <div class="card nlist pswipe ${S.slide || ''}">${list.map(x => newsItem(x, tab === 'club')).join('')}</div>
    <p class="small muted" style="text-align:center">${tab === 'club' ? '출처: 삼성 라이온즈 공식 홈페이지' : (media[0]?.naver ? '출처: 네이버 뉴스' : '출처: 각 언론사') + ' · 누르면 미리보기가 열려요'} · ${new Date(N.updatedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 기준</p>`;
}

function renderStandings() {
  const st = S.standings;
  const rec = record(S.games);
  if (!st?.rows?.length) {
    $('#view').innerHTML = `<div class="card"><h2>KBO 팀 순위</h2><div class="empty">${mEmpty('sd3')}시즌이 시작되면 매일 자동으로 업데이트돼요.<br>${SEASON}시즌 개막: 3월 20일</div></div>
      <div class="card"><h2>삼성 시즌 성적 (기록 기준)</h2><div class="big">${rec.W}승 ${rec.L}패 ${rec.D}무</div></div>`;
    return;
  }
  $('#view').innerHTML = `<div class="card">
    <div class="row between"><h2 style="margin:0">KBO 팀 순위</h2><span class="small muted">${new Date(st.updatedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 기준</span></div>
    ${st.season && st.season !== SEASON ? `<p class="small muted">※ ${st.season}시즌 순위입니다 (${SEASON}시즌 개막 전)</p>` : ''}
    <div style="height:8px"></div>
    <table>
      <tr><th>순위</th><th style="text-align:left">팀</th><th>경기</th><th>승</th><th>패</th><th>무</th><th>승률</th><th>차</th><th>연속</th></tr>
      ${st.rows.map(r => `<tr class="${r.team === '삼성' ? 'me' : ''}"><td>${r.rank}</td><td class="t"><span class="st-team">${r.team === '삼성' ? '<img class="tlogo st-logo" src="icons/emblem.png" alt="">' : logoOf(r.team, 'tlogo st-logo')}${esc(r.team)}</span></td><td>${r.g}</td><td>${r.w}</td><td>${r.l}</td><td>${r.d}</td><td>${esc(r.pct)}</td><td>${esc(r.gb)}</td><td>${esc(r.streak || '')}</td></tr>`).join('')}
    </table>
    ${st.source ? `<p class="small muted">출처: ${esc(st.source)}</p>` : ''}
  </div>
  ${vsCard(st)}`;
}

/* ---------------- 선수 기록 ---------------- */
const HIT_COLS = ['AVG', 'HR', 'RBI', 'OBP', 'SLG', 'OPS', 'SB'];
const PIT_COLS = ['ERA', 'IP', 'W', 'L', 'SV', 'H', 'K', 'WHIP'];
const PIT_SORTS = ['ERA', 'IP', 'W', 'K', 'SV', 'H', 'WHIP'];
const HIT_RATE = ['AVG', 'OBP', 'SLG', 'OPS'], PIT_LOW = ['ERA', 'WHIP'];
const MIN_PA = 100, MIN_IP = 30;
// "155 2/3" → 155.667 (정렬용) / "155⅔" (표시용)
const ipNum = s => { const [a, b] = String(s).split(' '); let v = +a || 0; if (b) { const [n, d] = b.split('/'); v += n / d; } return v; };
const ipTxt = s => String(s).replace(/ ?([12])\/3/, (m, n) => n === '1' ? '⅓' : '⅔').replace(/^0(?=[⅓⅔])/, '');
const numOr = (x, d) => (x === '-' || x === '' || x == null ? d : +x);

// 선수 사진: KBO 홈페이지 사진(94×118). 그 시즌 사진이 없으면 전 시즌, 그것도 없으면 이름 첫 글자
const PHOTO = 'https://6ptotvmi5753.edge.naverncp.com/KBO_IMAGE/person/middle';
const PHOTO_FALLBACK = "if(!this.dataset.r){this.dataset.r=1;this.src=this.src.replace(/\\/(\\d{4})\\//,(m,y)=>'/'+(y-1)+'/')}else{this.remove()}";
const faceOf = (p, cls, season) => `<span class="${cls}"><img src="${PHOTO}/${season}/${esc(p.id)}.jpg" alt="" loading="lazy" onerror="${PHOTO_FALLBACK}"><i>${esc(p.name[0])}</i></span>`;

/* 선수 상세 기록 (선수를 누르면 아래에서 올라오는 화면) */
const HIT_DETAIL = [
  ['비율', [['AVG', '타율'], ['OBP', '출루율'], ['SLG', '장타율'], ['OPS', 'OPS'], ['RISP', '득점권'], ['PHBA', '대타']]],
  ['타격', [['G', '경기'], ['PA', '타석'], ['AB', '타수'], ['R', '득점'], ['H', '안타'], ['2B', '2루타'], ['3B', '3루타'], ['HR', '홈런'], ['TB', '루타'], ['RBI', '타점'], ['MH', '멀티히트']]],
  ['선구·삼진', [['BB', '볼넷'], ['IBB', '고의4구'], ['HBP', '사구'], ['SO', '삼진'], ['GDP', '병살'], ['SAC', '희생번트'], ['SF', '희생플라이'], ['BB/K', '볼삼비']]],
  ['주루', [['SB', '도루'], ['CS', '도루자'], ['SB%', '도루성공률']]],
];
const PIT_DETAIL = [
  ['비율', [['ERA', '평균자책'], ['WHIP', 'WHIP'], ['OAVG', '피안타율'], ['K/9', '9이닝 삼진'], ['BB/9', '9이닝 볼넷'], ['WPCT', '승률']]],
  ['기본', [['G', '경기'], ['IP', '이닝'], ['W', '승'], ['L', '패'], ['SV', '세이브'], ['H', '홀드'], ['BSV', '블론'], ['QS', 'QS'], ['CG', '완투'], ['SHO', '완봉']]],
  ['투구', [['TBF', '상대 타자'], ['NP', '투구 수'], ['HA', '피안타'], ['HR', '피홈런'], ['BB', '볼넷'], ['IBB', '고의4구'], ['HBP', '사구'], ['K', '삼진'], ['WP', '폭투'], ['BK', '보크'], ['R', '실점'], ['ER', '자책']]],
];
function playerVal(p, k, isHit) {
  const x = p.x || {};
  if (isHit) {
    if (k === 'BB/K') return x.SO ? ((x.BB || 0) / x.SO).toFixed(2) : '-';
    if (k === 'SB%') return x.SBP && x.SBP !== '-' ? Math.round(+x.SBP) + '%' : '-';
  } else {
    const ip = ipNum(p.IP);
    if (k === 'IP') return ipTxt(p.IP);
    if (k === 'K/9') return ip ? (p.K * 9 / ip).toFixed(2) : '-';
    if (k === 'BB/9') return ip ? ((x.BB || 0) * 9 / ip).toFixed(2) : '-';
  }
  return String(p[k] ?? x[k] ?? '-');
}
// 팀 내 순위 (비율 기록은 규정 타석·이닝 이상만)
function teamRank(p, k, isHit) {
  const P = S.players, rate = isHit ? HIT_RATE.includes(k) : PIT_LOW.includes(k);
  let list = isHit ? P.hitters : P.pitchers;
  if (rate) {
    if (isHit ? p.PA < MIN_PA : ipNum(p.IP) < MIN_IP) return '';
    list = list.filter(q => isHit ? q.PA >= MIN_PA : ipNum(q.IP) >= MIN_IP);
  }
  const v = q => isHit ? numOr(q[k], -1) : PIT_LOW.includes(k) ? -numOr(q[k], 99) : k === 'IP' ? ipNum(q.IP) : q[k];
  return `팀 ${1 + list.filter(q => v(q) > v(p)).length}위`;
}
// 최근 10경기 (최신 경기부터)
function recentHtml(p, isHit) {
  const R = p.recent || [];
  if (!R.length) return '';
  const sum = k => R.reduce((a, g) => a + (+g[k] || 0), 0);
  let head;
  if (isHit) {
    const ab = sum('AB'), h = sum('H');
    head = `${R.length}경기 <b class="num">${ab ? (h / ab).toFixed(3).replace(/^0/, '') : '-'}</b> · ${ab}타수 ${h}안타${sum('HR') ? ` · ${sum('HR')}홈런` : ''}${sum('RBI') ? ` · ${sum('RBI')}타점` : ''}`;
  } else {
    const ip = R.reduce((a, g) => a + ipNum(g.IP), 0), er = sum('ER');
    const cnt = t => R.filter(g => g.res === t).length;
    const wl = [['승', cnt('승')], ['패', cnt('패')], ['세', cnt('세')], ['홀', cnt('홀')]].filter(x => x[1]).map(([t, n]) => n + t).join(' ');
    head = `${R.length}경기${wl ? ' ' + wl : ''} · ERA <b class="num">${ip ? (er * 9 / ip).toFixed(2) : '-'}</b> · ${sum('SO')}K`;
  }
  const row = g => {
    const opp = `<span class="rg-date num">${esc(g.d.replace(/^0/, '').replace('.', '/').replace('/0', '/'))}</span>${logoOf(g.opp, 'tlogo rg-logo')}<span class="rg-opp">${g.home ? 'vs' : '@'} ${esc(g.opp)}</span>`;
    if (isHit) {
      const tags = [g.HR && `${g.HR > 1 ? g.HR : ''}홈런`, g['3B'] && '3루타', g['2B'] && `${g['2B'] > 1 ? g['2B'] : ''}2루타`, g.RBI && `${g.RBI}타점`, g.R && `${g.R}득점`, g.BB + g.HBP && `${g.BB + g.HBP}볼넷`, g.SB && `${g.SB}도루`, g.SO && `${g.SO}삼진`].filter(Boolean);
      const cls = g.HR ? 'hr' : g.H >= 2 ? 'multi' : g.H ? 'hit' : '';
      return `<div class="rg">${opp}<span class="rg-tags">${tags.slice(0, 3).map(t => `<i>${t}</i>`).join('')}</span><b class="rg-main num ${cls}">${g.H}<small>/${g.AB}</small></b></div>`;
    }
    const res = g.res ? `<span class="badge-res r-${{ 승: 'W', 패: 'L', 세: 'S', 홀: 'H' }[g.res] || 'x'}">${esc(g.res)}</span>` : '';
    return `<div class="rg">${opp}${res}<span class="rg-tags"><i>${g.H}피안타</i><i>${g.SO}K</i>${g.BB ? `<i>${g.BB}볼넷</i>` : ''}</span><b class="rg-main num ${g.ER === 0 ? 'zero' : g.ER >= 4 ? 'bad' : ''}">${esc(ipTxt(g.IP))}<small>이닝 ${g.ER}자책</small></b></div>`;
  };
  return `<div class="sec"><div class="row between"><span class="lbl" style="margin:0">최근 10경기</span><span class="small muted">${head}</span></div>
    <div class="rgs">${R.map(row).join('')}</div></div>`;
}
// 응원 선수: store.data.fav[가족][선수id] = true (가족 공유)
const favBy = id => memberIds().filter(m => store.data.fav?.[m]?.[id]);
const findPlayer = id => { const P = S.players; const h = P?.hitters.find(q => q.id === id); if (h) return [h, true];
  const t = P?.pitchers.find(q => q.id === id); return t ? [t, false] : [P?.others?.find(q => q.id === id), null]; };
// 기록 없는 선수(2군·신인 등) 한 줄 소개
const bornYear = p => p.born ? p.born.slice(0, 4) + '년생' : '';
const height = p => p.body?.match(/\d+cm/)?.[0] || '';
const profileLine = p => [p.pos, bornYear(p), height(p)].filter(Boolean).join(' · ');
function favStrip() {
  const ids = [...new Set(memberIds().flatMap(m => Object.keys(store.data.fav?.[m] || {})))];
  const items = ids.map(findPlayer).filter(([p]) => p);
  if (!items.length) return `<div class="fav-empty small muted">☆ 선수를 눌러 <b>응원 선수</b>로 고르면 여기 모아서 보여줘요</div>`;
  return `<div class="favs">${items.map(([p, isHit]) => `
    <button class="fav" data-pid="${esc(p.id)}">
      ${faceOf(p, 'pface', S.players.season)}
      <b>${esc(p.name)}</b>
      <span class="num">${isHit === null ? esc(p.pos) : isHit ? `${esc(p.AVG)} · ${p.HR}HR` : `${esc(p.ERA)} · ${p.W}W`}</span>
      <span class="dots">${dotsOf(favBy(p.id))}</span>
    </button>`).join('')}</div>`;
}
// 1군 기록이 없는 선수: 프로필만
function renderProfileSheet(p) {
  const P = S.players, kst = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const age = p.born ? +kst.slice(0, 4) - +p.born.slice(0, 4) - (kst.slice(5) < p.born.slice(5) ? 1 : 0) : null;  // 만 나이
  const rows = [['포지션', p.pos], ['소속', p.farm ? '삼성 라이온즈 퓨처스 (경산)' : '삼성 라이온즈 (1군 등록)'], ['생년월일', p.born ? `${p.born.replace(/-/g, '.')} (만 ${age}세)` : ''], ['체격', p.body], ['출신교', p.school]].filter(([, v]) => v);
  const sheet = $('#sheet');
  sheet.innerHTML = `<div class="sheet psheet" role="dialog" aria-label="${esc(p.name)} 프로필">
    <div class="grab"></div>
    <div class="phead">
      ${faceOf(p, 'pface big', P.season)}
      <div class="grow">
        <div class="small muted">삼성 라이온즈 · ${esc(p.pos)}${p.farm ? ' · 경산(2군)' : ''}</div>
        <h3 class="sheet-title">${p.no ? `<span class="pno num">${esc(p.no)}</span>` : ''}${esc(p.name)}</h3>
        <div class="small muted">아직 1군 기록이 없어요</div>
      </div>
    </div>
    <div class="fav-row">
      <button class="fav-btn ${favBy(p.id).includes(S.me) ? 'on' : ''}" id="favBtn">${favBy(p.id).includes(S.me) ? `★ ${esc(nameOf(S.me))}의 응원 선수` : `☆ ${esc(nameOf(S.me))} 응원 선수로`}</button>
      ${favBy(p.id).filter(m => m !== S.me).map(m => `<span class="fav-who">${av(m, 'av sm')}${esc(nameOf(m))}도 응원해요</span>`).join('')}
    </div>
    <div class="sec"><span class="lbl">프로필</span>
      <div class="prof">${rows.map(([k, v]) => `<div><small>${k}</small><b>${esc(v)}</b></div>`).join('')}</div>
    </div>
    <p class="small muted" style="text-align:center;margin-top:14px">1군 경기에 나오면 기록이 자동으로 생겨요 · 출처: ${esc(P.source || 'KBO 공식 홈페이지')}</p>
    <div class="sec"><button class="btn" id="closePlayer">닫기</button></div>
  </div>`;
  sheet.hidden = false;
}
function openPlayer(id) { S.openPlayer = id; renderPlayerSheet(); }
function closePlayer() { S.openPlayer = null; const s = $('#sheet'); s.hidden = true; s.innerHTML = ''; }
function renderPlayerSheet() {
  const P = S.players; if (!P) return;
  const [p, isHit] = findPlayer(S.openPlayer);
  if (!p) return closePlayer();
  if (isHit === null) return renderProfileSheet(p);
  const keys = isHit ? ['AVG', 'HR', 'RBI', 'OPS'] : ['ERA', 'W', 'K', 'WHIP'];
  const sheet = $('#sheet');
  sheet.innerHTML = `<div class="sheet psheet" role="dialog" aria-label="${esc(p.name)} 기록">
    <div class="grab"></div>
    <div class="phead">
      ${faceOf(p, 'pface big', P.season)}
      <div class="grow">
        <div class="small muted">삼성 라이온즈 · ${isHit ? '타자' : '투수'} · ${P.season}시즌${p.left ? ' · <b>지금 등록 명단에 없어요</b>' : ''}</div>
        <h3 class="sheet-title">${p.no ? `<span class="pno num">${esc(p.no)}</span>` : ''}${esc(p.name)}</h3>
        <div class="small muted">${isHit ? `${p.G}경기 · ${p.PA}타석` : `${p.G}경기 · ${ipTxt(p.IP)}이닝`}</div>
      </div>
    </div>
    <div class="fav-row">
      <button class="fav-btn ${favBy(p.id).includes(S.me) ? 'on' : ''}" id="favBtn">${favBy(p.id).includes(S.me) ? `★ ${esc(nameOf(S.me))}의 응원 선수` : `☆ ${esc(nameOf(S.me))} 응원 선수로`}</button>
      ${favBy(p.id).filter(m => m !== S.me).map(m => `<span class="fav-who">${av(m, 'av sm')}${esc(nameOf(m))}도 응원해요</span>`).join('')}
    </div>
    <div class="pkeys">${keys.map(k => `<div><small>${k}</small><b class="num">${esc(playerVal(p, k, isHit))}</b><em>${teamRank(p, k, isHit)}</em></div>`).join('')}</div>
    ${recentHtml(p, isHit)}
    ${(isHit ? HIT_DETAIL : PIT_DETAIL).map(([title, items]) => `
      <div class="sec"><span class="lbl">${title}</span>
        <div class="pgrid">${items.map(([k, ko]) => `<div><small>${k}</small><b class="num">${esc(playerVal(p, k, isHit))}</b><em>${ko}</em></div>`).join('')}</div>
      </div>`).join('')}
    <p class="small muted" style="text-align:center;margin-top:14px">출처: ${esc(P.source || 'KBO 공식 홈페이지')} · 비율 기록 팀 순위는 ${isHit ? `${MIN_PA}타석` : `${MIN_IP}이닝`} 이상</p>
    <div class="sec"><button class="btn" id="closePlayer">닫기</button></div>
  </div>`;
  sheet.hidden = false;
}
function playerSheetClick(e) {
  if (e.target.id === 'sheet' || e.target.closest('#closePlayer')) return closePlayer();
  if (e.target.closest('#favBtn')) {
    const id = S.openPlayer, on = !favBy(id).includes(S.me);
    return save({ fav: { [S.me]: { [id]: on ? true : null } } }, on ? `${nameOf(S.me)}의 응원 선수 ★` : '응원 선수 해제');
  }
}

function othersHtml(isHit) {
  const o = (S.players.others || []).filter(p => (p.pos === '투수') !== isHit)
    .sort((a, b) => a.farm - b.farm || (+a.no || 999) - (+b.no || 999));
  if (!o.length) return '';
  return `<div class="row between plist-head"><b>기록 없는 ${isHit ? '타자' : '투수'} ${o.length}명</b><span class="small muted">2군·신인 등 1군 기록 전</span></div>
    <div class="card plist others">${o.map(p => `
      <button class="orow" data-pid="${esc(p.id)}">
        <span class="pface-wrap">${faceOf(p, 'pface', S.players.season)}<span class="pno num">${p.no ? esc(p.no) : '-'}</span></span>
        <span class="grow"><b class="pn">${esc(p.name)}</b>${p.farm ? '<span class="farm">경산</span>' : ''}${favBy(p.id).length ? `<span class="dots fav-dots">${dotsOf(favBy(p.id))}</span>` : ''}
          <small class="muted">${esc(profileLine(p))}</small></span>
      </button>`).join('')}
    </div>`;
}
function renderPlayers() {
  const P = S.players;
  if (!P?.hitters?.length && !P?.pitchers?.length) {
    $('#view').innerHTML = `<div class="card"><h2>선수 기록</h2><div class="empty">${mEmpty('sd1')}선수 기록을 불러오는 중이에요.<br>시즌이 시작되면 매일 자동으로 업데이트돼요.</div></div>`;
    return;
  }
  const isHit = S.pTab !== 'pit';
  const sorts = isHit ? HIT_COLS : PIT_SORTS, cols = isHit ? HIT_COLS : PIT_COLS;
  const sort = sorts.includes(S.pSort) ? S.pSort : sorts[0];
  let list = (isHit ? P.hitters : P.pitchers).map(p => ({ ...p, ip: ipNum(p.IP) }));
  let note = '';
  if (isHit && HIT_RATE.includes(sort)) { list = list.filter(p => p.PA >= MIN_PA); note = `${MIN_PA}타석 이상`; }
  if (!isHit && PIT_LOW.includes(sort)) { list = list.filter(p => p.ip >= MIN_IP); note = `${MIN_IP}이닝 이상`; }
  const key = p => isHit ? (HIT_RATE.includes(sort) ? numOr(p[sort], -1) : p[sort])
    : PIT_LOW.includes(sort) ? -numOr(p[sort], 99) : sort === 'IP' ? p.ip : p[sort];
  list.sort((a, b) => key(b) - key(a) || (isHit ? b.PA - a.PA : b.ip - a.ip));
  const show = (p, k) => k === 'IP' ? ipTxt(p.IP) : String(p[k] ?? '-');
  const medals = ['gold', 'silver', 'bronze'];
  const no = p => p.no ? esc(p.no) : '-';
  const face = (p, cls) => faceOf(p, cls, P.season);
  const seasonNote = P.season !== SEASON ? `<p class="small muted" style="margin:0 2px 10px">※ ${P.season}시즌 기록이에요. ${SEASON}시즌이 개막하면 자동으로 바뀌어요.</p>` : '';
  $('#view').innerHTML = `<div class="pswipe ${S.slide || ''}">
    <div class="ptabs"><button data-ptab="hit" class="${isHit ? 'on' : ''}">타자</button><button data-ptab="pit" class="${isHit ? '' : 'on'}">투수</button></div>
    <div class="fav-head"><b>우리 응원 선수</b></div>
    ${favStrip()}
    <div class="psorts">${sorts.map(k => `<button data-psort="${k}" class="num ${k === sort ? 'on' : ''}">${k}</button>`).join('')}</div>
    ${seasonNote}
    <div class="podium">${list.filter(p => !p.left).slice(0, 3).map((p, i) => `
      <button class="medal-card ${medals[i]}" data-pid="${esc(p.id)}"><span class="shine" aria-hidden="true"></span>
        <small>${medals[i].toUpperCase()}</small>
        ${face(p, 'mface')}
        <b class="pname"><span class="num">#${no(p)}</span>${esc(p.name)}</b>
        <strong class="num">${esc(show(p, sort))}</strong><small>${sort}</small>
      </button>`).join('')}</div>
    <div class="row between plist-head"><b>${isHit ? '타자' : '투수'} ${list.length}명</b><span class="small muted">${note ? note + ' · ' : ''}${new Date(P.updatedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 기준</span></div>
    <div class="card plist">${list.map((p, i) => `
      <button class="prow ${p.left ? 'left' : ''}" data-pid="${esc(p.id)}">
        <div class="ptop">
          <span class="prank num ${i < 3 ? 'lead' : ''}">${i + 1}</span>
          <span class="pface-wrap">${face(p, 'pface')}<span class="pno num">${no(p)}</span></span>
          <b class="pn">${esc(p.name)}</b>${p.left ? '<span class="farm left">팀 떠남</span>' : ''}${favBy(p.id).length ? `<span class="dots fav-dots">${dotsOf(favBy(p.id))}</span>` : ''}<small class="muted">${p.G}G</small>
          <span class="pval"><b class="num">${esc(show(p, sort))}</b><small>${sort}</small></span>
        </div>
        <div class="pstats" style="grid-template-columns:repeat(${cols.length},minmax(0,1fr))">${cols.map(k => `<div class="${k === sort ? 'on' : ''}"><small>${k}</small><b class="num">${esc(show(p, k))}</b></div>`).join('')}</div>
      </button>`).join('')}
    </div>
    ${othersHtml(isHit)}
    <p class="small muted" style="text-align:center">출처: ${esc(P.source || 'KBO 공식 홈페이지')}</p></div>`;
}

/* ---------------- 설정 ---------------- */
/* ---------------- 알림 (Web Push) ----------------
   서명 키(VAPID)는 처음 켜는 가족 기기가 만들어 가족 공유 데이터(pushKey)에 저장하고,
   각 기기의 구독 정보는 push.<기기id> 에 저장한다. 보내는 건 GitHub Actions(scripts/update.mjs). */
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const pushId = () => localStorage.getItem('lions2027:pushId') || (localStorage.setItem('lions2027:pushId', Math.random().toString(36).slice(2, 12)), localStorage.getItem('lions2027:pushId'));
const myPush = () => store.data.push?.[pushId()];
async function ensurePushKey() {
  if (store.data.pushKey?.pub) return store.data.pushKey.pub;
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const jwk = await crypto.subtle.exportKey('jwk', k.privateKey);
  const pub = b64u(new Uint8Array([4, ...unb64u(jwk.x), ...unb64u(jwk.y)]));
  await store.patch({ pushKey: { pub, priv: jwk.d } });
  return pub;
}
async function enablePush() {
  if (await Notification.requestPermission() !== 'granted') return toast('알림이 허용되지 않았어요. 휴대폰 설정에서 허용해 주세요');
  const pub = await ensurePushKey();
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && b64u(sub.options.applicationServerKey) !== pub) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(pub) });
  const j = sub.toJSON();
  await save({ push: { [pushId()]: { member: S.me, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, pre: myPush()?.pre ?? true, result: myPush()?.result ?? true, ticket: myPush()?.ticket ?? true, fav: myPush()?.fav ?? true, at: new Date().toISOString() } } }, '🔔 알림을 켰어요');
}
async function disablePush() {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  await sub?.unsubscribe();
  await save({ push: { [pushId()]: null } }, '알림을 껐어요');
}
function pushCardBody() {
  if (!FIREBASE_CONFIG || store.mode === 'local') return '<p class="small muted">알림은 그룹 공유(Firebase)가 연결돼 있어야 쓸 수 있어요.</p>';
  if (isIOS() && !isStandalone()) return '<p class="small">아이폰은 <b>홈 화면에 추가한 앱</b>에서만 알림을 받을 수 있어요. 위 "앱 설치"로 홈 화면에 추가한 뒤, 그 앱에서 알림을 켜 주세요.</p>';
  if (!pushSupported()) return '<p class="small muted">이 브라우저는 알림을 지원하지 않아요.</p>';
  const me = myPush(), on = !!me && Notification.permission === 'granted';
  const others = Object.values(store.data.push || {}).filter(x => x !== me).map(x => x.member);
  return `<p class="small">경기가 있는 날 <b>오후 1시쯤 경기 안내</b>(시간·선발투수·직관 멤버)와 <b>경기가 끝나면 결과</b>를 보내 드려요. 직관 체크한 경기는 <b>7일 전 오전 9시에 예매 알림</b>(11시 예매 오픈)도 와요. ⭐ 응원 선수가 홈런·3안타·승리·세이브를 기록하면 그 선수를 고른 사람에게 알려 드려요.</p>
    ${on ? `<div class="seg push-opts">
        <button data-pushopt="pre" class="${me.pre !== false ? 'on' : ''}">${me.pre !== false ? '✓ ' : ''}경기 안내</button>
        <button data-pushopt="result" class="${me.result !== false ? 'on' : ''}">${me.result !== false ? '✓ ' : ''}경기 결과</button>
        <button data-pushopt="ticket" class="${me.ticket !== false ? 'on' : ''}">${me.ticket !== false ? '✓ ' : ''}예매 알림</button>
        <button data-pushopt="fav" class="${me.fav !== false ? 'on' : ''}">${me.fav !== false ? '✓ ' : ''}응원 선수 활약</button>
      </div>
      <button class="btn line" id="pushOff" style="margin-top:10px">이 기기 알림 끄기</button>`
    : `<button class="btn" id="pushOn">🔔 이 기기에서 알림 받기</button>`}
    ${others.length ? `<p class="small muted" style="margin-bottom:0">알림 받는 다른 기기: ${[...new Set(others)].map(esc).join(', ')}</p>` : ''}`;
}

function renderSettings() {
  $('#view').innerHTML = `
    ${familyCards('group')}
    <div class="card"><h2>디자인</h2>
      <div class="seg">
        <button data-theme-set="light" class="${prefs.theme !== 'dark' ? 'on' : ''}">☀︎ 라이트 (화이트 블루)</button>
        <button data-theme-set="dark" class="${prefs.theme === 'dark' ? 'on' : ''}">☾ 다크 (네이비 블루)</button>
      </div>
      ${MASCOT_FILES ? `<div class="lbl2" style="margin-top:14px">마스코트 (블레오 패밀리)</div>
      <div class="seg">
        <button data-mascot="on" class="${mascotOn() ? 'on' : ''}">보이기</button>
        <button data-mascot="off" class="${mascotOn() ? '' : 'on'}">숨기기</button>
      </div>` : ''}
    </div>
    <div class="card"><h2>알림</h2>${pushCardBody()}</div>
    <div class="card"><h2>나는…</h2>
      ${whoGrid()}
    </div>
    ${familyCards()}
    <div class="card"><h2>앱 설치</h2>${installCardBody()}</div>
    <div class="card"><h2>동기화</h2>
      <p class="small">${esc(syncText())}</p>
      ${FIREBASE_CONFIG ? (store.status !== 'login' ? '<button class="btn line" id="logout">로그아웃</button>' : '')
        : '<p class="small muted">아직 그룹 공유(Firebase)가 연결되지 않아 이 기기에만 저장돼요. README의 "Firebase 연결" 안내를 따라 설정하면 멤버 모두 같은 기록을 봅니다.</p>'}
    </div>
    <div class="card"><h2>자동 업데이트</h2>
      <p class="small">경기 결과와 KBO 순위는 매일 밤 자동으로 가져와요. 직접 입력한 결과가 있으면 그게 우선이에요.</p>
      <p class="small muted">마지막 확인: ${S.upd?.checkedAt ? new Date(S.upd.checkedAt).toLocaleString('ko-KR') : '아직 없음'}</p>
      ${S.upd?.jobs ? `<div class="jobs">${Object.entries(S.upd.jobs).map(([k, j]) => `<div class="job ${j.ok ? 'ok' : hoursSince(j.lastOk) > STALE_H ? 'bad' : 'warn'}"><b>${JOB_NAME[k] || esc(k)}</b><span>${j.ok ? '정상' : '실패'}${j.lastOk ? ` · 마지막 성공 ${shortTime(j.lastOk)}` : ''}</span></div>`).join('')}</div>` : ''}
      ${staleText() ? '<p class="small" style="color:var(--lose)">⚠️ KBO 홈페이지가 바뀌었거나 GitHub 자동 실행이 멈췄을 수 있어요. Claude에게 "업데이트가 멈췄어"라고 알려 주세요.</p>' : ''}
      <button class="btn ghost" id="reload">지금 새로고침</button>
    </div>
    <div class="card"><h2>백업</h2>
      <div class="row"><button class="btn line" id="export">내보내기</button><button class="btn line" id="import">가져오기</button></div>
      <input type="file" id="importFile" accept="application/json" hidden>
    </div>
    <p class="small muted" style="text-align:center">2027 KBO 대진표 기준 · 경기 일정은 변경될 수 있습니다</p>`;
}

/* ---------------- 이벤트 ---------------- */
/* 달력 좌우로 넘기기 */
function goMonth(m) {
  const MONTH_SEQ = monthSeq(), from = MONTH_SEQ.indexOf(S.month), to = MONTH_SEQ.indexOf(m);
  if (to < 0 || m === S.month) return;
  S.month = m; S.slide = to > from ? 'from-r' : 'from-l';
  render(); S.slide = null;
  document.querySelector('.months .on')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
}
function goPTab(to) {
  const from = S.pTab === 'pit' ? 'pit' : 'hit';
  if (from === to) return;
  S.pTab = to; S.pSort = null; S.slide = to === 'pit' ? 'from-r' : 'from-l';
  render(); S.slide = null;
}
// 폰 뒤로가기 = 열려 있는 시트(기사·경기·선수) 닫기
let sheetHist = false;
new MutationObserver(() => {
  const open = !$('#sheet').hidden;
  if (open && !sheetHist) { history.pushState({ sheet: 1 }, ''); sheetHist = true; }
  else if (!open && sheetHist) { sheetHist = false; history.back(); }
}).observe($('#sheet'), { attributes: true, attributeFilter: ['hidden'] });
addEventListener('popstate', () => {
  if (!sheetHist || $('#sheet').hidden) return;
  sheetHist = false;
  if (S.openNews) return closeNews();
  if (S.openPlayer) return closePlayer();
  const g = S.openKey && S.games.find(x => x.key === S.openKey);
  if (g) return saveMemoAndClose(g);
  closeSheet();
});
let swipe = null, swiped = false;
// 화면 좌우 스와이프: 탭 안에서 넘길 게 있으면 그걸 넘기고(일정 월 · 선수 타자↔투수 · 소식 기사↔구단 소식),
// 끝에 닿았거나 넘길 게 없는 탭이면 아래 탭(일정·선수·순위·소식·직관·설정)으로 넘어간다
const TAB_SEQ = ['schedule', 'players', 'standings', 'news', 'stats', 'settings'];
function goTab(to, dir) {
  if (!TAB_SEQ.includes(to) || to === S.tab) return;
  if (to === 'schedule') S.month = null;  // 일정 탭에 들어오면 이번 달부터
  S.tab = to; localStorage.setItem('lions2027:tab', to); window.scrollTo(0, 0); render();
  const v = $('#view'); v.classList.remove('from-r', 'from-l'); void v.offsetWidth; v.classList.add(dir > 0 ? 'from-r' : 'from-l');
  setTimeout(() => v.classList.remove('from-r', 'from-l'), 320);
}
// 옆으로 스크롤되는 줄(월 버튼·응원 선수·정렬·표 등) 안에서 민 건 스와이프로 치지 않는다
function inHScroll(el) {
  for (; el && el.id !== 'view'; el = el.parentElement) {
    const ox = getComputedStyle(el).overflowX;
    if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 2) return true;
  }
  return false;
}
document.addEventListener('touchstart', e => {
  const t = e.touches[0];
  const ok = e.touches.length === 1 && $('#sheet').hidden && e.target.closest('#view') && store.status !== 'login' && !S.joining && S.me && memberIds().includes(S.me)
    && TAB_SEQ.includes(S.tab) && !e.target.closest('input, textarea, select, .favs, .psorts') && !inHScroll(e.target);
  swipe = ok ? { x: t.clientX, y: t.clientY, at: Date.now(), tab: S.tab } : null;
}, { passive: true });
document.addEventListener('touchend', e => {
  if (!swipe) return;
  const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  const ok = Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - swipe.at < 800;
  const sw = swipe; swipe = null;
  if (!ok || sw.tab !== S.tab) return;
  const dir = dx < 0 ? 1 : -1;
  swiped = true; setTimeout(() => { swiped = false; }, 400);  // 넘기면서 칸이 눌리지 않게
  if (S.tab === 'news' && S.news?.media?.length) {
    const cur = S.nTab === 'club' ? 'club' : 'media', to = dir > 0 ? 'club' : 'media';
    if (cur !== to) { S.nTab = to; S.slide = dir > 0 ? 'from-r' : 'from-l'; render(); S.slide = null; return; }
  } else if (S.tab === 'players') {
    const cur = S.pTab === 'pit' ? 'pit' : 'hit', to = dir > 0 ? 'pit' : 'hit';
    if (cur !== to) return goPTab(to);
  } else if (S.tab === 'schedule') {
    const seq = monthSeq(), i = seq.indexOf(S.month) + dir;
    if (i >= 0 && i < seq.length) return goMonth(seq[i]);
  }
  // 끝 탭에서 더 밀면 반대쪽 끝으로 (설정 → 일정, 일정 → 설정)
  goTab(TAB_SEQ[(TAB_SEQ.indexOf(S.tab) + dir + TAB_SEQ.length) % TAB_SEQ.length], dir);
}, { passive: true });

document.addEventListener('click', async e => {
  if (swiped) { e.preventDefault(); return; }
  const pt = e.target.closest('[data-party]');
  if (pt) { const g = S.games.find(x => x.key === pt.dataset.party); if (g) celebrate(g); return; }
  if (e.target.closest('#sheet')) return S.openNews ? newsSheetClick(e) : S.openPlayer ? playerSheetClick(e) : sheetClick(e);
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.action === 'install') { installPrompt?.prompt(); installPrompt?.userChoice.finally(() => { installPrompt = null; render(); }); return; }
  if (b.dataset.action === 'open-ext') return openExternally();
  if (b.dataset.action === 'guide-ios') return installGuide('ios');
  if (b.dataset.action === 'guide-android') return installGuide('android');
  if (b.dataset.action === 'install-hide') { prefs.installHidden = true; savePrefs(); toast('설정 → 앱 설치에서 언제든 설치할 수 있어요'); return render(); }
  if (b.dataset.tab) { if (b.dataset.tab === 'schedule') S.month = null; S.tab = b.dataset.tab; localStorage.setItem('lions2027:tab', S.tab); window.scrollTo(0, 0); return render(); }
  if (b.id === 'meBtn') { S.me = null; return render(); }
  if (b.dataset.join) { if (b.dataset.join !== 'new' && !canEdit(b.dataset.join)) return; S.joining = b.dataset.join; S.joinName = null; S.joinColor = null; window.scrollTo(0, 0); return render(); }
  if (b.dataset.color) { S.joinColor = +b.dataset.color; return renderJoin(); }
  if (b.id === 'joinDel') return joinDelete();
  if (b.id === 'joinCancel') { if (members().length) S.joining = null; return render(); }
  if (b.id === 'joinOk') return joinSave();
  if (b.id === 'invShare') return shareInvite();
  if (b.id === 'invCopy') { await navigator.clipboard?.writeText(store.data.invite || ''); return toast('코드를 복사했어요'); }
  if (b.id === 'codeChange') return isOwner() && changeCode();
  if (b.id === 'passOwner') { S.passOwner = true; return render(); }
  if (b.id === 'passOwnerCancel') { S.passOwner = false; return render(); }
  if (b.dataset.ownerTo) return passOwner(b.dataset.ownerTo);
  if (b.dataset.me) { S.me = b.dataset.me; localStorage.setItem('lions2027:me', S.me); if (myPush() && myPush().member !== S.me) save({ push: { [pushId()]: { member: S.me } } }); claimOwner(); toast(`안녕하세요, ${nameOf(S.me)}님!`); return render(); }
  if (b.dataset.month) return goMonth(+b.dataset.month);
  if (b.dataset.go) {
    const g = S.games.find(x => x.key === b.dataset.go); if (!g) return;
    const on = !g.attend.includes(S.me);
    return save({ g: { [g.key]: { attend: { [S.me]: on ? true : null } } } }, on ? `${nameOf(S.me)} 직관 ✓` : `${nameOf(S.me)} 직관 취소`);
  }
  if (b.dataset.key) return openSheet(b.dataset.key);
  if (b.dataset.pid) return openPlayer(b.dataset.pid);
  if (b.dataset.mascot) { prefs.mascot = b.dataset.mascot === 'on'; savePrefs(); applyTheme(); return render(); }
  if (b.dataset.themeSet) { prefs.theme = b.dataset.themeSet; savePrefs(); applyTheme(); return render(); }
  if (b.dataset.sf) { S.statFilter = b.dataset.sf; return render(); }
  if (b.dataset.recap) { S.recapSel = b.dataset.recap; return render(); }
  if (b.id === 'recapMake') return openRecap();
  if (b.dataset.ptab) return goPTab(b.dataset.ptab);
  if (b.dataset.ntab) { S.nTab = b.dataset.ntab; return render(); }
  if (b.dataset.news) { S.openNews = b.dataset.news; return renderNewsSheet(); }
  if (b.dataset.psort) { S.pSort = b.dataset.psort; return render(); }
  if (b.id === 'logout') { if (confirm('로그아웃할까요?')) await store.logout(); return; }
  if (b.id === 'reload') { await loadAuto(); return toast('새로고침 완료'); }
  if (b.id === 'pushOn') { try { await enablePush(); } catch (err) { toast('알림 켜기 실패: ' + err.message); } return; }
  if (b.id === 'pushOff') { await disablePush(); return; }
  if (b.dataset.pushopt) { const k = b.dataset.pushopt; return save({ push: { [pushId()]: { [k]: myPush()?.[k] === false } } }); }
  if (b.id === 'export') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([store.exportJSON()], { type: 'application/json' }));
    a.download = `lions2027-backup-${todayStr()}.json`; a.click(); return;
  }
  if (b.id === 'import') return $('#importFile').click();
});
document.addEventListener('change', async e => {
  if (e.target.id === 'importFile' && e.target.files[0]) {
    try { await store.importJSON(await e.target.files[0].text()); toast('가져오기 완료'); }
    catch { toast('파일을 읽을 수 없어요'); }
  }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadAuto(); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
render();
store.init().catch(e => { store.status = 'error:' + (e.code || 'init'); render(); });
loadAuto();
