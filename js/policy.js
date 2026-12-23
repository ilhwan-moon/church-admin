// 정책: 서버(firestore.rules)와 같은 규칙을 화면·시험에서 쓰는 순수 함수. 앱 UI 숨김은 편의일 뿐, 집행은 규칙이 한다.
export const APPS = [
  { id: 'bible', name: '매일 성경' },
  { id: 'news', name: '중앙교회 소식' },
  { id: 'memorize', name: '성구암송' },
  { id: 'fellowship', name: '성도교제' },
];
export const CHURCH_STATUS = { draft: '준비 중', active: '운영 중', suspended: '비활성' };
export const INBOX_STATUS = { new: '접수', reviewing: '검토 중', done: '처리 완료', rejected: '반려' };
export const INBOX_KIND = { approval: '승인 요청', inquiry: '문의' };
// 상태 전이: 종료된 건은 되살리지 않는다(새 건으로 접수).
export const INBOX_NEXT = { new: ['reviewing', 'done', 'rejected'], reviewing: ['done', 'rejected'], done: [], rejected: [] };

export const MIN_SHOWN = 5; // 5 미만 집계는 숫자 대신 "5 미만" (소수 집단 식별 방지)
export function maskCount(n) {
  if (n == null || Number.isNaN(Number(n))) return '수집 전';
  n = Number(n);
  return n < MIN_SHOWN ? `${MIN_SHOWN} 미만` : String(n);
}

export function slugify(name) {
  const s = String(name).trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return s;
}
// 매일 성경·교회 소식 앱이 이미 쓰는 식별자(lacc)와 같아야 한다
const FIXED = { 'la': 'lacc', 'los angeles': 'lacc', 'la 중앙교회': 'lacc', 'lacc': 'lacc' };
export function churchId(name, region = '') {
  const raw = String(name).trim().toLowerCase();
  return FIXED[raw] || slugify(region) || slugify(name) || null;
}

export function validateChurch(c, existing = []) {
  const errs = [];
  const name = String(c.name || '').trim();
  if (name.length < 2 || name.length > 40) errs.push('교회 이름은 2~40자로 적어 주세요.');
  const region = String(c.region || '').trim();
  if (!region) errs.push('지역을 적어 주세요.');
  const id = c.id || churchId(name, c.regionKey || '');
  if (!id) errs.push('교회 영문 식별자를 만들 수 없습니다. 영문 식별자를 직접 적어 주세요.');
  else if (!/^[a-z0-9][a-z0-9-]{1,29}$/.test(id)) errs.push('식별자는 영문 소문자·숫자·하이픈 2~30자입니다.');
  else if (id === 'la') errs.push('LA 중앙교회의 식별자는 lacc입니다.');
  else if (existing.some(e => e.id === id && !c.editing)) errs.push('이미 등록된 교회입니다.');
  if (c.status && !CHURCH_STATUS[c.status]) errs.push('상태 값이 올바르지 않습니다.');
  return { ok: errs.length === 0, errors: errs, id };
}

// 플랫폼 화면이 읽는 교회 자료는 집계뿐이다. 성도·질문·개인 기록 필드는 어디서도 받지 않는다.
const FORBIDDEN = /member|phone|email|birth|address|question|answer|record|명단|전화|주소|질문/i;
export function containsPrivateField(obj) {
  return Object.keys(obj || {}).some(k => FORBIDDEN.test(k) || (obj[k] && typeof obj[k] === 'object' && containsPrivateField(obj[k])));
}
// 접수 본문에 연락처·이메일 형태가 있으면 막는다(알림·감사 문구와 같은 규칙).
export function looksPersonal(text) {
  return /[\w.+-]+@[\w-]+\.[\w.]+/.test(text) || /\b\d{3}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/.test(text);
}

export function canTransition(from, to) { return (INBOX_NEXT[from] || []).includes(to); }

export function summarizeUsage(churches, metrics) {
  // metrics: { [churchId]: { [appId]: { dau, total, updatedAt } } }
  return churches.map(c => ({
    id: c.id, name: c.name, status: c.status,
    apps: APPS.map(a => {
      const enabled = !!c.apps?.[a.id];
      const m = metrics?.[c.id]?.[a.id];
      return { app: a.id, enabled, dau: enabled && m ? m.dau : null, total: enabled && m ? m.total : null, updatedAt: m?.updatedAt || null };
    }),
  }));
}

export function auditEntry({ actor, action, targetType, targetId, summary, at = Date.now() }) {
  if (looksPersonal(summary || '')) throw new Error('기록 문구에 개인정보가 있습니다.');
  return { at, actor, action, targetType, targetId, summary: String(summary || '').slice(0, 200) };
}
