# 삼성 라이온즈 2027 직관 노트

가족이 함께 쓰는 삼성 라이온즈 2027 시즌 일정 / 직관 기록 앱 (PWA).

- **일정**: 2027 정규시즌 144경기 (우선 편성 135 + 미편성 9, KBO 공식 일정). 월별 달력, 홈(대구 삼성라이온즈파크)/원정 구분, 다음 경기 D-day
- **직관 기록**: 경기를 눌러 누가 직관했는지 체크, 메모, 좌석, 티켓 가격
- **직관 승률**: 사람별 / 대구·원정별 / 가족 전체 / 다 함께
- **우천취소·순연**: 자동 반영 + 직접 표시·순연 날짜 지정 가능
- **경기 결과 자동 업데이트**: 매일 23:40, 13:10 (한국시간) KBO 공식 홈페이지에서 가져옴
- **KBO 팀 순위·선수 기록·박스스코어**: 같은 시각 자동 업데이트 (KBO 팀코드 `SS`)
- **소식**: 언론 기사 (네이버 → 빙 → 구글 뉴스 순으로 시도)
- 직접 입력한 결과가 자동 결과보다 우선 (되돌리기 가능)

## 휴대폰·PC에 설치
주소: https://jart-academy.github.io/samsunglions-2027/
- **안드로이드**: Chrome으로 열면 맨 위 **앱으로 설치하기** 버튼 (카카오톡에서 열면 **Chrome으로 열기** 버튼이 먼저 나와요)
- **아이폰**: Safari로 열기 → 아래 공유 버튼 → **홈 화면에 추가**
- **윈도우**: Chrome·엣지 주소창 오른쪽 **설치** 아이콘
- 설치 안내는 **설정 → 앱 설치**에서도 볼 수 있어요.

## 처음 한 번: GitHub Pages 켜기
GitHub 저장소 → **Settings → Pages → Build and deployment → Source** 를 **GitHub Actions** 로 바꿔 주세요.
그 다음 **Actions** 탭 → "경기 결과·순위 업데이트 & 배포" → **Run workflow** 를 한 번 누르면 배포돼요.
(이후로는 `main` 에 푸시할 때와 하루 네 번 예약 실행 때 자동으로 배포돼요.)

## 업데이트 배포 시
`sw.js`의 `VERSION` 값을 올려야 설치된 앱이 새 파일을 받아요.

## Firebase 연결 (가족이 같은 기록 보기)
지금은 `config.js` 가 `samsunglions-2027` Firebase 프로젝트에 연결돼 있어요. (`FIREBASE_CONFIG` 를 `null` 로 두면 기록이 각 기기에만 저장되는 로컬 저장 모드가 돼요.)
가족이 같은 기록을 보려면 **새 Firebase 프로젝트**를 만들어 연결하세요. (다른 앱의 Firebase 프로젝트를 같이 쓰지 마세요.)

1. https://console.firebase.google.com → **프로젝트 추가** (예: `samsunglions-2027`, Google 애널리틱스는 꺼도 됨)
2. **빌드 → Authentication** → 시작하기 → **로그인 방법**에서 **이메일/비밀번호** 사용 설정
   (계정은 만들 필요 없어요. 앱에서 처음 로그인하는 사람이 입력한 비밀번호가 가족 비밀번호가 됩니다)
3. **Authentication → 설정 → 승인된 도메인**에 `jart-academy.github.io` 가 있는지 확인 (없으면 추가)
4. **빌드 → Firestore Database** → 데이터베이스 만들기 (위치 `asia-northeast3 (서울)`, 프로덕션 모드)
   → **규칙** 탭에 이 저장소의 `firestore.rules` 내용을 그대로 붙여넣고 **게시**
5. ⚙️ **프로젝트 설정 → 일반 → 내 앱 → 웹 앱 추가(</>)** → 앱 닉네임 입력 → 나오는 `firebaseConfig` 값을
   `config.js` 의 `FIREBASE_CONFIG` 에 넣기 (`null` 을 아래 모양으로 바꾸기)
   ```js
   export const FIREBASE_CONFIG = {
     apiKey: '...',
     authDomain: '<프로젝트ID>.firebaseapp.com',
     projectId: '<프로젝트ID>',
     storageBucket: '<프로젝트ID>.firebasestorage.app',
     messagingSenderId: '...',
     appId: '...',
   };
   ```
   이 값은 공개되어도 괜찮은 식별 정보입니다. 데이터는 4번의 규칙과 가족 비밀번호로 보호됩니다.
6. `sw.js` 의 `VERSION` 을 올리고 `main` 에 커밋·푸시 → 자동 배포

각 휴대폰에서 처음 한 번 가족 비밀번호를 입력하면 됩니다.
가족 공용 로그인 이메일은 `config.js` 의 `FAMILY_EMAIL`(`family@lions2027.app`)이고, `firestore.rules` 의 이메일과 같아야 해요.
(실제 메일함은 필요 없어요.)

> 비밀번호·초대 코드는 채팅이나 코드에 적지 말고, 앱 화면과 GitHub Secrets 에만 넣어 주세요.

## 자동 업데이트
`.github/workflows/update.yml` 이 `scripts/update.mjs` 를 실행해 `data/` 의 `results.json`(경기 결과·일정 변경), `standings.json`(순위),
`players.json`(선수 기록·로스터), `box/`(박스스코어), `news.json`(기사)을 갱신하고 GitHub Pages로 배포합니다.
GitHub 저장소의 **Actions** 탭 → "경기 결과·순위 업데이트 & 배포" → **Run workflow** 로 바로 실행할 수도 있습니다.

로컬 실행: `node scripts/update.mjs` (Node 22 이상)

- 기본 일정은 `schedule.js` 에 있어요 (KBO 공식 일정 기준). 일정이 바뀌거나 미편성 경기 날짜가 정해지면 업데이트 스크립트가 자동으로 반영해요.
- 기사를 네이버 검색 API로 받으려면(선택) GitHub Secrets 에 `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET` 을 넣어 주세요. 없으면 빙·구글 뉴스를 써요.
- 구단 소식(삼성 라이온즈 공식 홈페이지)은 아직 연결하지 않았어요. `scripts/update.mjs` 의 `clubNews()` 를 채우면 앱에 '구단 소식' 탭이 생겨요.

## 알림 켜기 (Firebase 연결 후)

경기 당일 낮(오후 1시쯤)에 경기 안내, 경기가 끝나면 결과를 휴대폰 알림으로 보내요.

1. GitHub 저장소 → **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `FAMILY_PASSWORD`
   - Secret: 앱에 로그인할 때 쓰는 **가족 비밀번호** (GitHub 화면에 직접 입력하세요)
2. 앱 **설정 → 알림 → 이 기기에서 알림 받기** (아이폰은 홈 화면에 추가한 앱에서)

알림 서명 키는 처음 알림을 켠 기기가 만들어 가족 공유 데이터에 저장해요.
초대 코드(가족 비밀번호)를 앱에서 바꾸면 `FAMILY_PASSWORD` 도 새 코드로 바꿔 주세요.

## 마스코트
마스코트 이미지는 들어 있지 않아 기본 **숨김**이에요.
구단 공식 배포 이미지를 쓰고 싶다면 `icons/mascot/` 에 `tuk.webp, dong.webp, a1~a8.webp, sd1~sd4.webp` 이름으로 넣고,
`app.js` 의 `MASCOT_FILES` 를 `true` 로 바꾸면 **설정 → 디자인**에서 켤 수 있어요 (`sw.js` 의 ASSETS 에도 추가).

## 이미지 출처
- 삼성 라이온즈 엠블럼(`icons/emblem.svg`·아이콘)과 상대팀 엠블럼(`icons/teams/*.svg`): `icons/teams/LICENSE` 참고. 각 엠블럼의 상표권은 해당 구단에 있어요.
- 키움 히어로즈 엠블럼(`icons/teams/kiwoom.png`): 키움 히어로즈 구단 엠블럼. 상표권은 구단에 있어요.
