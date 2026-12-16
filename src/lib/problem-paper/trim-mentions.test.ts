import { describe, it, expect } from 'vitest';
import { trimPassageToAskedWorks } from './trim-works';
import { sanitizeProblemHTML } from '@/lib/sanitize-problem';
import type { PaperItemSnapshot, PaperPassageSnapshot, PassageWork } from '@/types/problem-bank';

/** 뺄 구역을 부르는지 보는 판정(trim-mentions.ts) — trim-works.test.ts 가 300줄에 닿아 뗐다 */

const WORKS: PassageWork[] = [
  { label: '가', title: '서시', author: '윤동주' },
  { label: '나', title: '광야', author: '이육사' },
];

function passage(ga: string, na: string, note: string): PaperPassageSnapshot {
  return {
    id: 'p1', label: '', title: '서시 · 광야', author: '윤동주 · 이육사', works: WORKS,
    render_mode: 'text', image_path: '',
    html: '<p>(가)와 (나)를 읽고 물음에 답하시오.</p>'
      + `<blockquote data-box="가"><p>${ga}</p></blockquote>`
      + `<blockquote data-box="나"><p>${na}</p></blockquote>`
      + `<blockquote data-box="보기"><p>${note}</p></blockquote>`,
  };
}

function item(p: PaperPassageSnapshot, stem: string): PaperItemSnapshot {
  return {
    number: 1, question_type: '객관식', stem_html: `<p>${stem}</p>`, choices: [], answer: '1', score: null,
    explanation_html: '', area_path: [], work_title: '서시', work_titles: ['서시'], render_mode: 'text',
    image_path: '', figure_paths: [], passage: p,
    source: { source_type: '내신기출', title: '', school_name: '', year: '', grade: '', exam_type: '', publisher: '' },
  };
}

describe('남긴 〈보기〉의 원문자 범위', () => {
  it('뺄 구역의 원문자를 가운데에 품으면 빼지 않는다(코덱스 r55)', () => {
    const p = passage('㉠죽는 날까지 ㉢하늘을', '㉡까마득한 날에', '㉠~㉢에 드러난 화자의 태도');
    expect(trimPassageToAskedWorks(p, [item(p, '〈보기〉를 바탕으로')])).toBeNull();
  });

  it('범위가 뺄 구역의 원문자를 품지 않으면 뺀다', () => {
    const p = passage('㉠죽는 날까지 ㉡하늘을', '㉢까마득한 날에', '㉠~㉡에 드러난 화자의 태도');
    expect(trimPassageToAskedWorks(p, [item(p, '〈보기〉를 바탕으로')])?.dropped.map((w) => w.title))
      .toEqual(['광야']);
  });

  it('`㉠에서 ㉢까지` 도 범위로 읽는다(코덱스 r56)', () => {
    const p = passage('㉠죽는 날까지 ㉢하늘을', '㉡까마득한 날에', '㉠에서 ㉢까지 드러난 화자의 태도');
    expect(trimPassageToAskedWorks(p, [item(p, '〈보기〉를 바탕으로')])).toBeNull();
  });

  it('`㉠에서부터 ㉢까지` 도 범위로 읽는다(코덱스 r57)', () => {
    const p = passage('㉠죽는 날까지 ㉢하늘을', '㉡까마득한 날에', '㉠에서부터 ㉢까지 드러난 화자의 태도');
    expect(trimPassageToAskedWorks(p, [item(p, '〈보기〉를 바탕으로')])).toBeNull();
  });

  it('빼기표 `−`·줄바꿈 금지 줄표 `‑` 도 범위로 읽는다(코덱스 r75)', () => {
    for (const dash of ['−', '‑', '‒', '‐']) {
      const p = passage('㉠죽는 날까지 ㉢하늘을', '㉡까마득한 날에', `㉠${dash}㉢에 드러난 화자의 태도`);
      expect(trimPassageToAskedWorks(p, [item(p, '〈보기〉를 바탕으로')])).toBeNull();
    }
  });

  it('문단을 넘어 범위를 잇지 않는다', () => {
    const p = passage('㉠죽는 날까지 ㉢하늘을', '㉡까마득한 날에', '㉠</p><p>~㉢ 과 달리');
    expect(trimPassageToAskedWorks(p, [item(p, '〈보기〉를 바탕으로')])?.dropped).toHaveLength(1);
  });
});

describe('그림에 기대는 발문', () => {
  it('발문이 그림뿐이면 지문을 통째로 찍는다(코덱스 r58)', () => {
    const p = passage('죽는 날까지', '까마득한 날에', '');
    const figureOnly = { ...item(p, ''), stem_html: '<figure data-figure="1"></figure>' };
    expect(trimPassageToAskedWorks(p, [figureOnly])).toBeNull();
  });

  it('글뿐인 발문은 예전처럼 뺀다', () => {
    const p = passage('죽는 날까지', '까마득한 날에', '');
    expect(trimPassageToAskedWorks(p, [item(p, '윗글의 화자는?')])?.dropped.map((w) => w.title)).toEqual(['광야']);
  });
});

describe('빼려는 작품을 제목으로 부르는 발문·선지', () => {
  it('선지가 「광야」를 부르면 지문을 통째로 찍는다(코덱스 r59)', () => {
    const p = passage('죽는 날까지', '까마득한 날에', '');
    const it1 = { ...item(p, '윗글에 대한 설명으로 적절한 것은?'), choices: ['<p>(가)는 「광야」의 화자와 달리 내면을 성찰한다.</p>'] };
    expect(trimPassageToAskedWorks(p, [it1])).toBeNull();
  });

  it('〈보기〉가 띄어 쓴 제목으로 불러도 같다', () => {
    const p = passage('죽는 날까지', '까마득한 날에', '광 야 의 시대 인식');
    expect(trimPassageToAskedWorks(p, [item(p, '〈보기〉를 바탕으로')])).toBeNull();
  });

  it('남기는 작품 제목만 부르면 예전처럼 뺀다', () => {
    const p = passage('죽는 날까지', '까마득한 날에', '');
    expect(trimPassageToAskedWorks(p, [item(p, '「서시」의 화자는?')])?.dropped.map((w) => w.title)).toEqual(['광야']);
  });
});

describe('상자 밖 본문 문단', () => {
  const withLoose = (loose: string): PaperPassageSnapshot => {
    const p = passage('죽는 날까지', '까마득한 날에', '바탕 글');
    return { ...p, html: p.html.replace('<blockquote data-box="나">', `<p>${loose}</p><blockquote data-box="나">`) };
  };

  it('작품 사이 문단이 뺄 구역을 부르면 지문을 통째로 찍는다(코덱스 r62)', () => {
    const p = withLoose('윗글의 마지막 행을 (나)의 마지막 행과 비교해 보자.');
    expect(trimPassageToAskedWorks(p, [item(p, '위 비교에 대한 설명으로 적절한 것은?')])).toBeNull();
  });

  it('맨 위 안내문만 부르면 예전처럼 뺀다', () => {
    const p = withLoose('다음 글을 함께 읽어 보자.');
    expect(trimPassageToAskedWorks(p, [item(p, '(가)에 대한 설명으로 적절한 것은?')])?.dropped.map((w) => w.title))
      .toEqual(['광야']);
  });

  it('상자 밖 문단의 원문자도 본다 — 남긴 문단이 뺄 구역의 ㉡ 을 부르면 통째로(코덱스 r63)', () => {
    const p = { ...withLoose('㉠과 ㉡을 비교해 보자.'), html: '' };
    const base = passage('㉠죽는 날까지', '㉡까마득한 날에', '바탕 글');
    p.html = base.html.replace('<blockquote data-box="나">', '<p>㉠과 ㉡을 비교해 보자.</p><blockquote data-box="나">');
    expect(trimPassageToAskedWorks(p, [item(p, '윗글의 화자는?')])).toBeNull();
  });

  it('작품 사이 지시문은 머리 안내문이 아니다(코덱스 r63)', () => {
    const p = withLoose('이어서 (나)를 읽고 다음 물음에 답하시오.');
    expect(trimPassageToAskedWorks(p, [item(p, '윗글의 화자는?')])).toBeNull();
  });

  it('머리 안내문과 같은 문단의 뒷문장은 본다(코덱스 r66)', () => {
    const p: PaperPassageSnapshot = {
      ...passage('', '', ''),
      works: [{ label: '가', title: '서시', author: '윤동주' }, { label: '나', title: '광야', author: '이육사' }],
      html: '<p>다음 글을 읽고 물음에 답하시오. ㉡의 표현을 먼저 확인하시오.</p>'
        + '<blockquote data-box="가"><p>㉠죽는 날까지</p></blockquote>'
        + '<blockquote data-box="나"><p>㉡까마득한 날에</p></blockquote>',
    };
    const asksGa = { ...item(p, '윗글의 화자는?'), work_title: '서시', work_titles: ['서시'] };
    expect(trimPassageToAskedWorks(p, [asksGa])).toBeNull();
    const plain: PaperPassageSnapshot = { ...p, html: p.html.replace(' ㉡의 표현을 먼저 확인하시오.', '') };
    expect(trimPassageToAskedWorks(plain, [asksGa])?.dropped.map((w) => w.title)).toEqual(['광야']);
  });

  it('전각 마침표·물음표도 머리 안내문의 문장 끝이다(코덱스 r67)', () => {
    const base: PaperPassageSnapshot = {
      ...passage('', '', ''),
      works: [{ label: '가', title: '서시', author: '윤동주' }, { label: '나', title: '광야', author: '이육사' }],
      html: '',
    };
    const boxes = '<blockquote data-box="가"><p>㉠죽는 날까지</p></blockquote>'
      + '<blockquote data-box="나"><p>㉡까마득한 날에</p></blockquote>';
    for (const head of ['다음 글을 읽고 물음에 답하시오。㉡의 표현을 먼저 확인하시오。', '다음 글을 읽고 물음에 답하시오？㉡을 보시오！']) {
      const p = { ...base, html: `<p>${head}</p>${boxes}` };
      const asksGa = { ...item(p, '윗글의 화자는?'), work_title: '서시', work_titles: ['서시'] };
      expect(trimPassageToAskedWorks(p, [asksGa])).toBeNull();
    }
  });

  it('정해진 끝맺음 뒤가 이어지는 안내문은 구역을 부르는 글로 본다(코덱스 r68)', () => {
    const base: PaperPassageSnapshot = {
      ...passage('', '', ''),
      works: [{ label: '가', title: '서시', author: '윤동주' }, { label: '나', title: '광야', author: '이육사' }],
      html: '',
    };
    const boxes = '<blockquote data-box="가"><p>㉠죽는 날까지</p></blockquote>'
      + '<blockquote data-box="나"><p>㉡까마득한 날에</p></blockquote>';
    const asks = (head: string) => {
      const p = { ...base, html: `<p>${head}</p>${boxes}` };
      return trimPassageToAskedWorks(p, [{ ...item(p, '윗글의 화자는?'), work_title: '서시', work_titles: ['서시'] }]);
    };
    expect(asks('다음 글을 읽고 물음에 답하되, (나)의 ㉡을 근거로 삼으시오.')).toBeNull();
    // 끝맺음은 정해진 꼴이어도 가운데에서 근거를 정하면 구역을 부르는 글이다(코덱스 r69)
    expect(asks('다음 글을 읽고 (나)의 ㉡을 근거로 물음에 답하시오.')).toBeNull();
    expect(asks('다음 글을 읽고 「광야」와 비교하여 물음에 답하시오.')).toBeNull();
    for (const head of ['(가)와 (나)를 읽고 물음에 답하시오.', '[20~23] 다음 두 편의 시를 읽고 물음에 답하시오.']) {
      expect(asks(head)?.dropped.map((w) => w.title)).toEqual(['광야']);
    }
    for (const head of ['다음 글을 읽고 물음에 답하시오.', '다음 글을 읽고 물음에 답하라', '다음 글을 읽고 질문에 답하십시오.']) {
      expect(asks(head)?.dropped.map((w) => w.title)).toEqual(['광야']);
    }
  });

  it('앞 구역을 떼어도 그 뒤 지시문은 머리로 읽지 않는다(코덱스 r63)', () => {
    const p = withLoose('(가)를 읽고 물음에 답하시오.');
    const asksNa = { ...item(p, '윗글의 화자는?'), work_title: '광야', work_titles: ['광야'] };
    expect(trimPassageToAskedWorks(p, [asksNa])).toBeNull();
  });

  it('등록 밖 (가) 뒤의 지시문도 머리가 아니다 — 머리는 문서의 첫 구역 앞에서 끝난다(코덱스 r64)', () => {
    const works: PassageWork[] = [
      { label: '나', title: '서시', author: '윤동주' },
      { label: '다', title: '광야', author: '이육사' },
    ];
    const p: PaperPassageSnapshot = {
      ...passage('', '', ''), works,
      html: '<p>(가)~(다)를 읽고 물음에 답하시오.</p>'
        + '<blockquote data-box="가"><p>학생의 메모</p></blockquote>'
        + '<p>이어서 (다)를 읽고 다음 물음에 답하시오.</p>'
        + '<blockquote data-box="나"><p>죽는 날까지</p></blockquote>'
        + '<blockquote data-box="다"><p>까마득한 날에</p></blockquote>',
    };
    expect(trimPassageToAskedWorks(p, [item(p, '윗글의 화자는?')])).toBeNull();
    // 첫 구역이 다른 요소 안에 들어 있어도 머리는 그 앞에서 끝난다(코덱스 r67) — 정화기가 남기는 목록으로 감싼다(`<div>` 는 걷혀 겹침이 안 남는다, 코덱스 r68)
    const wrapped = { ...p, html: p.html.replace(/<blockquote data-box="가">.*?<\/blockquote>/, (m) => `<ul><li>${m}</li></ul>`) };
    expect(sanitizeProblemHTML(wrapped.html)).toContain('<ul><li><blockquote data-box="가">');
    expect(trimPassageToAskedWorks(wrapped, [item(wrapped, '윗글의 화자는?')])).toBeNull();
  });

  describe('등록 밖 구역의 원문자(코덱스 r65)', () => {
    const works: PassageWork[] = [
      { label: '가', title: '서시', author: '윤동주' },
      { label: '나', title: '광야', author: '이육사' },
    ];
    const withStray = (stray: string): PaperPassageSnapshot => ({
      ...passage('', '', ''), works,
      html: '<p>(가)~(다)를 읽고 물음에 답하시오.</p>'
        + '<blockquote data-box="가"><p>㉠죽는 날까지</p></blockquote>'
        + '<blockquote data-box="나"><p>㉡까마득한 날에</p></blockquote>'
        + `<blockquote data-box="다"><p>${stray}</p></blockquote>`,
    });

    it('남기는 (다) 감상문이 뺄 (나)의 ㉡ 을 부르면 통째로 찍는다', () => {
      const p = withStray('㉡의 표현을 평가해 보자.');
      expect(trimPassageToAskedWorks(p, [item(p, '윗글의 화자는?')])).toBeNull();
    });

    it('범위로 불러도 같다', () => {
      const p = withStray('㉠~㉡을 견주어 보자.');
      expect(trimPassageToAskedWorks(p, [item(p, '윗글의 화자는?')])).toBeNull();
    });

    it('목록 안에 든 (다) 감상문도 같다(코덱스 r66)', () => {
      const p: PaperPassageSnapshot = {
        ...withStray(''),
        html: '<p>(가)~(다)를 읽고 물음에 답하시오.</p>'
          + '<blockquote data-box="가"><p>㉠죽는 날까지</p></blockquote>'
          + '<blockquote data-box="나"><p>㉡까마득한 날에</p></blockquote>'
          + '<ul><li><blockquote data-box="다"><p>㉡의 표현을 평가해 보자.</p></blockquote></li></ul>',
      };
      expect(trimPassageToAskedWorks(p, [item(p, '윗글의 화자는?')])).toBeNull();
    });

    it('남기는 (가) 상자 안 해설의 범위가 뺄 (나)의 원문자를 품어도 통째로 찍는다(코덱스 r99)', () => {
      const keptRange = (range: string): PaperPassageSnapshot => ({
        ...withStray(''),
        html: `<blockquote data-box="가"><p>㉠죽는 날까지 ㉢하늘을</p><p>${range}을 비교해 보자.</p></blockquote>`
          + '<blockquote data-box="나"><p>㉡까마득한 날에</p></blockquote>',
      });
      const through = keptRange('㉠~㉢');
      expect(trimPassageToAskedWorks(through, [item(through, '윗글의 화자는?')])).toBeNull();
      const beyond = keptRange('㉢~㉣');
      expect(trimPassageToAskedWorks(beyond, [item(beyond, '윗글의 화자는?')])).not.toBeNull();
    });

    it('남기는 작품의 ㉠ 만 부르면 예전처럼 뺀다', () => {
      const p = withStray('㉠의 표현을 평가해 보자.');
      expect(trimPassageToAskedWorks(p, [item(p, '윗글의 화자는?')])?.dropped.map((w) => w.title)).toEqual(['광야']);
    });
  });
});
