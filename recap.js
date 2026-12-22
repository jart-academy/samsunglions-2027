// 직관 결산 카드: 시즌·월간 기록을 1080×1350 이미지(캔버스)로 그린다
import { record } from './games.js';

const PAL = ['#2f6fd0', '#e0457f', '#e98a14', '#1f9d6b', '#7b4fd6', '#1aa3b5', '#d23a3a', '#8a5a2b'];
const W = 360, H = 450, SC = 3;
const KR = '"Noto Sans KR", "Apple SD Gothic Neo", sans-serif';
const NUM = '"Barlow Condensed", "Noto Sans KR", sans-serif';
const MON = ['', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const pctTxt = r => r.pct == null ? '-' : r.pct.toFixed(3).replace(/^0/, '');
const wl = r => `${r.W}승 ${r.L}패${r.D ? ` ${r.D}무` : ''}`;
const md = d => { const [, m, dd] = d.split('-').map(Number); return `${m}/${dd} (${'일월화수목금토'[new Date(d + 'T00:00:00Z').getUTCDay()]})`; };
const img = src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

// 기록 계산 ----------------------------------------------------------------
export function recapData({ games, members, month, season }) {
  const inScope = g => !month || +g.date?.slice(5, 7) === month;
  const scope = games.filter(g => g.date && inScope(g));
  const played = scope.filter(g => g.result);
  const fam = played.filter(g => g.attend.length);
  const ids = members.map(m => m.id);
  const per = members.map(m => ({ ...m, r: record(fam.filter(g => g.attend.includes(m.id))) }));
  const ranked = per.filter(p => p.r.n).sort((a, b) => b.r.pct - a.r.pct || b.r.W - a.r.W || b.r.n - a.r.n);
  const venues = {};
  for (const g of fam) venues[g.venue] = (venues[g.venue] || 0) + 1;
  const vTop = Object.entries(venues).sort((a, b) => b[1] - a[1]);
  const best = fam.filter(g => g.result === 'W' && g.our != null).sort((a, b) => (b.our - b.their) - (a.our - a.their) || b.our - a.our)[0];
  return {
    season, month, famR: record(fam), team: record(played),
    together: fam.filter(g => ids.every(id => g.attend.includes(id))).length,
    per, fairy: ranked[0] || null, vTop, best, cost: fam.reduce((t, g) => t + (g.price || 0), 0),
  };
}

// 그리기 ----------------------------------------------------------------
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }
function txt(c, s, x, y, { size = 12, weight = 700, color = '#fff', font = KR, align = 'left', spacing = 0, max } = {}) {
  c.font = `${weight} ${size}px ${font}`; c.fillStyle = color; c.textAlign = align; c.textBaseline = 'alphabetic';
  if ('letterSpacing' in c) c.letterSpacing = spacing + 'px';
  if (max) { while (c.measureText(s).width > max && s.length > 1) s = s.slice(0, -2) + '…'; }
  c.fillText(s, x, y);
  if ('letterSpacing' in c) c.letterSpacing = '0px';
  return c.measureText(s).width;
}
function goldText(c, s, x, y, size) {
  c.font = `800 ${size}px ${NUM}`; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  const g = c.createLinearGradient(0, y - size * .8, 0, y);
  g.addColorStop(0, '#e1eaf6'); g.addColorStop(.5, '#b4d2ed'); g.addColorStop(1, '#527fa6');
  c.fillStyle = '#0d2e59'; c.fillText(s, x, y + 3);
  c.fillStyle = g; c.fillText(s, x, y);
  return c.measureText(s).width;
}
function avatar(c, x, y, r, m) {
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = PAL[m.color % PAL.length] || PAL[0]; c.fill();
  txt(c, (m.name || '?')[0], x, y + r * .38, { size: r * 1.05, weight: 900, align: 'center' });
}
function statBox(c, x, y, w, label, value) {
  rr(c, x, y, w, 46, 12); c.fillStyle = 'rgba(255,255,255,.1)'; c.fill();
  c.strokeStyle = 'rgba(180,210,237,.38)'; c.lineWidth = 1; c.stroke();
  txt(c, label, x + 9, y + 16, { size: 10, weight: 500, color: '#d9e2ed' });
  txt(c, value, x + 9, y + 36, { size: 15, weight: 800, max: w - 16 });
}
function fairyPill(c, x, y, w, m, label) {
  const g = c.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, 'rgba(180,210,237,.97)'); g.addColorStop(1, 'rgba(180,210,237,.75)');
  rr(c, x, y, w, 30, 14); c.fillStyle = g; c.fill();
  avatar(c, x + 17, y + 15, 11, m);
  txt(c, label, x + 34, y + 20, { size: 12, weight: 800, color: '#0d2e59', max: w - 42 });
}

export async function drawRecap(d) {
  try { await Promise.all([document.fonts.load(`900 20px "Noto Sans KR"`), document.fonts.load(`500 12px "Noto Sans KR"`), document.fonts.load(`800 60px "Barlow Condensed"`)]); } catch {}
  const cv = document.createElement('canvas'); cv.width = W * SC; cv.height = H * SC;
  const c = cv.getContext('2d'); c.scale(SC, SC);
  const good = d.famR.pct == null || d.famR.pct >= .5;
  // 마스코트 이미지는 d.mascot 이 true 일 때만 (기본은 숨김, 이미지 없음)
  const [emb, m1, m2] = await Promise.all([img('icons/emblem.png'),
    d.mascot ? img(`icons/mascot/${d.month ? (good ? 'tuk' : 'sd4') : (good ? 'a2' : 'sd4')}.webp`) : null,
    d.mascot && !d.month ? img(`icons/mascot/${good ? 'sd2' : 'sd1'}.webp`) : null]);

  // 배경
  rr(c, 0, 0, W, H, 22); c.save(); c.clip();
  const bg = c.createRadialGradient(W * .85, 0, 10, W * .85, 0, H * 1.05);
  bg.addColorStop(0, '#407dcd'); bg.addColorStop(.45, '#205293'); bg.addColorStop(1, '#0b274c');
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  c.save(); c.translate(W / 2, H / 2); c.rotate(-25 * Math.PI / 180); c.fillStyle = 'rgba(255,255,255,.035)';
  for (let i = -30; i < 30; i++) c.fillRect(i * 28, -H, 14, H * 2);
  c.restore();

  // 머리
  const P = 20;
  if (emb) c.drawImage(emb, P, 22, 46, 46 * emb.height / emb.width);
  txt(c, d.month ? `${MON[d.month]} ${d.season} RECAP` : `${d.season} SEASON RECAP`, 76, 36, { size: 10, color: '#b4d2ed', spacing: 2.2 });
  txt(c, d.month ? `${d.month}월 직관 결산` : '우리 직관 결산', 76, 60, { size: 20, weight: 900 });

  // 큰 숫자
  const r = d.famR;
  const big = d.month ? (r.n ? `${r.W}-${r.L}${r.D ? '-' + r.D : ''}` : '0-0') : pctTxt(r);
  let fs = d.month ? 70 : 82;
  c.font = `800 ${fs}px ${NUM}`; const mw = c.measureText(big).width;
  if (mw > 170) fs = Math.max(44, Math.floor(fs * 170 / mw));
  const bw = goldText(c, big, P, 152, fs);
  txt(c, d.month ? `${d.month}월 우리 직관` : '우리 직관 승률', P + bw + 14, 128, { size: 11, color: '#d3deec', spacing: 1 });
  txt(c, d.month ? `${r.n}경기 · 승률 ${pctTxt(r)}` : `${r.n}경기 ${wl(r)}`, P + bw + 14, 150, { size: 15, weight: 800, max: W - P - bw - 30 });

  // 작은 상자 3개
  const bxW = (W - P * 2 - 12) / 3, by = 170;
  const t = d.team;
  if (d.month) {
    statBox(c, P, by, bxW, `팀 ${d.month}월 성적`, t.n ? `${t.W}-${t.L}${t.D ? '-' + t.D : ''}` : '-');
    statBox(c, P + bxW + 6, by, bxW, '직관 간 구장', d.vTop.length ? d.vTop.map(v => v[0]).slice(0, 3).join('·') : '-');
    statBox(c, P + (bxW + 6) * 2, by, bxW, '모두 함께', `${d.together}경기`);
  } else {
    statBox(c, P, by, bxW, '모두 함께', `${d.together}경기`);
    statBox(c, P + bxW + 6, by, bxW, '최다 구장', d.vTop[0] ? `${d.vTop[0][0]} ${d.vTop[0][1]}` : '-');
    statBox(c, P + (bxW + 6) * 2, by, bxW, '정복 구장', `${Math.min(d.vTop.length, 9)} / 9`);
  }

  // 아래쪽
  let y = by + 62;
  if (d.month) {
    rr(c, P, y, 220, 66, 14); c.fillStyle = 'rgba(255,255,255,.1)'; c.fill(); c.strokeStyle = 'rgba(180,210,237,.38)'; c.stroke();
    txt(c, '이달의 베스트 직관', P + 11, y + 18, { size: 11, weight: 500, color: '#d9e2ed' });
    if (d.best) {
      const b = d.best;
      txt(c, `${md(b.date)} ${b.venue} ${b.opp}전 ${b.our}:${b.their} 승`, P + 11, y + 38, { size: 14, weight: 800, max: 200 });
      txt(c, b.attend.length === d.per.length ? '모두 함께' : `${b.attend.map(id => d.per.find(p => p.id === id)?.name || id).join('·')} 직관`, P + 11, y + 56, { size: 11, weight: 500, color: '#d9e2ed', max: 200 });
    } else txt(c, r.n ? '아직 이긴 직관이 없어요' : '이달엔 직관 기록이 없어요', P + 11, y + 42, { size: 13, weight: 700, max: 200 });
    y += 76;
    if (d.fairy) fairyPill(c, P, y, 220, d.fairy, `${d.month}월 승리 요정 ${d.fairy.name} · ${wl(d.fairy.r)}`);
  } else {
    if (d.fairy) { fairyPill(c, P, y, 220, d.fairy, `승리 요정 ${d.fairy.name} · ${pctTxt(d.fairy.r)}`); y += 40; }
    for (const p of d.per.slice(0, 5)) {
      avatar(c, P + 11, y + 11, 11, p);
      txt(c, `${p.name} · ${p.r.n}경기`, P + 30, y + 16, { size: 12, weight: 500, max: 120 });
      txt(c, pctTxt(p.r), P + 188, y + 18, { size: 19, weight: 800, font: NUM, color: '#b4d2ed', align: 'right' });
      c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(P, y + 26, 188, 1);
      y += 31;
    }
  }

  // 마스코트
  c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 12; c.shadowOffsetY = 8;
  const put = (im, h, right) => { if (!im) return; const w = h * im.width / im.height; c.drawImage(im, W - right - w, H - 30 - h, w, h); };
  if (d.month) put(m1, 150, -12);
  else { put(m2, 92, 84); put(m1, 160, -10); }
  c.shadowColor = 'transparent';

  // 바닥 줄
  c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, H - 30, W, 30);
  const now = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replaceAll('-', '.');
  txt(c, '삼성 라이온즈 직관 노트', 16, H - 11, { size: 10, weight: 500, color: '#d3deec', spacing: .5 });
  txt(c, `${d.cost ? `티켓 ${d.cost.toLocaleString('ko-KR')}원 · ` : ''}${now} 기준`, W - 16, H - 11, { size: 10, weight: 500, color: '#d3deec', align: 'right', spacing: .5 });
  c.restore();

  // 금색 테두리
  rr(c, 1, 1, W - 2, H - 2, 21); c.strokeStyle = 'rgba(180,210,237,.8)'; c.lineWidth = 2; c.stroke();
  return cv;
}
