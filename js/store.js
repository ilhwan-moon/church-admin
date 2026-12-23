import { FIREBASE_CONFIG, PLATFORM_ADMIN_UID } from './config.js';
import { auditEntry, canTransition, validateChurch, containsPrivateField, looksPersonal } from './policy.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const SEED = [
  { id: 'lacc', name: 'LA 중앙교회', region: 'Los Angeles, CA', status: 'active', legacy: true, apps: { bible: true, news: true, memorize: true, fellowship: true } },
  { id: 'sf', name: '샌프란시스코 교회', region: 'San Francisco, CA', status: 'draft', apps: {} },
  { id: 'lv', name: '라스베가스 교회', region: 'Las Vegas, NV', status: 'draft', apps: {} },
  { id: 'corona', name: '코로나교회', region: 'Corona, CA', status: 'draft', apps: {} },
];
export const SEED_CHURCHES = SEED;

function guard(churches, doc) {
  if (containsPrivateField(doc)) throw new Error('성도·질문 같은 개인 정보 항목은 이 화면에 저장하지 않습니다.');
  return doc;
}

// ── 예시(데모) 저장소: 화면 확인용. 새로고침하면 사라지고 실제 데이터와 무관 ──
export function demoStore() {
  const now = Date.now(), day = 864e5;
  const s = {
    mode: 'demo', user: { name: '예시 관리자' },
    churches: SEED.map(c => ({ ...c, createdAt: now - 30 * day })),
    metrics: { lacc: { bible: { dau: 38, total: 112, updatedAt: now - 3600e3 }, news: { dau: 61, total: 150, updatedAt: now - 3600e3 }, memorize: { dau: 9, total: 44, updatedAt: now - 3600e3 }, fellowship: { dau: 3, total: 71, updatedAt: now - 3600e3 } } },
    inbox: [
      { id: 'i1', kind: 'approval', churchId: 'lacc', title: '성도교제 앨범 관리자 3명 추가 승인 요청', body: '앨범 앱 관리자 권한을 교회 관리자 3명에게 부여해 달라는 요청', status: 'new', createdAt: now - 2 * 3600e3 },
      { id: 'i2', kind: 'inquiry', churchId: 'sf', title: '샌프란시스코 교회 구글 드라이브 연결 방법 문의', body: '교회별 드라이브를 연결할 때 필요한 준비물을 알려 달라는 문의', status: 'reviewing', createdAt: now - day },
      { id: 'i3', kind: 'inquiry', churchId: 'corona', title: '앱 사용 현황은 언제부터 보이나요?', body: '', status: 'new', createdAt: now - 2 * day },
      { id: 'i4', kind: 'approval', churchId: 'lv', title: '라스베가스 교회 활성화 승인', body: '', status: 'done', createdAt: now - 6 * day, resolvedAt: now - 5 * day, note: '관리자 2명 확인 후 승인' },
    ],
    audit: [
      { id: 'a1', at: now - 5 * day, actor: '예시 관리자', action: 'inbox.done', targetType: 'inbox', targetId: 'i4', summary: '라스베가스 교회 활성화 승인 처리 완료' },
      { id: 'a2', at: now - 30 * day, actor: '예시 관리자', action: 'church.create', targetType: 'church', targetId: 'lacc', summary: 'LA 중앙교회 등록(기존 교회 연결)' },
    ],
  };
  let n = 10;
  const log = (action, targetType, targetId, summary) => s.audit.unshift({ id: 'a' + ++n, ...auditEntry({ actor: s.user.name, action, targetType, targetId, summary }) });
  return {
    mode: 'demo', user: s.user,
    load: async () => structuredClone({ churches: s.churches, metrics: s.metrics, inbox: s.inbox, audit: s.audit }),
    addChurch: async c => { const v = validateChurch(c, s.churches); if (!v.ok) throw new Error(v.errors[0]); s.churches.push({ id: v.id, name: c.name.trim(), region: c.region.trim(), status: 'draft', apps: {}, createdAt: Date.now() }); log('church.create', 'church', v.id, `${c.name.trim()} 등록`); },
    updateChurch: async (id, patch) => { const c = s.churches.find(x => x.id === id); for (const [k, v] of Object.entries(patch)) { if (k.startsWith('apps.')) (c.apps ||= {})[k.slice(5)] = v; else c[k] = v; } log('church.update', 'church', id, `${id} 설정 변경: ${Object.keys(patch).join(', ')}`); },
    addInbox: async i => { if (looksPersonal(i.title + i.body)) throw new Error('연락처·이메일은 적지 마세요.'); s.inbox.unshift({ id: 'i' + ++n, ...i, status: 'new', createdAt: Date.now() }); log('inbox.create', 'inbox', 'new', `${i.title} 접수`); },
    setInbox: async (id, status, note) => { const it = s.inbox.find(x => x.id === id); if (!canTransition(it.status, status)) throw new Error('이 상태로는 바꿀 수 없습니다.'); Object.assign(it, { status, note: note || '', ...(status === 'done' || status === 'rejected' ? { resolvedAt: Date.now() } : {}) }); log('inbox.' + status, 'inbox', id, `${it.title} → ${status}`); },
    logout: async () => {},
  };
}

// ── 실제 저장소: Firestore platform* 컬렉션. 접근은 firestore.rules 가 최상위 관리자 UID에만 허용 ──
export async function liveStore(onUser) {
  const [{ initializeApp }, a, f] = await Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(m => import(SDK + m)));
  const app = initializeApp(FIREBASE_CONFIG), auth = a.getAuth(app), db = f.getFirestore(app);
  const col = n => f.collection(db, n);
  let user = null;
  const api = {
    mode: 'live',
    get user() { return user; },
    login: () => a.signInWithPopup(auth, new a.GoogleAuthProvider()),
    logout: () => a.signOut(auth),
    isAdmin: () => user?.uid === PLATFORM_ADMIN_UID,
    load: async () => {
      const get = async (n, order) => (await f.getDocs(order ? f.query(col(n), f.orderBy(order, 'desc'), f.limit(200)) : col(n))).docs.map(d => ({ id: d.id, ...d.data() }));
      const [churches, inbox, audit, mets] = await Promise.all([get('platformChurches'), get('platformInbox', 'createdAt'), get('platformAudit', 'at'), get('platformMetrics')]);
      const metrics = {}; for (const m of mets) { const { id, ...rest } = m; metrics[id] = rest; }
      return { churches, inbox, audit, metrics };
    },
    _audit(batch, action, targetType, targetId, summary) {
      batch.set(f.doc(col('platformAudit')), auditEntry({ actor: user.displayName || user.uid, action, targetType, targetId, summary }));
    },
    addChurch: async (c, existing = []) => {
      const v = validateChurch(c, existing); if (!v.ok) throw new Error(v.errors[0]);
      const b = f.writeBatch(db);
      b.set(f.doc(col('platformChurches'), v.id), guard(null, { name: c.name.trim(), region: c.region.trim(), status: 'draft', apps: {}, createdAt: Date.now() }));
      api._audit(b, 'church.create', 'church', v.id, `${c.name.trim()} 등록`); await b.commit();
    },
    updateChurch: async (id, patch) => { const b = f.writeBatch(db); b.update(f.doc(col('platformChurches'), id), guard(null, patch)); api._audit(b, 'church.update', 'church', id, `${id} 설정 변경: ${Object.keys(patch).join(', ')}`); await b.commit(); },
    addInbox: async i => { if (looksPersonal(i.title + i.body)) throw new Error('연락처·이메일은 적지 마세요.'); const b = f.writeBatch(db); const r = f.doc(col('platformInbox')); b.set(r, { ...i, status: 'new', createdAt: Date.now() }); api._audit(b, 'inbox.create', 'inbox', r.id, `${i.title} 접수`); await b.commit(); },
    setInbox: async (id, status, note, cur) => { if (!canTransition(cur, status)) throw new Error('이 상태로는 바꿀 수 없습니다.'); const b = f.writeBatch(db); b.update(f.doc(col('platformInbox'), id), { status, note: note || '', ...(status === 'done' || status === 'rejected' ? { resolvedAt: Date.now() } : {}) }); api._audit(b, 'inbox.' + status, 'inbox', id, `접수 ${id} → ${status}`); await b.commit(); },
  };
  a.onAuthStateChanged(auth, u => { user = u; onUser(u); });
  return api;
}
