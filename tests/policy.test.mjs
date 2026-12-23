import test from 'node:test';
import assert from 'node:assert/strict';
import { maskCount, validateChurch, churchId, canTransition, summarizeUsage, containsPrivateField, looksPersonal, auditEntry } from '../js/policy.js';

test('5 미만 집계는 가린다', () => {
  assert.equal(maskCount(0), '5 미만'); assert.equal(maskCount(4), '5 미만');
  assert.equal(maskCount(5), '5'); assert.equal(maskCount(null), '수집 전'); assert.equal(maskCount(undefined), '수집 전');
});
test('교회 등록 검증', () => {
  assert.ok(validateChurch({ name: '샌프란시스코 교회', region: '샌프란시스코', id: 'sf' }).ok);
  assert.ok(!validateChurch({ name: '', region: 'x', id: 'sf' }).ok);
  assert.ok(!validateChurch({ name: '라스베가스', region: '', id: 'lv' }).ok);
  assert.ok(!validateChurch({ name: '라스베가스', region: 'NV', id: 'Bad Id' }).ok);
  assert.ok(!validateChurch({ name: '코로나', region: 'CA', id: 'corona' }, [{ id: 'corona' }]).ok, '중복 거부');
  assert.ok(!validateChurch({ name: '코로나', region: 'CA', id: 'corona', status: 'x' }).ok);
});
test('식별자', () => { assert.equal(churchId('LA'), 'lacc'); assert.equal(churchId('x', 'Las Vegas'), 'las-vegas'); assert.equal(churchId('교회', '샌프란'), null); });
test('접수 상태 전이: 종료 건은 되살리지 못함', () => {
  assert.ok(canTransition('new', 'reviewing')); assert.ok(canTransition('reviewing', 'done'));
  assert.ok(!canTransition('done', 'new')); assert.ok(!canTransition('rejected', 'reviewing')); assert.ok(!canTransition('new', 'new'));
});
test('사용 현황: 꺼진 앱·지표 없음은 숫자를 만들지 않는다', () => {
  const r = summarizeUsage([{ id: 'la', name: 'LA', status: 'active', apps: { bible: true } }, { id: 'sf', name: 'SF', status: 'draft', apps: {} }],
    { la: { bible: { dau: 12, total: 40, updatedAt: 1 }, memorize: { dau: 3, total: 9 } } });
  assert.equal(r[0].apps[0].dau, 12); assert.equal(r[0].apps[2].dau, null, '꺼진 앱은 지표가 있어도 표시 안 함');
  assert.equal(r[1].apps[0].dau, null);
});
test('개인정보 필드·문구 차단', () => {
  assert.ok(containsPrivateField({ a: { memberList: [] } })); assert.ok(!containsPrivateField({ dau: 3 }));
  assert.ok(looksPersonal('a@b.com 으로 연락')); assert.ok(looksPersonal('010-1234-5678')); assert.ok(!looksPersonal('교회 등록 승인 부탁드립니다'));
  assert.throws(() => auditEntry({ actor: 'u', action: 'x', summary: '홍길동 a@b.com' }));
  assert.equal(auditEntry({ actor: 'u', action: 'church.create', targetType: 'church', targetId: 'sf', summary: '등록' }).action, 'church.create');
});

test('처음 등록 목록은 다른 앱의 식별자와 같다', async () => {
  const { SEED_CHURCHES } = await import('../js/store.js');
  assert.deepEqual(SEED_CHURCHES.map(c => c.id), ['lacc', 'sf', 'lv', 'corona']);
  assert.ok(!validateChurch({ name: 'LA 중앙교회', region: 'CA', id: 'la' }).ok, 'LA 중복 등록 막기');
});
