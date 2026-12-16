import { describe, it, expect } from 'vitest';
import { trimPassageToAskedWorks } from './trim-works';
import { parenSectionsOf } from './trim-sections';
import type { PaperItemSnapshot, PaperPassageSnapshot, PassageWork } from '@/types/problem-bank';

// 머리 안내문 걷기와 해설 참조(코덱스 r71) — trim-works.test.ts 가 300줄을 넘어 뗐다
const WORKS: PassageWork[] = [
  { label: '가', title: '서시', author: '윤동주' },
  { label: '나', title: '광야', author: '이육사' },
];
const BODY = '<blockquote data-box="가"><p>죽는 날까지 하늘을 우러러</p></blockquote>'
  + '<blockquote data-box="나"><p>까마득한 날에</p></blockquote>';

function passage(head: string): PaperPassageSnapshot {
  return {
    id: 'p1', label: '', title: '서시 · 광야', author: '윤동주 · 이육사', html: head + BODY,
    render_mode: 'text', image_path: '', works: WORKS,
  };
}

function item(head: string, over: Partial<PaperItemSnapshot> = {}): PaperItemSnapshot {
  return {
    number: 1, question_type: '객관식', stem_html: '<p>물음</p>', choices: [], answer: '1', score: null,
    explanation_html: '', area_path: [], work_title: '서시', work_titles: ['서시'], render_mode: 'text',
    image_path: '', figure_paths: [], passage: passage(head),
    source: { source_type: '내신기출', title: '', school_name: '', year: '', grade: '', exam_type: '', publisher: '' },
    ...over,
  };
}

function trim(head: string, over: Partial<PaperItemSnapshot> = {}) {
  return trimPassageToAskedWorks(passage(head), [item(head, over)]);
}

describe('trimPassageToAskedWorks — 머리 안내문(코덱스 r71)', () => {
  it('꾸밈 태그로 나뉜 안내문도 통째로 걷는다', () => {
    const out = trim('<p><strong>(가)</strong>와 (나)를 읽고 물음에 답하시오.</p>');
    expect(out?.html).not.toContain('읽고 물음에 답하시오');
    expect(out?.html).not.toContain('data-box="나"');
  });

  it('편수로 부르는 안내문도 원래 구역 수와 같으면 걷고, 다르면 빼지 않는다(코덱스 r129)', () => {
    for (const head of ['<p>다음 두 시를 읽고 물음에 답하시오.</p>', '<p>[1~3] 다음 두 편의 시를 읽고 물음에 답하시오.</p>', '<p>두 작품을 읽고 물음에 답하시오.</p>', '<p>다음 두 시를 읽고 다음 물음에 답하시오.</p>']) {
      const html = trim(head)?.html;
      expect(html, head).not.toContain('읽고 물음에 답하시오');
      expect(html, head).not.toContain('data-box="나"');
    }
    expect(trim('<p>다음 세 시를 읽고 물음에 답하시오.</p>')).toBeNull();
    // 같은 문단에서 안내문 뒤에 첫 구역이 시작하면 안내문은 머리다 — 떼어 낼 수 없으니 지문 전체(코덱스 r130)
    expect(trim('<p>다음 세 글을 읽고 물음에 답하시오.<br>(다) 학생 감상문</p>')).toBeNull();
    // 줄바꿈 없이 이어져도 같다(코덱스 r131)
    expect(trim('<p>다음 글을 읽고 다음 물음에 답하시오. (다) 학생 감상문</p><p>(가)와 (나)를 읽고 다음 물음에 답하시오.</p>')).toBeNull();
    expect(trim('<p>다음 시를 읽고 물음에 답하시오.</p>')?.html).toContain('다음 시를 읽고');
  });

  it('문단 없이 맨 위에 이어진 글자·꾸밈 태그 안내문도 걷는다', () => {
    const out = trim('<strong>(가)</strong>와 (나)를 읽고 물음에 답하시오.');
    expect(out?.html).not.toContain('읽고 물음에 답하시오');
  });

  it('같은 문단에 다른 안내 문장이 함께 있으면 지문 전체를 찍는다', () => {
    expect(trim('<p>다음 글을 읽고 물음에 답하시오. (가)와 (나)를 읽고 물음에 답하시오.</p>')).toBeNull();
  });

  it('맨 위 글자 묶음에 다른 문장이 이어지면 지문 전체를 찍는다', () => {
    expect(trim('<em>(가)</em>와 (나)를 읽고 물음에 답하시오. 두 시를 견주어 보자.')).toBeNull();
  });

  it('해설이 빼려는 구역의 원문자를 부르면 지문 전체를 찍는다', () => {
    expect(trim('<p>(가)와 (나)를 읽고 물음에 답하시오.</p>', {
      explanation_html: '<p>(나)의 ㉡은 화자의 의지를 드러낸다.</p>',
    })).toBeNull();
  });

  it('해설이 빼려는 작품의 제목을 부르면 지문 전체를 찍는다', () => {
    expect(trim('<p>(가)와 (나)를 읽고 물음에 답하시오.</p>', {
      explanation_html: '<p>「광야」와 견주면 화자의 태도가 다르다.</p>',
    })).toBeNull();
  });

  it('뺄 구역만 부르는 머리 지시는 안내로 보지 않는다 — 지문 전체를 찍는다(코덱스 r72)', () => {
    expect(trim('<p>(나)를 읽고 물음에 답하시오.</p>')).toBeNull();
  });

  it('남길 구역만 부르는 머리 지시는 인쇄물에 그대로 둔다(코덱스 r72)', () => {
    const out = trim('<p>(가)를 읽고 물음에 답하시오.</p>');
    expect(out?.html).toContain('(가)를 읽고 물음에 답하시오');
    expect(out?.html).not.toContain('data-box="나"');
  });

  it('범위로 모든 구역을 부르는 안내문도 걷는다', () => {
    const out = trim('<p>(가)~(나)를 읽고 물음에 답하시오.</p>');
    expect(out?.html).not.toContain('읽고 물음에 답하시오');
  });

  it('안내문 바로 뒤의 표는 한 덩이로 지우지 않는다(코덱스 r72)', () => {
    const out = trim('(가)와 (나)를 읽고 물음에 답하시오.<table><tbody><tr><td style="background-color:#eee"></td></tr></tbody></table>');
    expect(out?.html ?? '').not.toContain('읽고 물음에 답하시오');
    expect(out?.html).toContain('<table');
  });

  it('걷을 덩이에 그림·상자 같은 글자 아닌 것이 있으면 지문 전체를 찍는다(코덱스 r72)', () => {
    expect(trim('(가)와 (나)를 읽고 물음에 답하시오.<span style="background-color:#ffff00">　</span>')).toBeNull();
  });

  it('머리 안내문이 등록 밖 구역까지 다 부르지 않으면 지시로 보고 지문 전체를 찍는다(코덱스 r72)', () => {
    const head = '<p>(가)와 (나)를 읽고 물음에 답하시오.</p>';
    const html = `${head}${BODY}<blockquote data-box="다"><p>학생 감상문</p></blockquote>`;
    expect(trimPassageToAskedWorks({ ...passage(head), html }, [item(head)])).toBeNull();
  });

  it('상자 없이 문단 첫머리에 적은 구역도 원래 구역으로 센다(코덱스 r73)', () => {
    const head = '<p>(가)와 (나)를 읽고 물음에 답하시오.</p>';
    const html = `${head}${BODY}<p>(다) 학생 감상문</p>`;
    expect(trimPassageToAskedWorks({ ...passage(head), html }, [item(head)])).toBeNull();
  });

  it('상자 밖 구역은 띄어쓰기 없이 붙어도 센다 — 조사가 붙은 안내만 뺀다(코덱스 r79)', () => {
    const head = '<p>(가)와 (나)를 읽고 물음에 답하시오.</p>';
    for (const written of ['<p>(다)학생 감상문</p>', '<p><strong>(다)</strong>과학 기사</p>', '<p>(다)도서관 안내문</p>']) {
      const html = `${head}${BODY}${written}`;
      expect(trimPassageToAskedWorks({ ...passage(head), html }, [item(head)])).toBeNull();
    }
    const el = document.createElement('div');
    for (const instruction of ['<p>(가)를 읽고 물음에 답하시오.</p>', '<p>(나)는 (가)와 달리</p>', '<p>(가)에서 말하는 이는</p>', '<p>(가)으<strong>로</strong> 시작한다.</p>', '<p>(가)에<em>서</em> 말하는 이는</p>']) {
      el.innerHTML = instruction;
      expect([...parenSectionsOf(el)]).toEqual([]);
    }
  });

  it('상자 없이 먼저 적은 구역 뒤의 지시문은 머리 안내문이 아니다(코덱스 r74)', () => {
    for (const written of ['<p>(다) 학생 감상문</p>', '<p><strong>(</strong>다) 학생 감상문</p>', '<div><p>(다) 학생 감상문</p></div>']) {
      const html = `${written}<p>(가)~(다)를 읽고 물음에 답하시오.</p>${BODY}`;
      expect(trimPassageToAskedWorks({ ...passage(''), html }, [item('')])).toBeNull();
    }
  });

  it('상자 없이 적은 구역보다 앞의 안내문은 그대로 머리 안내문으로 걷는다(코덱스 r74)', () => {
    const html = `<p>(가)~(다)를 읽고 물음에 답하시오.</p><p>(다) 학생 감상문</p>${BODY}`;
    const out = trimPassageToAskedWorks({ ...passage(''), html }, [item('')]);
    expect(out?.html).not.toContain('읽고 물음에 답하시오');
    expect(out?.html).toContain('(다) 학생 감상문');
    expect(out?.html).not.toContain('data-box="나"');
  });

  it('안내문 문단에 빈 네모(code)가 있으면 지문 전체를 찍는다(코덱스 r73)', () => {
    expect(trim('<p>(가)와 (나)를 읽고 물음에 답하시오. <code></code></p>')).toBeNull();
  });
});

describe('상자 없이 적은 구역 — 같은 판정(코덱스 r75)', () => {
  function host(html: string): HTMLElement {
    const el = document.createElement('div');
    el.innerHTML = html;
    return el;
  }

  it('꾸밈 태그 사이 띄어쓰기만 든 글 노드도 구역 표시 뒤 띄어쓰기로 읽는다', () => {
    expect([...parenSectionsOf(host('<p><strong>(다)</strong> <em>학생 감상문</em></p>'))]).toEqual(['다']);
    const html = `<p><strong>(다)</strong> <em>학생 감상문</em></p><p>(가)~(다)를 읽고 물음에 답하시오.</p>${BODY}`;
    expect(trimPassageToAskedWorks({ ...passage(''), html }, [item('')])).toBeNull();
  });

  it('구역 목록도 첫 구역 자리와 같은 규칙 — 안내문 첫머리 `(가)와` 는 구역이 아니다', () => {
    expect([...parenSectionsOf(host('<p>(가)와 (나)를 읽고 물음에 답하시오.</p><p>(다)학생</p>'))]).toEqual(['다']);
    expect([...parenSectionsOf(host('<p>(라)</p><p> (마) 글</p>'))]).toEqual(['라', '마']);
  });

  it('빼기표 `−`·줄바꿈 금지 줄표 `‑` 로 이은 범위 안내문도 걷는다', () => {
    for (const dash of ['−', '‑', '‒', '‐']) {
      expect(trim(`<p>(가)${dash}(나)를 읽고 물음에 답하시오.</p>`)?.html).not.toContain('읽고 물음에 답하시오');
    }
  });

  it('띄어쓰기를 둔 범위·목록 안내문 `(가) − (나)` 도 구역이 아니라 머리 안내문이다(코덱스 r76)', () => {
    for (const join of [' − ', ' ~ ', ' 와 ', ' , ']) {
      const head = `<p>(가)${join}(나)를 읽고 물음에 답하시오.</p>`;
      expect([...parenSectionsOf(host(head))]).toEqual([]);
      expect(trim(head)?.html).not.toContain('읽고 물음에 답하시오');
    }
    expect([...parenSectionsOf(host('<p>(다)   학생 감상문</p>'))]).toEqual(['다']);
  });

  it('잇는 말로 시작해도 뒤에 구역 표시가 없으면 구역이다 — `(다) 과학 기사`(코덱스 r77)', () => {
    for (const written of ['<p>(다) 과학 기사</p>', '<p>(다) 와전된 말</p>', '<p>(다) <em>과</em>학 기사</p>']) {
      expect([...parenSectionsOf(host(written))]).toEqual(['다']);
    }
    expect([...parenSectionsOf(host('<p>(가) 와 <strong>(</strong>나)를 읽고</p>'))]).toEqual([]);
    const html = '<blockquote data-box="가"><p>죽는 날까지 하늘을 우러러</p></blockquote>'
      + '<blockquote data-box="나"><p>까마득한 날에</p><p>(다) 과학 기사</p></blockquote>';
    expect(trimPassageToAskedWorks({ ...passage(''), html }, [item('')])).toBeNull();
  });

  it('〈보기〉 상자 안에서 시작한 (가) 뒤의 지시문도 머리 안내문이 아니다(코덱스 r104)', () => {
    const works: PassageWork[] = [
      { label: '나', title: '서시', author: '윤동주' },
      { label: '다', title: '광야', author: '이육사' },
    ];
    const withNext = (next: string) => ({
      ...passage(''), works,
      html: `<blockquote data-box="보기"><p>(가) 학생 감상문</p></blockquote>${next}`
        + '<blockquote data-box="나"><p>죽는 날까지 하늘을 우러러</p></blockquote>'
        + '<blockquote data-box="다"><p>까마득한 날에</p></blockquote>',
    });
    expect(trimPassageToAskedWorks(withNext('<p>(가)~(다)를 읽고 물음에 답하시오.</p>'), [item('')])).toBeNull();
    expect(trimPassageToAskedWorks(withNext(''), [item('')])?.dropped.map((w) => w.title)).toEqual(['광야']);
  });

  it('작품 상자 안에 상자 없이 적은 구역이 있으면 지문 전체를 찍는다(코덱스 r76)', () => {
    const html = '<blockquote data-box="가"><p>죽는 날까지 하늘을 우러러</p></blockquote>'
      + '<blockquote data-box="나"><p>까마득한 날에</p><p>(다) 학생 감상문</p></blockquote>';
    expect(trimPassageToAskedWorks({ ...passage(''), html }, [item('')])).toBeNull();
  });

  it('작품 상자 안 구역은 띄어쓰기 없이 붙어도 센다 — `<strong>(다)</strong>과학 기사`(코덱스 r78)', () => {
    for (const written of ['<p><strong>(다)</strong>과학 기사</p>', '<p>(다)학생 감상문</p>']) {
      const html = '<blockquote data-box="가"><p>죽는 날까지 하늘을 우러러</p></blockquote>'
        + `<blockquote data-box="나"><p>까마득한 날에</p>${written}</blockquote>`;
      expect(trimPassageToAskedWorks({ ...passage(''), html }, [item('')])).toBeNull();
    }
  });

  it('괄호 안을 띄어 쓴 `( 다 )` 도 구역이고 `( 가 ) 와 ( 나 ) 를 읽고` 는 안내문이다(코덱스 r83)', () => {
    for (const written of ['<p>( 다 ) 학생 감상문</p>', '<p>( <strong>다</strong> ) 학생 감상문</p>', '<p>(&nbsp;다&nbsp;)학생 감상문</p>']) {
      expect([...parenSectionsOf(host(written))]).toEqual(['다']);
      const html = '<blockquote data-box="가"><p>죽는 날까지 하늘을 우러러</p></blockquote>'
        + `<blockquote data-box="나"><p>까마득한 날에</p>${written}</blockquote>`;
      expect(trimPassageToAskedWorks({ ...passage(''), html }, [item('')])).toBeNull();
    }
    for (const head of ['<p>( 가 ) 와 ( 나 ) 를 읽고 물음에 답하시오.</p>', '<p>( 가 )와 <em>(</em> 나 )를 읽고 물음에 답하시오.</p>']) {
      expect([...parenSectionsOf(host(head))]).toEqual([]);
      expect(trim(head)?.html).not.toContain('읽고 물음에 답하시오');
    }
  });

  it('꾸밈 태그 사이에서 한글 자모가 갈려도 덩이를 다 읽고 판정한다(코덱스 r84)', () => {
    const [d, a, w, wa] = ['\u1103', '\u1161', '\u110b', '\u116a']; // ᄃ ᅡ ᄋ ᅪ
    const written = `<p>( <strong>${d}</strong>${a} ) 학생 감상문</p>`;
    expect([...parenSectionsOf(host(written))]).toEqual(['다']);
    // 폭 없는 글자로 갈려도 같다(코덱스 r85)
    expect([...parenSectionsOf(host(`<p>(${d}\ufeff${a}) 학생 감상문</p>`))]).toEqual(['다']);
    const html = '<blockquote data-box="가"><p>죽는 날까지 하늘을 우러러</p></blockquote>'
      + `<blockquote data-box="나"><p>까마득한 날에</p>${written}</blockquote>`;
    expect(trimPassageToAskedWorks({ ...passage(''), html }, [item('')])).toBeNull();
    expect([...parenSectionsOf(host(`<p>(가) ${w}<em>${wa}</em> (나)를 읽고 물음에 답하시오.</p>`))]).toEqual([]);
  });

  it('작품 수만 부르는 발문에 태그가 모자라면 지문 전체다(코덱스 r139)', () => {
    const html = '<blockquote data-box="가"><p>죽는 날까지</p></blockquote><blockquote data-box="나"><p>까마득한 날에</p></blockquote>';
    const asks = (stem: string) => trimPassageToAskedWorks({ ...passage(''), html }, [{ ...item(''), stem_html: `<p>${stem}</p>` }]);
    expect(asks('이 작품의 화자는?')).not.toBeNull();
    expect(asks('두 작품의 공통점으로 가장 적절한 것은?')).toBeNull();
  });
});
