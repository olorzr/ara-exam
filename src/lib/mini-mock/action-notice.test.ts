import { describe, expect, it } from 'vitest';
import { confirmedNotice, generatedNotice } from './action-notice';

const LABEL = '2027년 3회';

describe('generatedNotice', () => {
  it('그대로 보고 있으면 바로 열리므로 단추가 없다', () => {
    expect(generatedNotice({ id: 'a', created: true }, LABEL, true)).toEqual({ text: '회차를 뽑았어요.' });
    expect(generatedNotice({ id: 'a', created: false }, LABEL, true)).toEqual({ text: '이미 뽑아 둔 회차를 열었어요.' });
  });

  it('다른 회차로 옮겼으면 어느 회차인지 밝히고 그 회차를 여는 단추를 준다 — 목록에 없는 지난 회차도(코덱스 r92)', () => {
    expect(generatedNotice({ id: 'a', created: true }, LABEL, false)).toEqual({ text: `${LABEL}를 뽑았어요.`, openId: 'a' });
    expect(generatedNotice({ id: 'a', created: false }, LABEL, false)).toEqual({ text: `${LABEL}는 이미 뽑아 둔 회차예요.`, openId: 'a' });
  });

  it('응답을 못 읽으면 단추를 달지 않는다', () => {
    expect(generatedNotice(null, LABEL, false).openId).toBeUndefined();
  });
});

describe('confirmedNotice', () => {
  it('다른 회차로 옮겼을 때만 여는 단추를 준다', () => {
    expect(confirmedNotice('a', false, LABEL, true).openId).toBeUndefined();
    expect(confirmedNotice('a', false, LABEL, false)).toEqual({ text: `${LABEL}를 확정했어요.`, openId: 'a' });
    expect(confirmedNotice('a', true, LABEL, false)).toEqual({ text: `${LABEL}는 다른 곳에서 먼저 확정됐어요.`, openId: 'a' });
  });
});
