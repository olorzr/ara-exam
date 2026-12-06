import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { lookCompositionOf } from '@/lib/problem-paper/look-composition';
import ExamLookHeader, { ExamLookRunningHeader } from './ExamLookHeader';
import SchoolLookHeader, { SchoolLookRunningHeader } from './SchoolLookHeader';

/**
 * 수능형·내신형 머리글 — 판(학생용·교사용·답지)마다 칸이 바뀐다.
 * 모양(크기·선)은 CSS 라 여기서는 **찍히는 글자와 칸의 차례**를 본다.
 */

const FIVE = { question_type: '객관식' as const, choices: ['가', '나', '다', '라', '마'] };
const TWENTY = lookCompositionOf(Array.from({ length: 20 }, () => FIVE));
const LONG_TITLE = '2026학년도 1학기 중간고사 대비 문학 종합 실전 모의 문제지 제3회';

const texts = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].map((el) => el.textContent);

describe('ExamLookHeader', () => {
  it('학생용 — 교시 · 이름표 · 제목 · 성명과 수험번호 여덟 칸 · 점수 분모', () => {
    const { container: c } = render(<ExamLookHeader title="소리의 길이" edition="student" year="2026" totalCount={20} />);
    const root = c.firstElementChild;
    expect(root?.className).toBe('pb-look-xh pb-look-xh--student');
    expect(c.querySelector('.pb-look-xh__period')?.textContent).toBe('제 1 교시');
    expect(c.querySelector('.pb-look-xh__org')?.textContent).toBe('2026학년도 아라국어논술');
    expect(c.querySelector('.pb-look-xh__title')?.textContent).toBe('소리의 길이');
    expect(c.querySelector('.pb-look-xh__score')?.textContent).toBe('점수/ 20개');
    expect(texts(c, '.pb-look-xh__box-label')).toEqual(['성명', '수험번호']);
    expect(c.querySelectorAll('.pb-look-xh__id-cell')).toHaveLength(8);
    expect(c.querySelector('.pb-look-xh__id-dash')?.textContent).toBe('–');
    // 교사용·답지에만 있는 것은 없다
    expect(c.querySelector('.pb-look-xh__edition')).toBeNull();
    expect(c.querySelector('.pb-look-xh__sub')).toBeNull();
  });

  it('짧은 제목은 시안 크기(48px · 자간 12px)이고, 자간만큼 앞을 채워 가운데에 둔다', () => {
    const { container: c } = render(<ExamLookHeader title="소리의 길이" edition="student" year="2026" totalCount={20} />);
    const title = c.querySelector<HTMLElement>('.pb-look-xh__title');
    expect(title?.style.fontSize).toBe('48px');
    expect(title?.style.letterSpacing).toBe('12px');
    expect(title?.style.paddingLeft).toBe('12px');
  });

  it('긴 제목은 글자를 줄이고 귀퉁이 상자 아래로 내린다', () => {
    const { container: c } = render(<ExamLookHeader title={LONG_TITLE} edition="student" year="2026" totalCount={20} />);
    expect(c.firstElementChild?.className).toBe('pb-look-xh pb-look-xh--student pb-look-xh--wide');
    const size = Number.parseFloat(c.querySelector<HTMLElement>('.pb-look-xh__title')?.style.fontSize ?? '');
    expect(size).toBeLessThan(48);
  });

  it("교사용 — 점수 칸 자리에 '교사용' 상자, 성명 줄 대신 배포 금지 한 줄", () => {
    const { container: c } = render(<ExamLookHeader title="소리의 길이" edition="teacher" year="2026" totalCount={20} />);
    expect(c.firstElementChild?.className).toBe('pb-look-xh pb-look-xh--teacher');
    expect(c.querySelector('.pb-look-xh__edition')?.textContent).toBe('교사용');
    expect(c.querySelector('.pb-look-xh__sub')?.textContent).toBe('정답 및 해설 수록 · 학생 배포 금지');
    expect(c.querySelector('.pb-look-xh__score')).toBeNull();
    expect(c.querySelector('.pb-look-xh__ids')).toBeNull();
  });

  it("답지 — '답지' 상자", () => {
    const { container: c } = render(<ExamLookHeader title="소리의 길이" edition="key" year="2026" totalCount={20} />);
    expect(c.querySelector('.pb-look-xh__edition')?.textContent).toBe('답지');
    expect(c.querySelector('.pb-look-xh__sub')?.textContent).toContain('학생 배포 금지');
  });

  it('학년도를 모르면 이름표만 찍는다', () => {
    const { container: c } = render(<ExamLookHeader title="소리의 길이" edition="student" year="" totalCount={20} />);
    expect(c.querySelector('.pb-look-xh__org')?.textContent).toBe('아라국어논술');
  });

  it('<header>·<p> 로 감싸지 않는다 — 인쇄 CSS 가 header 를 숨기고 p 여백 규칙이 끼어든다', () => {
    const { container: c } = render(<ExamLookHeader title="소리의 길이" edition="student" year="2026" totalCount={20} />);
    expect(c.querySelector('header, p')).toBeNull();
  });
});

describe('ExamLookRunningHeader', () => {
  it('제목과 이름표 — 교사용은 이름표에 판 이름이 붙는다', () => {
    const student = render(<ExamLookRunningHeader title="소리의 길이" edition="student" />).container;
    expect(student.querySelector('.pb-look-xr__title')?.textContent).toBe('소리의 길이');
    expect(student.querySelector('.pb-look-xr__org')?.textContent).toBe('아라국어논술');
    expect(student.querySelector('.pb-look-xr__rule')).not.toBeNull();
    const teacher = render(<ExamLookRunningHeader title="소리의 길이" edition="teacher" />).container;
    expect(teacher.querySelector('.pb-look-xr__org')?.textContent).toBe('아라국어논술 · 교사용');
  });
});

describe('SchoolLookHeader', () => {
  it('학생용 — 표 머리 열한 칸의 차례와 글자', () => {
    const { container: c } = render(
      <SchoolLookHeader title="소리의 길이" edition="student" composition={TWENTY} today="2026. 12. 05." />,
    );
    expect(c.firstElementChild?.className).toBe('pb-look-sh pb-look-sh--student');
    expect(texts(c, '.pb-look-sh__cell')).toEqual([
      '', '소리의 길이', '과목', '이름', '오지선다형', '1번~20번20문항',
      '2026. 12. 05.아라국어논술', '과목 국어', '이름 ', '점수', '/ 20개',
    ]);
    expect(c.querySelector('.pb-look-sh__logo img')?.getAttribute('alt')).toBe('아라국어논술');
    // 줄 끝 칸 둘만 오른쪽 선이 없다
    expect(c.querySelectorAll('.pb-look-sh__cell--end')).toHaveLength(2);
    expect(c.querySelector('.pb-look-sh__edition')).toBeNull();
  });

  it("교사용 — 이름 → 구분 · 빈칸 → '교사용' · 점수 → 수록", () => {
    const { container: c } = render(
      <SchoolLookHeader title="소리의 길이" edition="teacher" composition={TWENTY} today="2026. 12. 05." />,
    );
    expect(texts(c, '.pb-look-sh__cell').slice(3)).toEqual([
      '구분', '오지선다형', '1번~20번20문항', '2026. 12. 05.아라국어논술', '과목 국어', '구분 교사용', '수록', '정답 및 해설',
    ]);
    // 색만으로 알리지 않는다 — 판 이름이 글자로 찍힌다
    expect(c.querySelector('strong.pb-look-sh__edition')?.textContent).toBe('교사용');
  });

  it('낭독은 칸 이름과 값을 짝으로 읽는다 — 값이 아랫줄에 떨어진 두 제목은 낭독에서 빼고 값 칸에 이름을 붙인다(코덱스 마지막 라운드 11)', () => {
    const { container: c } = render(
      <SchoolLookHeader title="소리의 길이" edition="teacher" composition={TWENTY} today="2026. 12. 05." />,
    );
    const heads = [...c.querySelectorAll('.pb-look-sh__cell--head')];
    expect(heads.filter((el) => el.getAttribute('aria-hidden') === 'true').map((el) => el.textContent)).toEqual(['과목', '구분']);
    expect(texts(c, '.pb-look-sh__sr')).toEqual(['과목 ', '구분 ']);
  });

  it("답지 — '답지' · 빠른 정답 · 해설", () => {
    const { container: c } = render(
      <SchoolLookHeader title="소리의 길이" edition="key" composition={TWENTY} today="2026. 12. 05." />,
    );
    expect(c.querySelector('.pb-look-sh__edition')?.textContent).toBe('답지');
    expect(texts(c, '.pb-look-sh__cell').at(-1)).toBe('빠른 정답 · 해설');
  });

  it('서술형이 섞이면 유형 칸이 사실대로 바뀐다', () => {
    const mixed = lookCompositionOf([FIVE, FIVE, { question_type: '서술형', choices: [] }]);
    const { container: c } = render(
      <SchoolLookHeader title="소리의 길이" edition="student" composition={mixed} today="2026. 12. 05." />,
    );
    expect(texts(c, '.pb-look-sh__cell--head')).toEqual(['과목', '이름', '선택·서답형', '점수']);
    expect(c.querySelector('.pb-look-sh__range')?.textContent).toBe('1번~3번3문항');
  });

  it('짧은 제목은 시안 크기(19px), 아주 긴 제목만 칸 안에서 줄을 바꾼다', () => {
    const short = render(
      <SchoolLookHeader title="소리의 길이" edition="student" composition={TWENTY} today="2026. 12. 05." />,
    ).container.querySelector<HTMLElement>('.pb-look-sh__title');
    expect(short?.style.fontSize).toBe('19px');
    expect(short?.className).toBe('pb-look-sh__cell pb-look-sh__title');
    // 제목 탐색에 든다(기본·수능형과 같은 h2)
    expect(short?.tagName).toBe('H2');
    const long = render(
      <SchoolLookHeader title={LONG_TITLE} edition="student" composition={TWENTY} today="2026. 12. 05." />,
    ).container.querySelector<HTMLElement>('.pb-look-sh__title');
    expect(long?.className).toBe('pb-look-sh__cell pb-look-sh__title pb-look-sh__title--wide');
  });

  it('날짜를 안 주면 인쇄하는 날(연. 월. 일.)이다', () => {
    const { container: c } = render(<SchoolLookHeader title="소리의 길이" edition="student" composition={TWENTY} />);
    expect(c.querySelector('.pb-look-sh__date span')?.textContent).toMatch(/^\d{4}\. \d{2}\. \d{2}\.$/);
  });

  it('<header>·<p> 로 감싸지 않는다', () => {
    const { container: c } = render(<SchoolLookHeader title="소리의 길이" edition="student" composition={TWENTY} />);
    expect(c.querySelector('header, p')).toBeNull();
  });
});

describe('머리글 제목 — 줄 수 상한(코덱스 21R)', () => {
  it('네 머리 모두 제목 글자를 상한 칸(`.pb-look-title-text`)에 담는다', () => {
    const heads = [
      <ExamLookHeader key="x" title={LONG_TITLE} edition="student" year="2026" totalCount={20} />,
      <ExamLookRunningHeader key="xr" title={LONG_TITLE} edition="student" />,
      <SchoolLookHeader key="s" title={LONG_TITLE} edition="student" composition={TWENTY} today="2026. 12. 05." />,
      <SchoolLookRunningHeader key="sr" title={LONG_TITLE} edition="student" />,
    ];
    for (const head of heads) {
      const { container: c, unmount } = render(head);
      expect(c.querySelector('.pb-look-title-text')?.textContent).toBe(LONG_TITLE);
      unmount();
    }
  });
});

describe('SchoolLookRunningHeader', () => {
  it('제목과 이름표', () => {
    const { container: c } = render(<SchoolLookRunningHeader title="소리의 길이" edition="key" />);
    expect(c.firstElementChild?.className).toBe('pb-look-sr');
    expect(c.querySelector('.pb-look-sr__title')?.textContent).toBe('소리의 길이');
    expect(c.querySelector('.pb-look-sr__org')?.textContent).toBe('아라국어논술 · 답지');
  });
});
