import { describe, it, expect } from 'vitest';
import { trimmableGroupCount, trimmedFigurePaths, trimPassageToAskedWorks } from './trim-works';
import type { PaperItemSnapshot, PaperPassageSnapshot, PassageWork } from '@/types/problem-bank';

const WORKS: PassageWork[] = [
  { label: '가', title: '서시', author: '윤동주' },
  { label: '나', title: '광야', author: '이육사' },
];
const HTML = '<p>(가)와 (나)를 읽고 물음에 답하시오.</p>'
  + '<blockquote data-box="가"><p>죽는 날까지 하늘을 우러러</p></blockquote>'
  + '<blockquote data-box="나"><p>까마득한 날에</p></blockquote>'
  + '<blockquote data-box="보기"><p>보기 글</p></blockquote>';

function passage(over: Partial<PaperPassageSnapshot> = {}): PaperPassageSnapshot {
  return {
    id: 'p1', label: '', title: '서시 · 광야', author: '윤동주 · 이육사', html: HTML,
    render_mode: 'text', image_path: '', works: WORKS, ...over,
  };
}

function item(workTitles: string[] | undefined, over: Partial<PaperItemSnapshot> = {}): PaperItemSnapshot {
  return {
    number: 1, question_type: '객관식', stem_html: '<p>물음</p>', choices: [], answer: '1', score: null,
    explanation_html: '', area_path: [], work_title: (workTitles ?? []).join(' · '),
    work_titles: workTitles, render_mode: 'text', image_path: '', figure_paths: [],
    passage: passage(),
    source: { source_type: '내신기출', title: '', school_name: '', year: '', grade: '', exam_type: '', publisher: '' },
    ...over,
  };
}

describe('trimPassageToAskedWorks', () => {
  it('(가)만 묻는 묶음이면 (나) 구역과 그 구역을 부르는 머리 안내문을 빼고 〈보기〉는 남긴다(코덱스 r70)', () => {
    const out = trimPassageToAskedWorks(passage(), [item(['서시'])]);
    expect(out?.dropped.map((w) => w.title)).toEqual(['광야']);
    expect(out?.html).toContain('data-box="가"');
    expect(out?.html).not.toContain('data-box="나"');
    expect(out?.html).not.toContain('읽고 물음에 답하시오');
    expect(out?.html).toContain('data-box="보기"');
  });

  it('구역을 안 부르는 머리 안내문은 남기고, 구역을 부르는 안내문이 다른 문장과 한 문단이면 빼지 않는다(코덱스 r70)', () => {
    const generic = passage({ html: HTML.replace('(가)와 (나)를 읽고', '다음 글을 읽고') });
    expect(trimPassageToAskedWorks(generic, [item(['서시'])])?.html).toContain('다음 글을 읽고 물음에 답하시오.');
    const mixed = passage({ html: HTML.replace('답하시오.</p>', '답하시오. 두 시의 계절감을 떠올려 보자.</p>') });
    expect(trimPassageToAskedWorks(mixed, [item(['서시'])])).toBeNull();
  });

  it('묶음 안 문항들이 묻는 작품의 합집합을 남긴다 — 둘 다 묻게 되면 빼지 않는다', () => {
    expect(trimPassageToAskedWorks(passage(), [item(['서시']), item(['광야'])])).toBeNull();
  });

  it('작품 목록이 빈 문항(지문 전체)이 하나라도 있으면 빼지 않는다', () => {
    expect(trimPassageToAskedWorks(passage(), [item(['서시']), item([])])).toBeNull();
  });

  it('제목은 열쇠로 견준다 — 띄어쓰기만 달라도 같은 작품이다', () => {
    const out = trimPassageToAskedWorks(
      passage({ works: [{ ...WORKS[0], title: '엄마 걱정' }, WORKS[1]] }), [item(['엄마걱정'])],
    );
    expect(out?.dropped.map((w) => w.title)).toEqual(['광야']);
  });

  it('빼려는 구역 표시를 발문·선지가 부르면 빼지 않는다 — 작품 태그가 덜 붙은 것(코덱스 r44)', () => {
    expect(trimPassageToAskedWorks(passage(), [item(['서시'], { stem_html: '<p>(가)와 (나)의 공통점은?</p>' })])).toBeNull();
    expect(trimPassageToAskedWorks(passage(), [item(['서시'], { choices: ['（ 나 ）는 대상을 그린다'] })])).toBeNull();
    expect(trimPassageToAskedWorks(passage(), [item(['서시'], { stem_html: '<p>(<u>나</u>)에 대한 설명</p>' })])).toBeNull();
    // 남기는 구역만 부르면 그대로 뺀다
    expect(trimPassageToAskedWorks(passage(), [item(['서시'], { stem_html: '<p>(가)의 화자는?</p>' })])?.dropped)
      .toHaveLength(1);
  });

  it('엔티티 공백·뺄 구역 안의 [A]·㉠ 을 불러도 빼지 않는다(코덱스 r45)', () => {
    expect(trimPassageToAskedWorks(passage(), [item(['서시'], { stem_html: '<p>(&nbsp;나&nbsp;)의 화자는?</p>' })])).toBeNull();
    const inner = HTML.replace('<p>까마득한 날에</p>',
      '<p>까마득한 ㉣날에</p><blockquote data-box="A"><p>하늘이 처음 열리고</p></blockquote>');
    const p = passage({ html: inner });
    expect(trimPassageToAskedWorks(p, [item(['서시'], { stem_html: '<p>[A]에 대한 설명으로 적절한 것은?</p>' })])).toBeNull();
    expect(trimPassageToAskedWorks(p, [item(['서시'], { choices: ['㉣은 시간을 드러낸다'] })])).toBeNull();
    // 남기는 구역의 표시만 부르면 그대로 뺀다
    expect(trimPassageToAskedWorks(p, [item(['서시'], { stem_html: '<p>(가)의 화자는?</p>' })])?.dropped).toHaveLength(1);
  });

  it('띄어쓴 상자 이름·괄호를 단 상자 이름·범위로 불러도 빼지 않는다(코덱스 r46)', () => {
    const spaced = passage({ html: HTML.replace('<p>까마득한 날에</p>',
      '<p>까마득한 날에</p><blockquote data-box="자료 1"><p>자료 글</p></blockquote>') });
    expect(trimPassageToAskedWorks(spaced, [item(['서시'], { stem_html: '<p>〈자료 1〉을 참고할 때</p>' })])).toBeNull();
    const bracketed = passage({ html: HTML.replace('<p>까마득한 날에</p>',
      '<p>까마득한 날에</p><blockquote data-box="[가]"><p>다른 글</p></blockquote>') });
    expect(trimPassageToAskedWorks(bracketed, [item(['서시'], { stem_html: '<p>[가]의 내용은?</p>' })])).toBeNull();
    const three = passage({
      works: [...WORKS, { label: '다', title: '절정', author: '이육사' }],
      html: HTML.replace('<blockquote data-box="보기">', '<blockquote data-box="다"><p>매운 계절의</p></blockquote><blockquote data-box="보기">'),
    });
    expect(trimPassageToAskedWorks(three, [item(['서시', '절정'], { stem_html: '<p>(가) ~ (다)에 대한 설명으로</p>' })])).toBeNull();
    expect(trimPassageToAskedWorks(three, [item(['서시', '절정'], { stem_html: '<p>(가)부터 (다)까지</p>' })])).toBeNull();
    // 범위 밖 구역만 빼면 그대로 뺀다
    expect(trimPassageToAskedWorks(three, [item(['서시', '광야'], { stem_html: '<p>(가)~(나)의 공통점</p>' })])?.dropped
      .map((w) => w.title)).toEqual(['절정']);
  });

  it('전각 물결표 범위·남기는 〈보기〉의 인용도 빼지 않고, 괄호 종류는 가린다(코덱스 r47)', () => {
    const three = passage({
      works: [...WORKS, { label: '다', title: '절정', author: '이육사' }],
      html: HTML.replace('<blockquote data-box="보기">', '<blockquote data-box="다"><p>매운 계절의</p></blockquote><blockquote data-box="보기">'),
    });
    expect(trimPassageToAskedWorks(three, [item(['서시', '절정'], { stem_html: '<p>(가)～(다)에 대한 설명으로</p>' })])).toBeNull();
    const quoted = passage({ html: HTML.replace('<p>보기 글</p>', '<p>(나)의 화자와 달리</p>') });
    expect(trimPassageToAskedWorks(quoted, [item(['서시'], { stem_html: '<p>〈보기〉를 바탕으로</p>' })])).toBeNull();
    // 뺄 (나) 안의 [가] 상자는 남길 (가) 를 부르는 발문과 다른 표시다
    const squared = passage({ html: HTML.replace('<p>까마득한 날에</p>',
      '<p>까마득한 날에</p><blockquote data-box="[가]"><p>다른 글</p></blockquote>') });
    expect(trimPassageToAskedWorks(squared, [item(['서시'], { stem_html: '<p>(가)의 화자는?</p>' })])?.dropped)
      .toHaveLength(1);
  });

  it('남긴 〈보기〉가 뺄 구역의 원문자를 부르면 빼지 않고, 남긴 작품 구절을 인용할 때만 뺀다(코덱스 r48·r49)', () => {
    const marked = (kept: string, note = '㉣의 화자와 달리') => passage({ html: HTML
      .replace('<p>죽는 날까지 하늘을 우러러</p>', `<p>${kept}</p>`)
      .replace('<p>까마득한 날에</p>', '<p>㉣까마득한 날에</p>')
      .replace('<p>보기 글</p>', `<p>${note}</p>`) });
    const ask = [item(['서시'], { stem_html: '<p>〈보기〉를 바탕으로</p>' })];
    expect(trimPassageToAskedWorks(marked('죽는 날까지 하늘을 우러러'), ask)).toBeNull();
    // 두 작품에 다 ㉣ 이 있으면 인용 없이는 어느 쪽인지 모른다
    expect(trimPassageToAskedWorks(marked('㉣죽는 날까지'), ask)).toBeNull();
    expect(trimPassageToAskedWorks(marked('㉣죽는 날까지', '㉣ ‘까마득한 날에’와 달리'), ask)).toBeNull();
    expect(trimPassageToAskedWorks(marked('㉣죽는 날까지', '㉣ ‘죽는 날까지’와 달리'), ask)?.dropped).toHaveLength(1);
    // 인용 구절이 남긴 작품의 다른 줄에 있을 뿐 ㉣ 에 붙은 것은 뺄 작품이다(코덱스 r50)
    expect(trimPassageToAskedWorks(marked('㉣죽는 날까지</p><p>까마득한 날에 ', '㉣ ‘까마득한 날에’와 달리'), ask)).toBeNull();
    // 두 작품 다 ㉣ 뒤에 같은 구절이면 어느 쪽인지 모른다
    expect(trimPassageToAskedWorks(marked('㉣까마득한 날에', '㉣ ‘까마득한 날에’와 달리'), ask)).toBeNull();
  });

  it('원문자와 인용 구절은 같은 문단 안에서만 잇고, 뺄 구역의 따옴표 붙은 같은 참조도 본다(코덱스 r51)', () => {
    const three = (ga: string, na: string, da: string) => passage({
      works: [...WORKS, { label: '다', title: '절정', author: '이육사' }],
      html: '<p>(가)~(다)를 읽고 물음에 답하시오.</p>'
        + `<blockquote data-box="가"><p>${ga}</p></blockquote>`
        + `<blockquote data-box="나"><p>${na}</p></blockquote>`
        + `<blockquote data-box="다"><p>${da}</p></blockquote>`
        + '<blockquote data-box="보기"><p>㉣ ‘까마득한 날에’와 달리</p></blockquote>',
    });
    const ask = [item(['서시', '절정'], { stem_html: '<p>〈보기〉를 바탕으로</p>' })];
    // 남긴 (가) 끝의 ㉣ 과 남긴 (다) 첫 구절을 이어 읽지 않는다 — 인용 출처는 뺄 (나)다
    expect(trimPassageToAskedWorks(three('죽는 날까지 ㉣', '㉣‘까마득한 날에’', '까마득한 날에 매운 계절'), ask)).toBeNull();
    // 한 문단 안 줄바꿈도 경계다
    expect(trimPassageToAskedWorks(three('죽는 날까지 ㉣<br>까마득한 날에', '㉣ 하늘', '매운 계절'), ask)).toBeNull();
    // 뺄 (나)에 따옴표 붙은 같은 참조가 있으면 남긴 작품에 있어도 어느 쪽인지 모른다
    expect(trimPassageToAskedWorks(three('㉣까마득한 날에', '㉣‘까마득한 날에’', '매운 계절'), ask)).toBeNull();
    // 남긴 작품 한 문단 안에서 붙어 있고 뺄 구역엔 다른 구절이면 뺀다
    expect(trimPassageToAskedWorks(three('㉣까마득한 날에', '㉣ 하늘', '매운 계절'), ask)?.dropped.map((w) => w.title))
      .toEqual(['광야']);
  });

  it('걷은 이름 상자 자리와 〈보기〉의 문단 경계도 넘어 잇지 않는다(코덱스 r52)', () => {
    const build = (ga: string, note: string) => passage({
      works: [...WORKS, { label: '다', title: '절정', author: '이육사' }],
      html: '<p>(가)~(다)를 읽고 물음에 답하시오.</p>'
        + `<blockquote data-box="가">${ga}</blockquote>`
        + '<blockquote data-box="나"><p>㉣ 하늘 까마득한 날에</p></blockquote>'
        + '<blockquote data-box="다"><p>매운 계절</p></blockquote>'
        + `<blockquote data-box="보기">${note}</blockquote>`,
    });
    const ask = [item(['서시', '절정'], { stem_html: '<p>〈보기〉를 바탕으로</p>' })];
    const quote = '<p>㉣ ‘까마득한 날에’와 달리</p>';
    // (가) 안 〈자료〉 상자를 걷은 자리를 넘어 ㉣ 과 뒤 구절을 잇지 않는다
    expect(trimPassageToAskedWorks(build('죽는 날까지 ㉣<blockquote data-box="자료">설명</blockquote>까마득한 날에', quote), ask))
      .toBeNull();
    // 가로줄을 넘어서도 잇지 않는다(코덱스 r53)
    expect(trimPassageToAskedWorks(build('<p>죽는 날까지 ㉣<hr>까마득한 날에</p>', quote), ask)).toBeNull();
    // 〈보기〉 한 문단 끝의 ㉣ 과 다음 문단 첫머리 인용구는 한 참조가 아니다
    expect(trimPassageToAskedWorks(build('<p>㉣까마득한 날에</p>', '<p>㉣</p><p>‘까마득한 날에’와 달리</p>'), ask)).toBeNull();
    // 같은 덩이 안에서 붙어 있으면 그대로 뺀다
    expect(trimPassageToAskedWorks(build('<p>㉣까마득한 날에</p>', quote), ask)?.dropped.map((w) => w.title)).toEqual(['광야']);
  });

  it('조합형 (나)·대괄호·원문자 범위도 뺄 구역을 부른다(코덱스 r53·r54)', () => {
    const decomposed = '(\u1102\u1161)';
    expect(trimPassageToAskedWorks(passage(), [item(['서시'], { stem_html: `<p>${decomposed}의 화자는?</p>` })])).toBeNull();
    const marked = passage({ html: HTML.replace('하늘을 우러러</p>', '㉠</p><blockquote data-box="A"><p>a</p></blockquote>')
      .replace('까마득한 날에</p>', '㉡</p><blockquote data-box="B"><p>b</p></blockquote>') });
    const ask = (stem: string) => trimPassageToAskedWorks(marked, [item(['서시'], { stem_html: `<p>${stem}</p>` })]);
    expect([ask('[A]~[C]의 공통점'), ask('㉠∼㉢의 의미')]).toEqual([null, null]);
    expect(ask('[A]의 내용')?.dropped.map((w) => w.title)).toEqual(['광야']);
  });

  it('전각 영문·괄호로 적은 참조도 같은 표시다 — ［Ａ］·＜보기＞(코덱스 r48)', () => {
    const boxed = passage({ html: HTML.replace('<p>까마득한 날에</p>',
      '<p>까마득한 날에</p><blockquote data-box="A"><p>구간 글</p></blockquote>') });
    expect(trimPassageToAskedWorks(boxed, [item(['서시'], { stem_html: '<p>［Ａ］의 내용은?</p>' })])).toBeNull();
    const noted = passage({ html: HTML.replace('<p>까마득한 날에</p>',
      '<p>까마득한 날에</p><blockquote data-box="자료"><p>자료 글</p></blockquote>') });
    expect(trimPassageToAskedWorks(noted, [item(['서시'], { stem_html: '<p>＜자료＞를 참고할 때</p>' })])).toBeNull();
  });

  it('지문에 없는 작품을 물으면 어느 구역인지 몰라 빼지 않는다', () => {
    expect(trimPassageToAskedWorks(passage(), [item(['진달래꽃'])])).toBeNull();
  });

  it('옛 스냅샷(works 없음)은 지문 전체다', () => {
    expect(trimPassageToAskedWorks(passage({ works: undefined }), [item(['서시'])])).toBeNull();
  });

  it('옛 스냅샷의 문항은 파생 문자열로 물러선다', () => {
    const out = trimPassageToAskedWorks(passage(), [item(undefined, { work_title: '서시' })]);
    expect(out?.dropped.map((w) => w.title)).toEqual(['광야']);
  });

  it('범위 표시(가~라)·빈 표시·겹친 표시면 빼지 않는다', () => {
    const range = [{ ...WORKS[0], label: '가~라' }, WORKS[1]];
    expect(trimPassageToAskedWorks(passage({ works: range }), [item(['서시'])])).toBeNull();
    const blank = [{ ...WORKS[0], label: '' }, WORKS[1]];
    expect(trimPassageToAskedWorks(passage({ works: blank }), [item(['서시'])])).toBeNull();
    const dup = [WORKS[0], { ...WORKS[1], label: '가' }];
    expect(trimPassageToAskedWorks(passage({ works: dup }), [item(['서시'])])).toBeNull();
  });

  it('구역 상자가 최상위에 하나씩 있지 않으면(글자 (가) 표기·상자 안의 상자) 빼지 않는다', () => {
    const literal = '<p>(가) 죽는 날까지</p><p>(나) 까마득한 날에</p>';
    expect(trimPassageToAskedWorks(passage({ html: literal }), [item(['서시'])])).toBeNull();
    const nested = '<blockquote data-box="가"><p>가</p><blockquote data-box="나"><p>나</p></blockquote></blockquote>';
    expect(trimPassageToAskedWorks(passage({ html: nested }), [item(['서시'])])).toBeNull();
  });

  it('작품으로 등록되지 않은 구역은 남긴다 — 무엇인지 모르는 글은 빼지 않는다', () => {
    const html = `${HTML.replace('(가)와 (나)', '(가)~(다)')}<blockquote data-box="다"><p>학생 감상문</p></blockquote>`;
    const out = trimPassageToAskedWorks(passage({ html }), [item(['서시'])]);
    expect(out?.html).toContain('data-box="다"');
    expect(out?.html).not.toContain('data-box="나"');
  });

  it('작품 상자 안에 (가)~(차) 상자가 또 있으면 어느 작품 글인지 몰라 빼지 않는다', () => {
    const html = '<blockquote data-box="가"><p>가</p></blockquote>'
      + '<blockquote data-box="나"><p>나</p><blockquote data-box="다"><p>학생 감상문</p></blockquote></blockquote>';
    expect(trimPassageToAskedWorks(passage({ html }), [item(['서시'])])).toBeNull();
    // [A]·〈보기〉 는 그 작품의 일부라 막지 않는다
    const bracket = '<blockquote data-box="가"><p>가</p></blockquote>'
      + '<blockquote data-box="나"><blockquote data-box="A"><p>나의 한 구간</p></blockquote></blockquote>';
    expect(trimPassageToAskedWorks(passage({ html: bracket }), [item(['서시'])])?.html)
      .not.toContain('나의 한 구간');
  });

  it('DOM 을 만들기 전에 정화한다 — 스냅샷에 섞인 이벤트 속성이 남지 않는다', () => {
    const html = HTML.replace('<p>죽는 날까지', '<p><img src="x" onerror="alert(1)">죽는 날까지');
    const out = trimPassageToAskedWorks(passage({ html }), [item(['서시'])]);
    expect(out?.html).not.toContain('onerror');
    expect(out?.html).toContain('죽는 날까지');
  });

  it('뺀 구역에만 있던 그림을 알려 준다 — 남은 글이 쓰는 그림은 빼지 않는다', () => {
    const html = '<blockquote data-box="가"><p>가</p><figure data-figure="1"></figure></blockquote>'
      + '<blockquote data-box="나"><p>나</p><figure data-figure="2"></figure></blockquote>';
    const out = trimPassageToAskedWorks(
      passage({ html, figure_paths: ['f1.jpg', 'f2.jpg'] }), [item(['서시'])],
    );
    expect(out?.droppedFigures).toEqual(['f2.jpg']);
    expect(trimmedFigurePaths([item(['서시'], { passage: passage({ html, figure_paths: ['f1.jpg', 'f2.jpg'] }) })]))
      .toEqual(new Map([['p1', new Set(['f2.jpg'])]]));
  });

  it('남은 그림이 같은 경로를 쓰면 그 경로는 빼지 않는다', () => {
    const html = '<blockquote data-box="가"><p>가</p><figure data-figure="1"></figure></blockquote>'
      + '<blockquote data-box="나"><p>나</p><figure data-figure="2"></figure></blockquote>';
    const same = trimPassageToAskedWorks(passage({ html, figure_paths: ['x.jpg', 'x.jpg'] }), [item(['서시'])]);
    expect(same).not.toBeNull();
    expect(same?.droppedFigures).toEqual([]);
  });

  it('남기는 글에 글로 못 읽는 그림이 찍히면 빼지 않는다 — 〈보기〉 안 그림, 지문 끝에 붙는 그림(코덱스 r60)', () => {
    const body = '<blockquote data-box="가"><p>죽는 날까지</p></blockquote>'
      + '<blockquote data-box="나"><p>까마득한 날에</p></blockquote>';
    const note = (inner: string) => `${body}<blockquote data-box="보기">${inner}</blockquote>`;
    const ask = (html: string, figures: string[]) => trimPassageToAskedWorks(
      passage({ html, figure_paths: figures }), [item(['서시'], { stem_html: '<p>〈보기〉를 바탕으로 감상한 것은?</p>' })],
    );
    expect(ask(note('<figure data-figure="1"></figure>'), ['a.jpg'])).toBeNull();
    // 3번은 자리표시자가 없어 지문 끝에 붙는다
    expect(ask(body, ['', '', 'c.jpg'])).toBeNull();
    // 경로가 빈 자리표시자는 '그림 없음' 안내만 찍힌다
    expect(ask(note('<p>글</p><figure data-figure="1"></figure>'), [''])).not.toBeNull();
    expect(ask(note('<p>글만</p>'), [])).not.toBeNull();
  });

  it('남길 구역이 비었으면 빼지 않는다 — 빈 (가) 상자만 찍히지 않게 지문 전체를 인쇄한다', () => {
    const empty = '<blockquote data-box="가"><p>\u00a0</p></blockquote>'
      + '<blockquote data-box="나"><p>까마득한 날에</p></blockquote>';
    expect(trimPassageToAskedWorks(passage({ html: empty }), [item(['서시'])])).toBeNull();
    const figureOnly = '<blockquote data-box="가"><figure data-figure="1"></figure></blockquote>'
      + '<blockquote data-box="나"><p>까마득한 날에</p></blockquote>';
    expect(trimPassageToAskedWorks(passage({ html: figureOnly, figure_paths: ['a.jpg'] }), [item(['서시'])]))
      .not.toBeNull();
    // 경로가 빈 자리표시자는 '그림 없음' 안내만 찍혀 본문이 아니다(코덱스 미니모의 24R)
    expect(trimPassageToAskedWorks(passage({ html: figureOnly, figure_paths: [''] }), [item(['서시'])])).toBeNull();
    // 띄어쓰기만 든 경로도 빈 경로다(figure-gaps 와 같은 판정, 코덱스 r34)
    expect(trimPassageToAskedWorks(passage({ html: figureOnly, figure_paths: ['  '] }), [item(['서시'])])).toBeNull();
    expect(trimPassageToAskedWorks(passage({ html: figureOnly, figure_paths: [] }), [item(['서시'])])).toBeNull();
  });

  it('이미지로 출제하는 지문은 건드리지 않는다', () => {
    expect(trimPassageToAskedWorks(
      passage({ render_mode: 'image', image_path: 'x.jpg' }), [item(['서시'])],
    )).toBeNull();
  });
});

describe('trimmableGroupCount', () => {
  it('뺄 수 있는 지문 묶음만 센다', () => {
    const other = passage({ id: 'p2' });
    expect(trimmableGroupCount([
      item(['서시']), item(['서시']),
      item(['서시', '광야'], { passage: other }),
      item([], { passage: null }),
    ])).toBe(1);
    expect(trimmableGroupCount([])).toBe(0);
  });
});
