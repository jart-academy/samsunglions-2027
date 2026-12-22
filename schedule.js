// 2027 KBO 정규시즌 삼성 라이온즈 공식 일정 (우선 편성 135경기 + 미편성 9경기)
// 출처: KBO 공식 홈페이지 일정(teamId=SS). 바뀐 일정·순연은 scripts/update.mjs 가 data/results.json 으로 반영해요.
// 형식: [날짜(MMDD), 상대, H=홈(대구)/A=원정]
export const SEASON = 2027;
export const AWAY_VENUE = {
  KIA: '광주', LG: '잠실', 두산: '잠실', SSG: '문학', NC: '창원',
  롯데: '사직', 한화: '대전', KT: '수원', 키움: '고척',
};
const rows = `
0320 NC H,0321 NC H,0323 롯데 H,0324 롯데 H,0325 롯데 H,0326 키움 A,0327 키움 A,0328 키움 A,0330 LG A,0331 LG A,
0401 LG A,0402 한화 H,0403 한화 H,0404 한화 H,0406 KIA A,0407 KIA A,0408 KIA A,0409 KT H,0410 KT H,0411 KT H,
0413 두산 A,0414 두산 A,0415 두산 A,0416 SSG A,0417 SSG A,0418 SSG A,0420 KIA H,0421 KIA H,0422 KIA H,0423 한화 A,
0424 한화 A,0425 한화 A,0427 LG H,0428 LG H,0429 LG H,0430 두산 H,
0501 두산 H,0502 두산 H,0504 롯데 A,0505 롯데 A,0506 롯데 A,0507 키움 H,0508 키움 H,0509 키움 H,0511 SSG H,0512 SSG H,
0513 SSG H,0514 NC A,0515 NC A,0516 NC A,0518 KT A,0519 KT A,0520 KT A,0521 SSG H,0522 SSG H,0523 SSG H,
0525 LG H,0526 LG H,0527 LG H,0528 KT A,0529 KT A,0530 KT A,
0601 NC A,0602 NC A,0603 NC A,0604 키움 H,0605 키움 H,0606 키움 H,0608 두산 A,0609 두산 A,0610 두산 A,0611 한화 A,
0612 한화 A,0613 한화 A,0615 KT H,0616 KT H,0617 KT H,0618 롯데 A,0619 롯데 A,0620 롯데 A,0622 두산 H,0623 두산 H,
0624 두산 H,0625 KIA A,0626 KIA A,0627 KIA A,0629 키움 A,0630 키움 A,
0701 키움 A,0708 NC H,0709 NC H,0710 NC H,0711 NC H,0713 한화 H,0714 한화 H,0715 한화 H,0716 LG A,0717 LG A,
0718 LG A,0720 SSG A,0721 SSG A,0722 SSG A,0723 롯데 H,0724 롯데 H,0725 롯데 H,0727 KIA H,0728 KIA H,0729 KIA H,
0730 두산 A,0731 두산 A,
0801 두산 A,0803 KT A,0804 KT A,0805 KT A,0806 KIA H,0807 KIA H,0808 KIA H,0810 NC H,0811 NC H,0812 NC H,
0813 한화 A,0814 한화 A,0815 한화 A,0817 키움 H,0818 키움 H,0819 키움 H,0820 LG H,0821 LG H,0822 LG H,0824 SSG A,
0825 SSG A,0826 SSG A,0827 롯데 A,0828 롯데 A,0829 롯데 A`;

export const BASE_GAMES = rows.split(',').map(s => s.trim()).filter(Boolean).map(s => {
  const [md, opp, ha] = s.split(' ');
  const date = `${SEASON}-${md.slice(0, 2)}-${md.slice(2)}`;
  const home = ha === 'H';
  return { key: `${date}|${opp}`, date, opp, home, venue: home ? '대구' : AWAY_VENUE[opp] };
});

// 미편성 9경기 (홈 5, 원정 4) — 날짜 추후 확정
export const TBD_GAMES = [
  ['롯데', 'H'], ['한화', 'H'], ['KT', 'H'], ['두산', 'H'], ['SSG', 'H'],
  ['키움', 'A'], ['LG', 'A'], ['KIA', 'A'], ['NC', 'A'],
].map(([opp, ha]) => {
  const home = ha === 'H';
  return { key: `tbd|${opp}|${ha}`, date: null, opp, home, venue: home ? '대구' : AWAY_VENUE[opp], tbd: true };
});

export const ALLSTAR_BREAK = ['2027-07-02', '2027-07-07'];
export const TEAMS = ['KIA', 'LG', '두산', 'SSG', 'NC', '롯데', '한화', 'KT', '삼성', '키움'];
