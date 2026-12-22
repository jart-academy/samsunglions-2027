// 가족 공유 설정 (README의 "Firebase 연결" 참고)
// FIREBASE_CONFIG 가 null 이면 각 기기에만 저장됩니다(로컬 저장 모드). 지금은 samsunglions-2027 프로젝트에 연결돼 있어요.
// 새 Firebase 프로젝트를 만든 뒤 콘솔의 firebaseConfig 값을 아래처럼 넣어 주세요.
// 이 값들은 비밀번호가 아니라 "어느 Firebase 프로젝트인지" 알려주는 주소예요. 보안은 firestore.rules 와 가족 비밀번호가 지켜요.
// export const FIREBASE_CONFIG = {
//   apiKey: '...',
//   authDomain: '<프로젝트ID>.firebaseapp.com',
//   projectId: '<프로젝트ID>',
//   storageBucket: '<프로젝트ID>.firebasestorage.app',
//   messagingSenderId: '...',
//   appId: '...',
// };
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyC_SyWaLIOQamUd0OlpDfw20Os9vSTNeLk',
  authDomain: 'samsunglions-2027.firebaseapp.com',
  projectId: 'samsunglions-2027',
  storageBucket: 'samsunglions-2027.firebasestorage.app',
  messagingSenderId: '450041665171',
  appId: '1:450041665171:web:f58e7b123db0e6156ddf66',
};
// 가족 공용 로그인 이메일 (실제 메일함이 없어도 돼요. firestore.rules 의 이메일과 같아야 해요)
export const FAMILY_EMAIL = 'family@lions2027.app';
