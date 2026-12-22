// 기록 저장소: Firebase(가족 공유) 또는 localStorage(이 기기)
import { FIREBASE_CONFIG, FAMILY_EMAIL } from './config.js';

const LS_KEY = 'lions2027-records';
const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';

function deepMerge(target, patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete target[k];
    else if (typeof v === 'object' && !Array.isArray(v)) {
      if (typeof target[k] !== 'object' || target[k] === null) target[k] = {};
      deepMerge(target[k], v);
    } else target[k] = v;
  }
  return target;
}

export class Store {
  constructor(onChange) {
    this.onChange = onChange;
    this.data = { g: {}, extra: {}, fav: {} };
    this.mode = FIREBASE_CONFIG ? 'firebase' : 'local';
    this.status = this.mode === 'local' ? 'local' : 'connecting';
  }

  async init() {
    if (this.mode === 'local') {
      try { this.data = JSON.parse(localStorage.getItem(LS_KEY)) || this.data; } catch {}
      this.data.g ||= {}; this.data.extra ||= {}; this.data.fav ||= {};
      this.onChange();
      return;
    }
    const [{ initializeApp }, auth, fs] = await Promise.all([
      import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js'),
    ]);
    this.fb = { auth, fs };
    const app = initializeApp(FIREBASE_CONFIG);
    this.auth = auth.getAuth(app);
    this.db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache() });
    this.ref = fs.doc(this.db, 'families', 'lions2027');
    auth.onAuthStateChanged(this.auth, user => {
      if (this.unsub) { this.unsub(); this.unsub = null; }
      if (!user) { this.status = 'login'; this.onChange(); return; }
      this.status = 'connecting'; this.onChange();
      this.unsub = fs.onSnapshot(this.ref, { includeMetadataChanges: true }, snap => {
        const d = snap.data() || {};
        this.data = { g: d.g || {}, extra: d.extra || {}, fav: d.fav || {}, push: d.push || {}, pushKey: d.pushKey || null, members: d.members || null, membersV: d.membersV || 0, owner: d.owner || null, invite: d.invite || null };
        this.status = snap.metadata.fromCache ? 'offline' : 'synced';
        this.onChange();
      }, err => { this.status = 'error:' + err.code; this.onChange(); });
    });
  }

  // 처음 로그인하는 사람이 입력한 비밀번호가 가족 비밀번호가 됩니다
  async login(password) {
    const a = this.fb.auth;
    try {
      await a.signInWithEmailAndPassword(this.auth, FAMILY_EMAIL, password);
    } catch (e) {
      if (!['auth/invalid-credential', 'auth/user-not-found', 'auth/invalid-login-credentials'].includes(e.code)) throw e;
      try { await a.createUserWithEmailAndPassword(this.auth, FAMILY_EMAIL, password); return 'created'; }
      catch (e2) { throw e2.code === 'auth/email-already-in-use' ? e : e2; }
    }
  }
  async logout() { await this.fb.auth.signOut(this.auth); }
  // 초대 코드 = 가족 공용 계정 비밀번호. 바꾸면 이미 로그인한 기기는 그대로 유지된다
  async changeCode(code) {
    await this.fb.auth.updatePassword(this.auth.currentUser, code);
    await this.patch({ invite: code });
  }

  // patch: 중첩 객체, null 값은 삭제
  async patch(patch) {
    if (this.mode === 'local') {
      deepMerge(this.data, structuredClone(patch));
      localStorage.setItem(LS_KEY, JSON.stringify(this.data));
      this.onChange();
      return;
    }
    const { fs } = this.fb;
    const conv = o => Object.fromEntries(Object.entries(o).map(([k, v]) =>
      [k, v === null ? fs.deleteField() : (typeof v === 'object' ? conv(v) : v)]));
    await fs.setDoc(this.ref, conv(patch), { merge: true });
  }

  exportJSON() { return JSON.stringify(this.data, null, 2); }
  async importJSON(text) {
    const d = JSON.parse(text);
    await this.patch({ g: d.g || {}, extra: d.extra || {} });
  }
}
