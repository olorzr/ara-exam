import { describe, it, expect } from 'vitest';
import { callsForMoreWorks, citesDroppedTitle, quotesDroppedText } from './trim-titles';
import type { PaperItemSnapshot } from '@/types/problem-bank';

function item(choices: string[]): PaperItemSnapshot {
  return {
    number: 1, question_type: '객관식', stem_html: '<p>윗글에 대한 설명으로 적절한 것은?</p>', choices, answer: '1',
    score: null, explanation_html: '', area_path: [], work_title: '', work_titles: [], render_mode: 'text',
    image_path: '', figure_paths: [], passage: null,
    source: { source_type: '내신기출', title: '', school_name: '', year: '', grade: '', exam_type: '', publisher: '' },
  };
}

const kept = () => {
  const host = document.createElement('div');
  host.innerHTML = '<blockquote data-box="가"><p>본문</p></blockquote>';
  return host;
};

describe('빼려는 작품을 제목으로 부르는가', () => {
  it('제목과 선지 글에 같은 접기를 쓴다 — 한자 괄호·줄표·폭 없는 글자(코덱스 r60)', () => {
    const cites = (title: string, choice: string) => citesDroppedTitle([item([`<p>${choice}</p>`])], [title], kept());
    expect(cites('청산(靑山) 별곡', '(가)는 「청산(靑山) 별곡」과 달리')).toBe(true);
    expect(cites('청산별곡', '(가)는 「청산(靑山) 별곡」과 달리')).toBe(true);
    expect(cites('지상의 방 한 칸 - 박영한 님의 제(題)를 빌려', '「지상의 방 한칸 – 박영한 님의 제를 빌려」')).toBe(true);
    expect(cites('광야', '「광​야」의 화자')).toBe(true);
  });

  it('다른 제목이면 아니다', () => {
    expect(citesDroppedTitle([item(['<p>「서시」의 화자</p>'])], ['광야'], kept())).toBe(false);
  });

  it('한 글자 제목은 낫표·따옴표로 부를 때만 견준다(코덱스 r61)', () => {
    const cites = (choice: string) => citesDroppedTitle([item([`<p>${choice}</p>`])], ['길'], kept());
    expect(cites('(가)는 「길」의 화자와 달리')).toBe(true);
    expect(cites("(가)는 '길'과 달리")).toBe(true);
    expect(cites('(가)는 『 길 』과 달리')).toBe(true);
    expect(cites('화자는 길을 걸으며 슬퍼한다')).toBe(false);
    expect(cites('「길가의 꽃」을 보며')).toBe(false);
  });

  it('바깥 인용 안의 다른 종류 인용도 따로 짝짓는다(코덱스 r62)', () => {
    const cites = (choice: string) => citesDroppedTitle([item([`<p>${choice}</p>`])], ['길'], kept());
    expect(cites('“앞서 읽은 ‘길’의 화자와 비교하자”')).toBe(true);
    expect(cites('「앞서 읽은 〈길〉과 견주면」')).toBe(true);
    expect(cites('“길을 걷는 ‘나’의 마음”')).toBe(false);
  });

  it('꺾쇠로 부른 한 글자 제목도 본다 — `&lt;길&gt;`·전각·반각 낫표(코덱스 r68)', () => {
    const cites = (choice: string) => citesDroppedTitle([item([`<p>${choice}</p>`])], ['길'], kept());
    expect(cites('(가)는 &lt;길&gt;의 화자와 달리')).toBe(true);
    expect(cites('(가)는 ＜길＞의 화자와 달리')).toBe(true);
    expect(cites('(가)는 ＇길＇의 화자와 달리')).toBe(true);
    // 전각 안의 반각, 전각·반각이 섞인 한 쌍(코덱스 r131)
    expect(cites('＂화자가 "길"에서 느낀 정서＂')).toBe(true);
    expect(cites('(가)는 ＂길"의 화자와 달리')).toBe(true);
    expect(cites('(가)는 ｢길｣의 화자와 달리')).toBe(true);
    expect(cites('a &lt; 길 아닌 글 &gt; b')).toBe(false);
  });

  it('저장 제목의 바깥 기호도 같은 짝 목록으로 걷는다(코덱스 r69)', () => {
    const cites = (title: string, choice: string) => citesDroppedTitle([item([`<p>${choice}</p>`])], [title], kept());
    expect(cites('｢광야｣', '(가)는 「광야」와 달리')).toBe(true);
    expect(cites('⟨광야⟩', '(가)는 광야의 화자와 달리')).toBe(true);
    expect(cites('＜길＞', '(가)는 「길」의 화자와 달리')).toBe(true);
    expect(cites('⟨길⟩', '(가)는 ⟨길⟩의 화자와 달리')).toBe(true);
  });

  it('상자 밖 문단이 제목을 불러도 본다(코덱스 r63)', () => {
    const host = kept();
    host.insertAdjacentHTML('beforeend', '<p>앞서 본 「광야」와 견주어 보자.</p>');
    expect(citesDroppedTitle([item(['<p>윗글의 화자는?</p>'])], ['광야'], host)).toBe(true);
  });

  it('남기는 등록 밖 구역(학생 감상문)이 제목을 불러도 본다(코덱스 r64)', () => {
    const host = kept();
    host.insertAdjacentHTML('beforeend', '<blockquote data-box="다"><p>「광야」의 화자와 비교해 보자.</p></blockquote>');
    expect(citesDroppedTitle([item(['<p>(다)의 감상을 평가한 것은?</p>'])], ['광야'], host)).toBe(true);
  });
});

describe('빼려는 작품에만 있는 구절을 인용하는가(코덱스 r122)', () => {
  const box = (html: string) => {
    const el = document.createElement('blockquote');
    el.setAttribute('data-box', '나');
    el.innerHTML = html;
    return el;
  };
  const dropped = box('<p>산에는 꽃 피네</p><p>꽃은 다시 피어난다</p><p>푸른 하늘</p>');
  const quotes = (choice: string, extra = '') => {
    const host = document.createElement('div');
    host.innerHTML = `<blockquote data-box="가"><p>죽는 날까지 푸른 하늘을</p></blockquote>${extra}`;
    return quotesDroppedText([item([choice])], [dropped], [host.firstElementChild as Element], host);
  };
  it('발문·선지가 그 구절을 따옴표로 부르면 참', () => {
    expect(quotes('‘꽃은 다시 피어난다’의 의미로 적절하다')).toBe(true);
    expect(quotes('“<u>꽃은 다시</u> 피어난다”에서')).toBe(true);
    expect(quotes('‘산에는 … 피어난다’에서')).toBe(true);
    expect(quotes('＂꽃은 다시 피어난다＂에서')).toBe(true);
    expect(quotes('＂화자가 "꽃은 다시 피어난다"라고 한 까닭＂')).toBe(true);
    expect(quotes('‘산에는 꽃 피네 / 꽃은 다시’에서')).toBe(true);
  });
  it('남기는 〈보기〉·상자 밖 글이 인용해도 본다', () => {
    expect(quotes('적절하다', '<blockquote data-box="보기"><p>‘꽃은 다시 피어난다’는 순환을 뜻한다.</p></blockquote>')).toBe(true);
    expect(quotes('적절하다', '<p>‘꽃은 다시 피어난다’와 견주자.</p>')).toBe(true);
    // 같은 모양 따옴표가 겹쳐도 안쪽을 본다(코덱스 r132)
    for (const [o, i] of [['＂', '"'], ['"', '"'], ['＇', "'"]]) {
      const nested = `${o}화자가 ${i}꽃은 다시 피어난다${i}라고 한 까닭${o}`;
      expect(quotes('적절하다', `<blockquote data-box="보기"><p>${nested}</p></blockquote>`), nested).toBe(true);
      expect(quotes('적절하다', `<p>${nested}</p>`), nested).toBe(true);
    }
  });
  it('줄을 넘는 인용도 본다(코덱스 r123)', () => {
    expect(quotes('적절하다', '<blockquote data-box="보기"><p>‘산에는 꽃 피네<br>꽃은 다시 피어난다’는 순환이다.</p></blockquote>')).toBe(true);
    expect(quotes('적절하다', '<p>‘산에는 꽃 피네</p><p>꽃은 다시 피어난다’와 견주자.</p>')).toBe(true);
    expect(quotes('‘산에는 꽃 피네\n꽃은 다시 피어난다’에서')).toBe(true);
    expect(quotes('적절하다', '<p>6" 화면</p><p>"꽃은 다시 피어난다"와 견주자.</p>')).toBe(true);
  });
  it('문장부호·본문에 박힌 표시가 달라도 같은 구절이다(코덱스 r124)', () => {
    const prose = box('<p>산에는 꽃이 핀다.</p><p>봄이, ㉠<u>다시</u> 온다.</p>');
    const host = document.createElement('div');
    host.innerHTML = '<blockquote data-box="가"><p>본문</p></blockquote><blockquote data-box="보기"><p>“산에는 꽃이 핀다.<br>봄이 다시 온다.”</p></blockquote>';
    expect(quotesDroppedText([item(['적절하다'])], [prose], [host.firstElementChild as Element], host)).toBe(true);
    // 전각 글자도 같은 글자로(코덱스 r126)
    expect(quotesDroppedText([item(['‘Ａ 씨가 돌아왔다’'])], [box('<p>Ａ 씨가 돌아왔다</p>')], [], document.createElement('div'))).toBe(true);
  });
  it('남기는 작품은 제 본문에 똑같은 구절이 있을 때만 출처다(코덱스 r125)', () => {
    const cites = (keptHtml: string, choice: string) => {
      const host = document.createElement('div');
      host.innerHTML = `<blockquote data-box="가">${keptHtml}</blockquote>`;
      const na = box('<p>밤이 깊어</p><p>바람이 분다</p><p>가자, 멀리 가자</p>');
      return quotesDroppedText([item([choice])], [na], [host.firstElementChild as Element], host);
    };
    // 남기는 작품 안의 〈보기〉가 인용한 것은 그 작품의 본문이 아니다
    expect(cites('<p>본문</p><blockquote data-box="보기"><p>‘바람이 분다’는 시련이다.</p></blockquote>', '적절하다')).toBe(true);
    // 이어진 두 행은 조각이 따로 있는 것과 다르다
    expect(cites('<p>밤이 깊어</p><p>달이 뜨고</p><p>바람이 분다</p>', '‘밤이 깊어 / 바람이 분다’')).toBe(true);
    // 생략과 행 가름이 섞여도 생략 사이의 이어진 행을 본다(코덱스 r126)
    expect(cites('<p>밤이 깊어</p><p>달이 뜨고</p><p>바람이 분다</p><p>멀리 가자</p>', '‘밤이 깊어 / 바람이 분다 … 멀리 가자’')).toBe(true);
    expect(cites('<p>밤이 깊어</p><p>달이 뜨고</p><p>바람이 분다</p>', '‘밤이 깊어 (중략) 바람이 분다’')).toBe(false);
    for (const gap of ['( 중략 )', '（중략）', '．．．', '～', '‥‥']) {
      expect(cites('<p>밤이 깊어</p><p>달이 뜨고</p><p>바람이 분다</p><p>멀리 가자</p>', `‘밤이 깊어 ／ 바람이 분다 ${gap} 멀리 가자’`), gap).toBe(true);
    }
    // 이름 없는 상자도 본문이 아니다
    expect(cites('<p>본문</p><blockquote><p>〈보기〉</p><p>‘바람이 분다’는 시련이다.</p></blockquote>', '적절하다')).toBe(true);
    // 겹친 인용은 바깥 구절도 본다(코덱스 r133)
    for (const nested of ['＂바람이 "분"다＂', '"바람이 "분"다"', '‘바람이 ‘분’다’']) {
      expect(cites('<p>바람이</p><p>다</p>', `${nested}에서`), nested).toBe(true);
    }
    expect(cites('<p>바람이 분다</p>', '‘바람이 분다’ … ‘달이 뜨고’')).toBe(false);
    expect(cites('<p>가자! 멀리 가자</p>', '‘가자, 멀리 가자’에서 쉼표의 효과')).toBe(true);
    expect(cites('<p>가자, 멀리 가자</p>', '‘가자, 멀리 가자’에서 쉼표의 효과')).toBe(false);
  });
  it('남기는 작품에도 있는 구절·어디에도 없는 구절·한 글자는 아니다', () => {
    expect(quotes('‘푸른 하늘’은 이상을 뜻한다')).toBe(false);
    expect(quotes('‘죽는 날까지’는 다짐이다')).toBe(false);
    expect(quotes('‘꽃’은 소재이다')).toBe(false);
    expect(quotes('꽃은 다시 피어난다는 뜻이다')).toBe(false);
  });
});

describe('작품 수로 여러 작품을 부르는가(코덱스 r139)', () => {
  const calls = (stem: string, asked = 1, all = 3) => callsForMoreWorks({ ...item([]), stem_html: `<p>${stem}</p>` }, asked, all);

  it('태그보다 많은 작품을 세면 참이다', () => {
    ['두 작품의 공통점으로 가장 적절한 것은?', '두 편의 시를 비교한 것은?', '두 <strong>시</strong>를 감상한 것은?', '세 글에 대한 설명은?', '각 작품의 화자는?', '２편의 소설에서']
      .forEach((stem) => expect(calls(stem), stem).toBe(true));
    expect(callsForMoreWorks(item(['<p>두 작품 모두 자연을 예찬한다.</p>']), 1, 2)).toBe(true);
    expect(calls('세 작품의 공통점은?', 2)).toBe(true);
  });

  it('`각`·`모든` 은 지문의 작품 전부이고, 줄바꿈 뒤의 말도 읽는다(코덱스 r140)', () => {
    expect(calls('각 작품의 화자는?', 2, 3)).toBe(true);
    expect(calls('모든 작품의 화자는?', 2, 3)).toBe(true);
    expect(calls('각 작품의 화자는?', 2, 2)).toBe(false);
    expect(calls('윗글을 바탕으로<br>두 작품의 공통점은?')).toBe(true);
    expect(calls('이 두 작품의 공통점은?')).toBe(true);
    expect(calls('(가)를 읽고 두&nbsp;작품을 비교한 것은?')).toBe(true);
    expect(calls('윗글을 바탕으로</p><p><strong>두</strong> 작품의 공통점은?')).toBe(true);
  });

  it('태그가 넉넉하거나 작품을 세는 말이 아니면 거짓이다', () => {
    expect(calls('두 작품의 공통점은?', 2)).toBe(false);
    ['이 작품의 화자는?', '모두 작품 밖의 서술자이다', '첫머리는 세 글자이다', '두 시간 뒤의 장면', '두 편지를 주고받는다', '생각 시의 화자']
      .forEach((stem) => expect(calls(stem), stem).toBe(false));
  });
});
