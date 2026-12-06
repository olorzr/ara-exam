import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { ExamLookFooter, SchoolLookFooter, lookFooterRenderer } from './LookFooter';

/**
 * 수능형·내신형 바닥글.
 * ⚠️ 엔진은 바닥글을 `(1, 1)` 로 한 번만 잰다 — 쪽마다 **같은 요소 구성**이어야 높이가 같다(글만 바뀐다).
 */

/** 글자를 지운 뼈대 — 쪽마다 같아야 한다 */
function skeleton(root: Element | null): string {
  const clone = root?.cloneNode(true) as Element;
  clone.querySelectorAll('*').forEach((el) => {
    if (el.children.length === 0) el.textContent = el.textContent === '' ? '' : 'x';
  });
  return clone.outerHTML;
}

describe('ExamLookFooter', () => {
  it("이름표 · 쪽 번호 · 'N쪽 중 n쪽'", () => {
    const { container: c } = render(<ExamLookFooter edition="student" page={1} total={4} />);
    expect(c.querySelector('.pb-look-xf__brand')?.textContent).toBe('아라국어논술 문제은행');
    expect(c.querySelector('.pb-look-xf__page')?.textContent).toBe('1');
    expect(c.querySelector('.pb-look-xf__count')?.textContent).toBe('4쪽 중 1쪽');
  });

  it('교사용·답지는 이름표에 판 이름이 붙는다', () => {
    const teacher = render(<ExamLookFooter edition="teacher" page={2} total={4} />).container;
    expect(teacher.querySelector('.pb-look-xf__brand')?.textContent).toBe('아라국어논술 문제은행 · 교사용');
    const key = render(<ExamLookFooter edition="key" page={2} total={4} />).container;
    expect(key.querySelector('.pb-look-xf__brand')?.textContent).toBe('아라국어논술 문제은행 · 답지');
  });
});

describe('SchoolLookFooter', () => {
  const close = (page: number, total: number, edition: 'student' | 'teacher' | 'key' = 'student') =>
    render(<SchoolLookFooter edition={edition} page={page} total={total} />).container.querySelector('.pb-look-sf__close');

  it("학생용 — 마지막이 아닌 쪽은 늘 '<다음 면에 계속>'(면 방향을 단정하지 않는다, 코덱스 1~3R)", () => {
    expect(close(1, 4)?.textContent).toBe('<다음 면에 계속>');
    expect(close(2, 4)?.textContent).toBe('<다음 면에 계속>');
    expect(close(3, 4)?.textContent).toBe('<다음 면에 계속>');
    // 엔진에 넘기는 함수도 같다
    const drawn = render(<>{lookFooterRenderer('school', 'student')(1, 4)}</>).container;
    expect(drawn.querySelector('.pb-look-sf__close')?.textContent).toBe('<다음 면에 계속>');
  });

  it('마지막 쪽은 글을 비우되 띠 높이는 지킨다 — 줄 바꿈 없는 공백 한 글자', () => {
    const last = close(4, 4);
    expect(last?.textContent).toBe('\u00a0');
    expect(last?.className).toBe('pb-look-sf__close');
    // 한 쪽짜리 문제지도 같다
    expect(close(1, 1)?.textContent).toBe('\u00a0');
  });

  it('교사용·답지는 글 없는 얇은 띠다', () => {
    for (const edition of ['teacher', 'key'] as const) {
      const strip = close(1, 4, edition);
      expect(strip?.className).toBe('pb-look-sf__close pb-look-sf__close--plain');
      expect(strip?.textContent).toBe('');
    }
  });

  it("바닥 줄 — '- n -' 과 'N쪽 중 n쪽'", () => {
    const { container: c } = render(<SchoolLookFooter edition="student" page={3} total={4} />);
    expect(c.querySelector('.pb-look-sf__page')?.textContent).toBe('- 3 -');
    expect(c.querySelector('.pb-look-sf__count')?.textContent).toBe('4쪽 중 3쪽');
    expect(c.querySelector('.pb-look-sf__brand')?.textContent).toBe('아라국어논술 문제은행');
  });

  it('바닥 줄 아래에는 아무것도 없다 — 중철이 쪽 아래를 자른다', () => {
    const { container: c } = render(<SchoolLookFooter edition="student" page={1} total={4} />);
    expect(c.querySelector('.pb-look-sf')?.lastElementChild?.className).toBe('pb-look-sf__line');
  });
});

describe('lookFooterRenderer', () => {
  it('디자인에 맞는 바닥글을 그리는 함수를 준다', () => {
    const exam = render(<>{lookFooterRenderer('exam', 'student')(2, 5)}</>).container;
    expect(exam.querySelector('.pb-look-xf__count')?.textContent).toBe('5쪽 중 2쪽');
    const school = render(<>{lookFooterRenderer('school', 'key')(2, 5)}</>).container;
    expect(school.querySelector('.pb-look-sf__page')?.textContent).toBe('- 2 -');
    expect(school.querySelector('.pb-look-sf__close--plain')).not.toBeNull();
  });

  it.each([
    ['exam', 'student'], ['exam', 'teacher'], ['school', 'student'], ['school', 'teacher'], ['school', 'key'],
  ] as const)('%s · %s — 재는 쪽(1, 1)과 실제 쪽의 뼈대가 같다', (look, edition) => {
    const footer = lookFooterRenderer(look, edition);
    const measured = skeleton(render(<>{footer(1, 1)}</>).container.firstElementChild);
    for (const [page, total] of [[1, 4], [2, 4], [4, 4], [100, 120]] as const) {
      expect(skeleton(render(<>{footer(page, total)}</>).container.firstElementChild)).toBe(measured);
    }
  });
});
