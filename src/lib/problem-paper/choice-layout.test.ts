import { describe, expect, it } from 'vitest';
import { choiceGroupLayout, choicePlainText, estimateTextEm } from './choice-layout';

const five = (text: string) => Array.from({ length: 5 }, () => text);

describe('choicePlainText', () => {
  it('태그를 걷고 엔티티를 한 글자로 센다', () => {
    expect(choicePlainText('<u>ㄱ</u>,&nbsp;<strong>ㄴ</strong>')).toBe('ㄱ, ㄴ');
    expect(choicePlainText('A &lt; B &amp; C')).toBe('A < B & C');
    expect(choicePlainText('&#12593;')).toBe('가');
  });
});

describe('estimateTextEm', () => {
  it('한글은 한 글자 폭, 영문·숫자·공백은 그보다 좁다', () => {
    expect(estimateTextEm('가나다')).toBe(3);
    expect(estimateTextEm('abc')).toBeLessThan(3);
    expect(estimateTextEm('123')).toBeLessThan(3);
    expect(estimateTextEm('가 나')).toBeLessThan(3);
  });

  it('원문자·화살표·말줄임표는 넓게 센다 — 모자라게 어림하지 않는다', () => {
    expect(estimateTextEm('㉠→㉡')).toBe(3);
    expect(estimateTextEm('…')).toBe(1);
  });

  it('잰 폭보다 좁게 세지 않는다 — 나눔명조·나눔고딕에서 넓은 기호와 영문자(2026-12-05 크롬 실측, 안전 계수 1.08 포함)', () => {
    const SAFETY = 1.08;
    const measured: Record<string, number> = {
      '-': 0.639, '+': 0.654, '=': 0.68, '#': 0.617, '<': 0.569, '>': 0.569, '?': 0.555, '~': 0.72,
      ':': 0.41, ';': 0.41, '!': 0.424, '(': 0.365, '[': 0.378, '/': 0.434, ',': 0.303, '.': 0.303,
      D: 0.787, M: 1.02, w: 0.848, b: 0.606, 0: 0.606,
      '—': 0.95, '–': 0.95, '×': 0.95, 'ː': 0.999, '·': 0.29, '‘': 0.289, '’': 0.289, '․': 0.333,
    };
    for (const [char, em] of Object.entries(measured)) {
      expect(estimateTextEm(char) * SAFETY, char).toBeGreaterThanOrEqual(em);
    }
  });

  it('좁은 글자까지 한 글자 폭으로 세지는 않는다 — 가운뎃점·굽은 따옴표·괄호', () => {
    expect(estimateTextEm('‘꽃’')).toBeLessThan(2.5);
    expect(estimateTextEm('(가)')).toBeLessThan(2.5);
    expect(estimateTextEm('시·소설')).toBeLessThan(4);
  });
});

describe('choiceGroupLayout — 수능형 2단', () => {
  const ctx = { look: 'exam', columns: 2, number: 1 } as const;

  it('한두 글자 선지는 한 줄', () => {
    expect(choiceGroupLayout(['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ'], ctx)).toBe('row');
    expect(choiceGroupLayout(['㉠', '㉡', '㉢', '㉣', '㉤'], ctx)).toBe('row');
  });

  it('서너 글자 선지 다섯은 세 칸', () => {
    expect(choiceGroupLayout(five('비음화'), ctx)).toBe('grid');
    expect(choiceGroupLayout(['장음', '단음', '장단음', '첫음절', '둘째'], ctx)).toBe('grid');
  });

  it('긴 선지는 세로(null) — 선지마다 단위 하나로 남는다', () => {
    expect(choiceGroupLayout(five('소리의 길이에 따라 뜻이 달라진다.'), ctx)).toBeNull();
  });

  it('하나만 길어도 세 칸으로 놓지 않는다', () => {
    expect(choiceGroupLayout(['눈', '밤', '말', '발', '첫음절에서만 길게 소리 난다'], ctx)).toBeNull();
  });

  it('선지가 넷이면 세 칸을 쓰지 않는다 — ④ 하나만 둘째 줄에 남는다', () => {
    expect(choiceGroupLayout(['비음화', '유음화', '구개음화', '된소리'], ctx)).toBeNull();
  });

  it('줄바꿈·그림·표가 든 선지는 세로', () => {
    expect(choiceGroupLayout(['ㄱ', 'ㄴ<br>ㄷ', 'ㄹ', 'ㅁ', 'ㅂ'], ctx)).toBeNull();
    expect(choiceGroupLayout(['ㄱ', '<img src="x">', 'ㄹ', 'ㅁ', 'ㅂ'], ctx)).toBeNull();
    expect(choiceGroupLayout(['ㄱ', '<span data-figure="1"></span>', 'ㄹ', 'ㅁ', 'ㅂ'], ctx)).toBeNull();
  });

  it('붙임표가 든 접사 선지 다섯은 한 줄이 아니다 — 나눔명조의 붙임표가 넓어 두 자리 번호에서 꺾였다', () => {
    const affixes = ['-이-', '-히-', '-우-', '-리-', '-기-'];
    expect(choiceGroupLayout(affixes, { ...ctx, number: 86 })).toBe('grid');
    expect(choiceGroupLayout(affixes, ctx)).toBe('grid');
  });

  it('선지가 하나뿐이면 묶지 않는다', () => {
    expect(choiceGroupLayout(['ㄱ'], ctx)).toBeNull();
    expect(choiceGroupLayout([], ctx)).toBeNull();
  });

  it("교사용은 '정답' 꼬리표 폭까지 센다 — 빠듯하면 배치가 내려간다", () => {
    const choices = ['ㄱ, ㄴ', 'ㄱ, ㄷ', 'ㄴ, ㄷ', 'ㄴ, ㄹ', 'ㄷ, ㄹ'];
    expect(choiceGroupLayout(choices, { ...ctx, columns: 1 })).toBe('row');
    const tight = ['가나', '다라', '마바', '사', '아자'];
    const student = choiceGroupLayout(tight, ctx);
    const teacher = choiceGroupLayout(tight, { ...ctx, answerIndices: [2] });
    expect(student).toBe('row');
    expect(teacher).not.toBe('row');
  });

  it("시안의 교사용 1번 — '1개 … 5개' 다섯은 '정답' 꼬리표가 붙어도 한 줄이다", () => {
    const counts = ['1개', '2개', '3개', '4개', '5개'];
    expect(choiceGroupLayout(counts, ctx)).toBe('row');
    expect(choiceGroupLayout(counts, { ...ctx, answerIndices: [2] })).toBe('row');
  });

  it('세 자리 번호는 들여쓰기가 넓어 같은 선지도 더 빨리 내려간다', () => {
    const choices = ['가나', '다라', '마바', '사아', '자차'];
    expect(choiceGroupLayout(choices, ctx)).toBe('row');
    expect(choiceGroupLayout(choices, { ...ctx, number: 120 })).not.toBe('row');
  });
});

describe('choiceGroupLayout — 1단은 폭이 넓다', () => {
  it('2단에서 세로이던 선지가 1단에서는 세 칸·한 줄이 된다', () => {
    const choices = five('첫음절에서 길게');
    expect(choiceGroupLayout(choices, { look: 'exam', columns: 2, number: 1 })).toBeNull();
    expect(choiceGroupLayout(choices, { look: 'exam', columns: 1, number: 1 })).toBe('grid');
    expect(choiceGroupLayout(five('비음화'), { look: 'exam', columns: 1, number: 1 })).toBe('row');
  });
});

describe('choiceGroupLayout — 내신형', () => {
  const ctx = { look: 'school', columns: 2, number: 1 } as const;

  it('짧으면 한 줄', () => {
    expect(choiceGroupLayout(['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ'], ctx)).toBe('row');
  });

  it('세 칸 배치가 없다 — 한 줄에 안 들면 세로', () => {
    expect(choiceGroupLayout(five('비음화'), ctx)).toBeNull();
  });

  it("시안의 교사용 1번 — '정답' 꼬리표가 붙어도 한 줄이다(세 칸이 없어 내려가면 다섯 줄이 된다)", () => {
    const counts = ['1개', '2개', '3개', '4개', '5개'];
    expect(choiceGroupLayout(counts, { ...ctx, answerIndices: [2] })).toBe('row');
  });

  it('네모 강조의 테두리·여백도 센다 — 글자만 세면 네모 많은 선지가 한 줄로 판정돼 넘쳤다(코덱스 1R)', () => {
    const boxed = '<code>가</code>'.repeat(15);
    // 네모 없이는 한 줄(약 301px ≤ 자리 307.85px) — 같은 글자에 네모 15개 × 6px 를 더하면 안 든다
    expect(choiceGroupLayout(['가'.repeat(15), 'i'], ctx)).toBe('row');
    expect(choiceGroupLayout([boxed, 'i'], ctx)).toBeNull();
  });

  it('선지가 셋 이하면 CSS 의 넓은 틈(32px)으로 잰다 — 8px 로 재면 한 줄로 판정된 뒤 두 줄로 꺾였다(코덱스 3R)', () => {
    // 다섯 글자 셋: 선지 폭 합 약 282px — 틈 8px × 2 면 298px 로 들지만 32px × 2 면 346px 로 안 든다
    expect(choiceGroupLayout(['가나다라마', '바사아자차', '카타파하가'], ctx)).toBeNull();
    // 네 글자 셋은 넓은 틈으로도 든다(약 302px)
    expect(choiceGroupLayout(['가나다라', '바사아자', '카타파하'], ctx)).toBe('row');
  });
});
