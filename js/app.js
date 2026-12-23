import { APPS, CHURCH_STATUS, INBOX_STATUS, INBOX_KIND, INBOX_NEXT, maskCount, summarizeUsage } from './policy.js';
import { demoStore, liveStore, SEED_CHURCHES } from './store.js';

const root = document.getElementById('root');
const isDemo = location.hash.includes('demo') || new URLSearchParams(location.search).has('demo');
let store, data = { churches: [], inbox: [], audit: [], metrics: {} }, user = null, route = 'churches', filter = 'open', toastT;

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, ''); else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}
const fmt = t => t ? new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
const tag = (t, c) => h('span', { class: 'tag ' + c }, t);
const toast = m => { document.querySelector('.toast')?.remove(); const t = h('div', { class: 'toast', role: 'status' }, m); document.body.append(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 3200); };
// 화면 안 확인 창. 취소하면 null, 확인하면 메모 글(없으면 빈 글)을 돌려준다.
function ask(msg, memo) {
  return new Promise(done => {
    const input = memo ? h('input', { maxlength: 120, 'aria-label': '처리 메모(선택)', placeholder: '처리 메모(선택, 연락처 쓰지 않기)' }) : null;
    const d = h('dialog', { class: 'card ask', 'aria-label': '확인' }, h('p', {}, msg), input,
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => d.close('no') }, '취소'), h('button', { class: 'btn primary', type: 'button', onclick: () => d.close('yes') }, '확인')));
    d.addEventListener('close', () => { d.remove(); done(d.returnValue === 'yes' ? (input ? input.value.trim() : '') : null); });
    document.body.append(d); d.showModal();
  });
}
const statusTag = s => tag(CHURCH_STATUS[s] || s, s === 'active' ? 'ok' : s === 'draft' ? 'info' : 'off');
const inboxTag = s => tag(INBOX_STATUS[s], s === 'new' ? 'bad' : s === 'reviewing' ? 'warn' : s === 'done' ? 'ok' : 'off');
const nameOf = id => data.churches.find(c => c.id === id)?.name || id;
async function act(fn, ok) { try { await fn(); await refresh(); if (ok) toast(ok); } catch (e) { toast(e.message || '저장하지 못했습니다.'); } }

async function refresh() { data = await store.load(); render(); }

// ── 화면 ──
function churchesView() {
  const err = h('div', { class: 'err', role: 'alert' });
  const form = h('form', { class: 'card', onsubmit: e => {
    e.preventDefault(); const f = new FormData(e.target);
    act(() => store.addChurch({ name: f.get('name'), region: f.get('region'), id: f.get('id').trim().toLowerCase() }, data.churches), '교회를 등록했습니다(준비 중 상태).').then(() => e.target.reset());
  } },
    h('b', {}, '교회 등록'),
    h('label', {}, '교회 이름', h('input', { name: 'name', required: true, maxlength: 40, placeholder: '예: 샌프란시스코 교회' })),
    h('label', {}, '지역', h('input', { name: 'region', required: true, placeholder: '예: San Francisco, CA' })),
    h('label', {}, '영문 식별자(주소·데이터 구분용, 나중에 못 바꿈)', h('input', { name: 'id', required: true, pattern: '[a-z0-9][a-z0-9\\-]{1,29}', placeholder: 'sf' })),
    err, h('button', { class: 'btn primary', type: 'submit' }, '등록'));
  const missing = SEED_CHURCHES.filter(s => !data.churches.some(c => c.id === s.id));
  const seed = missing.length ? h('div', { class: 'card', style: 'margin-bottom:24px' },
    h('b', {}, '처음 등록'), h('p', { class: 'muted' }, `${missing.map(m => m.name).join(', ')} 을(를) 한 번에 등록합니다. LA는 기존 앱 연결 상태로, 나머지는 준비 중으로 시작합니다.`),
    h('button', { class: 'btn primary', onclick: () => act(async () => { for (const m of missing) { await store.addChurch({ name: m.name, region: m.region, id: m.id }, data.churches); if (m.legacy) await store.updateChurch(m.id, { status: 'active', legacy: true, apps: m.apps }); } }, `${missing.length}개 교회를 등록했습니다.`) }, `${missing.length}개 교회 등록`)) : null;
  const rows = data.churches.map(c => h('tr', {},
    h('td', { 'data-l': '교회' }, h('b', {}, c.name), h('div', { class: 'muted' }, c.region + (c.legacy ? ' · 기존 연결' : ''))),
    h('td', { 'data-l': '상태' }, statusTag(c.status)),
    h('td', { 'data-l': '사용 앱' }, h('div', { class: 'apps' }, APPS.filter(a => c.apps?.[a.id]).map(a => tag(a.name, 'info')), !Object.values(c.apps || {}).some(Boolean) ? h('span', { class: 'muted' }, '아직 없음') : null)),
    h('td', { 'data-l': '처리' }, h('div', { class: 'row' },
      c.status !== 'active' ? h('button', { class: 'btn sm', onclick: async () => await ask(`${c.name}을(를) 운영 중으로 바꿀까요?`) !== null && act(() => store.updateChurch(c.id, { status: 'active' }), '운영 중으로 바꿨습니다.') }, '운영 시작') : null,
      c.status === 'active' ? h('button', { class: 'btn sm', onclick: async () => await ask(`${c.name}을(를) 비활성으로 바꿀까요? 데이터는 지워지지 않습니다.`) !== null && act(() => store.updateChurch(c.id, { status: 'suspended' }), '비활성으로 바꿨습니다.') }, '비활성') : null,
      h('details', {}, h('summary', { class: 'btn sm' }, '앱 설정'),
        h('div', { class: 'row', style: 'margin-top:8px' }, APPS.map(a => h('label', { class: 'row', style: 'color:inherit' }, h('input', { type: 'checkbox', style: 'width:20px;min-height:20px', checked: !!c.apps?.[a.id], onchange: e => act(() => store.updateChurch(c.id, { ['apps.' + a.id]: e.target.checked })) }), a.name)))))))
  );
  return [h('h1', {}, '교회'), h('p', { class: 'sub' }, '등록된 교회와 사용 중인 앱. 교회 안의 성도·질문 정보는 여기에 나오지 않습니다.'), seed,
    data.churches.length ? h('table', {}, h('thead', {}, h('tr', {}, ['교회', '상태', '사용 앱', '처리'].map(t => h('th', {}, t)))), h('tbody', {}, rows)) : h('div', { class: 'empty' }, '등록된 교회가 없습니다. 위에서 교회를 먼저 등록하세요.'),
    h('h2', {}, '새 교회 등록'), form];
}

function usageView() {
  const sum = summarizeUsage(data.churches, data.metrics);
  const any = sum.some(c => c.apps.some(a => a.dau != null));
  const rows = sum.map(c => h('tr', {}, h('td', { 'data-l': '교회' }, h('b', {}, c.name), h('div', {}, statusTag(c.status))),
    c.apps.map((a, i) => h('td', { 'data-l': APPS[i].name, class: 'cell' }, !a.enabled ? h('span', { class: 'muted' }, '사용 안 함') : a.dau == null ? h('span', { class: 'muted' }, '수집 전') :
      [h('b', {}, maskCount(a.dau)), ' 오늘', h('small', {}, `누적 ${maskCount(a.total)} · ${fmt(a.updatedAt)}`)]))));
  const totals = APPS.map((a, i) => ({ name: a.name, v: sum.reduce((s, c) => s + (c.apps[i].dau || 0), 0), has: sum.some(c => c.apps[i].dau != null) }));
  return [h('h1', {}, '사용 현황'), h('p', { class: 'sub' }, '앱별·교회별 하루 이용자 수. 5 미만은 숫자 대신 "5 미만"으로 가립니다.'),
    !any ? h('div', { class: 'banner' }, '아직 앱에서 집계가 들어오지 않았습니다. 앱이 하루 집계를 보내기 시작하면 이 표가 채워집니다(1차에는 수집 연결 전).') : null,
    h('div', { class: 'cards' }, totals.map(t => h('div', { class: 'card stat' }, h('b', {}, t.has ? maskCount(t.v) : '–'), h('span', {}, t.name + ' · 전체 오늘')))),
    data.churches.length ? h('table', {}, h('thead', {}, h('tr', {}, [h('th', {}, '교회'), APPS.map(a => h('th', {}, a.name))])), h('tbody', {}, rows)) : h('div', { class: 'empty' }, '교회를 먼저 등록하세요.')];
}

function inboxView() {
  const open = data.inbox.filter(i => INBOX_NEXT[i.status].length);
  const list = filter === 'open' ? open : data.inbox.filter(i => !INBOX_NEXT[i.status].length);
  const note = h('input', { placeholder: '처리 메모(선택, 연락처 쓰지 않기)', maxlength: 120 });
  const items = list.map(i => h('div', { class: 'card', style: 'margin-bottom:12px' },
    h('div', { class: 'row between' }, h('div', { class: 'row' }, tag(INBOX_KIND[i.kind], i.kind === 'approval' ? 'warn' : 'info'), inboxTag(i.status), h('span', { class: 'muted' }, `${nameOf(i.churchId)} · ${fmt(i.createdAt)}`))),
    h('p', { style: 'margin:8px 0 4px' }, h('b', {}, i.title)), i.body ? h('p', { class: 'muted', style: 'margin:0 0 8px' }, i.body) : null,
    i.note ? h('p', { class: 'muted', style: 'margin:0 0 8px' }, '메모: ' + i.note) : null,
    INBOX_NEXT[i.status].length ? h('div', { class: 'row' }, INBOX_NEXT[i.status].map(to => h('button', { class: 'btn sm' + (to === 'done' ? ' primary' : ''), onclick: async () => { const memo = await ask(`"${i.title}" 을(를) ${INBOX_STATUS[to]}(으)로 바꿀까요?`, true); if (memo !== null) act(() => store.setInbox(i.id, to, memo, i.status), INBOX_STATUS[to] + '으로 바꿨습니다.'); } }, to === 'reviewing' ? '검토 시작' : to === 'done' ? '승인·완료' : '반려'))) : null));
  const err = h('div', { class: 'err' });
  const form = h('form', { class: 'card', onsubmit: e => { e.preventDefault(); const f = new FormData(e.target); act(() => store.addInbox({ kind: f.get('kind'), churchId: f.get('church'), title: f.get('title').trim(), body: f.get('body').trim() }), '접수했습니다.').then(() => e.target.reset()); } },
    h('b', {}, '직접 접수'), h('p', { class: 'muted', style: 'margin:0' }, '전화·대화로 받은 요청을 기록합니다. 이름·연락처는 적지 않습니다.'),
    h('label', {}, '구분', h('select', { name: 'kind' }, Object.entries(INBOX_KIND).map(([k, v]) => h('option', { value: k }, v)))),
    h('label', {}, '교회', h('select', { name: 'church', required: true }, data.churches.map(c => h('option', { value: c.id }, c.name)))),
    h('label', {}, '제목', h('input', { name: 'title', required: true, maxlength: 80 })), h('label', {}, '내용(선택)', h('textarea', { name: 'body', rows: 2, maxlength: 300 })),
    h('button', { class: 'btn primary', type: 'submit' }, '접수'));
  return [h('h1', {}, '처리함'), h('p', { class: 'sub' }, '교회에서 올라온 승인 요청과 문의. 끝난 건은 되살리지 않고 새 건으로 받습니다.'),
    h('div', { class: 'tabs' }, h('button', { class: 'btn', 'aria-pressed': filter === 'open', onclick: () => { filter = 'open'; render(); } }, `처리할 것 ${open.length}`), h('button', { class: 'btn', 'aria-pressed': filter === 'closed', onclick: () => { filter = 'closed'; render(); } }, '끝난 것')),
    items.length ? items : h('div', { class: 'empty' }, filter === 'open' ? '처리할 요청이 없습니다.' : '끝난 요청이 없습니다.'), h('h2', {}, '새로 접수'), data.churches.length ? form : h('div', { class: 'empty' }, '교회를 먼저 등록하세요.')];
}

const ACT = { 'church.create': '교회 등록', 'church.update': '교회 변경', 'inbox.create': '접수', 'inbox.reviewing': '검토 시작', 'inbox.done': '승인·완료', 'inbox.rejected': '반려' };
function auditView() {
  return [h('h1', {}, '작업 기록'), h('p', { class: 'sub' }, '관리자가 한 모든 변경이 시간순으로 남습니다. 지우거나 고칠 수 없고, 개인정보는 기록하지 않습니다.'),
    data.audit.length ? h('table', {}, h('thead', {}, h('tr', {}, ['시각', '한 사람', '한 일', '내용'].map(t => h('th', {}, t)))), h('tbody', {}, data.audit.map(a => h('tr', {}, h('td', { 'data-l': '시각' }, fmt(a.at)), h('td', { 'data-l': '한 사람' }, a.actor), h('td', { 'data-l': '한 일' }, tag(ACT[a.action] || a.action, 'info')), h('td', { 'data-l': '내용' }, a.summary))))) : h('div', { class: 'empty' }, '아직 기록이 없습니다.')];
}

const ROUTES = { churches: ['교회', churchesView], usage: ['사용 현황', usageView], inbox: ['처리함', inboxView], audit: ['작업 기록', auditView] };
function render() {
  if (!store) return;
  if (!isDemo && store.mode === 'live' && !user) return renderLogin();
  if (!isDemo && store.mode === 'live' && !store.isAdmin()) return renderLogin('이 계정은 최상위 관리자가 아닙니다. 다른 계정으로 로그인해 주세요.', true);
  const openN = data.inbox.filter(i => INBOX_NEXT[i.status]?.length).length;
  const [, view] = ROUTES[route];
  root.replaceChildren(h('div', { class: 'shell' },
    h('nav', { class: 'side', 'aria-label': '메뉴' }, h('div', { class: 'brand' }, '교회 통합 관리자', h('small', {}, '최상위 관리자')),
      h('div', { class: 'nav' }, Object.entries(ROUTES).map(([k, [label]]) => h('a', { href: '#/' + k + (isDemo ? '?demo' : ''), 'aria-current': k === route ? 'page' : null }, label, k === 'inbox' && openN ? h('span', { class: 'pill', 'aria-label': `처리할 것 ${openN}건` }, openN) : null))),
      h('div', { class: 'who' }, store.user?.displayName || store.user?.name || '', h('br'), !isDemo ? h('a', { href: '#', onclick: e => { e.preventDefault(); store.logout(); } }, '로그아웃') : '')),
    h('main', {}, isDemo ? h('div', { class: 'banner' }, '예시 화면입니다. 보이는 교회 사용 숫자와 접수는 모두 가짜이며 저장되지 않습니다.') : null, view())));
}
function renderLogin(msg, out) {
  root.replaceChildren(h('div', { class: 'login card' }, h('h1', {}, '교회 통합 관리자'), h('p', { class: 'sub' }, msg || '최상위 관리자만 들어올 수 있습니다. 구글 계정으로 로그인하세요.'),
    out ? h('button', { class: 'btn', onclick: () => store.logout() }, '로그아웃') : h('button', { class: 'btn primary', onclick: () => store.login().catch(e => toast('로그인하지 못했습니다.')) }, '구글로 로그인'),
    h('p', { class: 'muted' }, h('a', { href: '#/churches?demo', onclick: () => setTimeout(() => location.reload()) }, '예시 화면 보기'))));
}

function onRoute() { const m = location.hash.match(/^#\/(\w+)/); route = m && ROUTES[m[1]] ? m[1] : 'churches'; render(); }
window.addEventListener('hashchange', onRoute);
(async () => {
  try {
    if (isDemo) { store = demoStore(); await refresh(); onRoute(); return; }
    store = await liveStore(async u => { user = u; if (u && store.isAdmin()) { try { await refresh(); } catch (e) { toast('불러오지 못했습니다. 권한 규칙이 아직 적용되지 않았을 수 있습니다.'); } } render(); });
    onRoute();
  } catch (e) { root.replaceChildren(h('div', { class: 'login card' }, h('p', {}, '화면을 불러오지 못했습니다. 새로고침해 주세요.'))); }
})();
