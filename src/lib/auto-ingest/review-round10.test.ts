/** 코덱스 10R(0.9.119) 회귀 — 제목만 남은 작품 · 번호만 다르게 읽은 문항 · 빈칸째 붙여 넣은 머리글 */
import { expect, it } from 'vitest';
import type { ProblemDraft } from '@/lib/problem-ocr/merge';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { cleanBody } from './checks';
import { tidyContentEdit } from './content-edits';
import { applyDraftEdits, parseDraftEdits, type DraftEdit } from './draft-edits';
import { photoBase } from './owner-readings';
import type { OwnerBatch } from './owner-checks';
import { labelPair, missingCount, missingParts } from './photo-labels';
import { problemDiff, readingDiffWarnings } from './reading-diffs';
import { mergeEdit } from './review-edits';
import { passageNth } from './review-render';
import { sampleDraft } from './test-fixtures';
import { PHOTO_OCR_SCHEMA } from './transcribe';
import { DRAFT_LIMITS, type AutoIngestWarning } from './types';

const item = (number: number, o: Partial<OcrItem> = {}): OcrItem => ({
  kind: 'problem', ref: `Q${number}`, page: 3, box: null, passage_ref: null, number, label: null, works: [], html: '', continued: false, continues: false,
  question_type: '객관식', stem_html: '<p>화자가 푸른 바다를 바라보는 이유로 가장 적절한 것은?</p>', choices: ['고향이 그리워서', '마음을 달래려고'], answer: null, score: null, work_titles: [], area_path: [], unit_path: [], grammar_paths: [], figures: [], ...o,
} as unknown as OcrItem);
const batch = (pages: number[], ...items: OcrItem[]): OwnerBatch => ({ draft: { items, warnings: [] }, pages });
const twice = (...batches: OwnerBatch[]) => { let n = 0; return photoBase(batches, () => `id-${(n += 1)}`).warnings.filter((w) => w.code === 'problem_twice'); };

it('제목이나 지은이만 남은 작품은 빠진 것이다', () => {
  const head = '<p>(가) 바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.</p><p>(나)</p>';
  for (const rest of ['<h3>진달래꽃</h3>', '<p>김소월, 진달래꽃</p>', '<h3>어느 날 고궁을 나오면서</h3><p>김수영 (1965)</p>', '<p>어느 날 고궁을 나오면서</p><p>김수영, 『거대한 뿌리』(민음사, 1974) 수록 작품</p>', '<p>어느 날 고궁을 나오면서</p><p>출전: 김수영, 『거대한 뿌리』, 민음사, 1974.</p>', '<p>어느 날 고궁을 나오면서</p><p>김수영, 어느 날 고궁을 나오면서, 민음사, 1974.</p>']) expect(missingParts('[1~2] 다음 (가), (나)를 읽고', head + rest)).toEqual(['(나)']);
});

it('겹친 쪽의 같은 문항을 번호만 다르게 읽었으면 알린다 — 한 묶음이 둘 다 읽었거나 글이 다르면 조용하다', () => {
  const [w] = twice(batch([1, 2, 3], item(1)), batch([3, 4, 5], item(2)));
  expect(w?.message).toContain('1번과 글이 거의 같아요');
  expect(twice(batch([1, 2, 3], item(1), item(2)), batch([3, 4, 5], item(2)))).toEqual([]);
  expect(twice(batch([1, 2, 3], item(1)), batch([3, 4, 5], item(2, { stem_html: '<p>밑줄 친 낱말의 품사가 나머지와 다른 하나를 고르면?</p>' })))).toEqual([]);
});

it('짧은 단답형은 같은 자리일 때만 같은 문항으로 본다(11R)', () => {
  const short = (top: number) => ({ stem_html: '<p>㉠의 뜻을 쓰시오.</p>', choices: [], question_type: '주관식', box: { column: 1, top, bottom: top + 0.1 } }) as unknown as Partial<OcrItem>;
  expect(twice(batch([1, 2, 3], item(1, short(0.2))), batch([3, 4, 5], item(2, short(0.2))))).toHaveLength(1);
  expect(twice(batch([1, 2, 3], item(1, short(0.2))), batch([3, 4, 5], item(2, short(0.6))))).toEqual([]);
  expect(twice(batch([1, 2, 3], item(1, { ...short(0.2), box: null })), batch([3, 4, 5], item(2, short(0.6))))).toHaveLength(1);
  expect(twice(batch([1, 2, 3], item(1, short(0.2))), batch([3, 4, 5], item(2, { ...short(0.2), stem_html: '<p>㉡의 뜻을 쓰시오.</p>' })))).toHaveLength(1);
});

it('빈칸째 붙여 넣은 머리글은 보내기 전에 다듬는다', () => {
  const label = '가'.repeat(DRAFT_LIMITS.label);
  const edit = tidyContentEdit({ op: 'label', id: sampleDraft().passages[0].id, label: `  ${label}` });
  expect(edit).toMatchObject({ label });
  expect(parseDraftEdits([edit])).not.toBeNull();
});

it('표시가 다르면 어느 읽기에 무엇이 있었는지 적는다(13R)', () => {
  const d = sampleDraft();
  const draft = { ...d, problems: [{ ...d.problems[0], html: '<p>나는 <u>학교에</u> 갔다.</p>' }] };
  const q = (stem_html: string) => ({ stem_html, choices: [], question_type: '객관식' }) as unknown as ProblemDraft;
  const diff = problemDiff(q(draft.problems[0].html), q('<p>나는 학교에 갔다.</p>'), { freeStart: false, freeEnd: false });
  const [w] = readingDiffWarnings([{ ...diff, id: draft.problems[0].id }], draft);
  expect(w?.message).toContain("'학교에' (밑줄 ↔ 표시 없음)");
});

it('머리글이 말한 작품 수만큼 안 보이면 알린다(14R)', () => {
  const label = '[1~2] 다음 두 작품을 읽고';
  const long = '바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.';
  expect(missingCount(label, `<p>(가) ${long}</p>`, ['향수'])).toContain('두 작품');
  expect(missingCount(label, `<p>(가) ${long}</p><p>(나)</p><p>출전: 김소월, 「진달래꽃」.</p>`, ['향수', '진달래꽃'])).toContain('두 작품');
  for (const mark of ['(나)', '（나）', '㈏', '( 나 )']) expect(missingCount(label, `<p>(가) ${long}</p><p>${mark} 출전: 김소월, 「진달래꽃」.</p>`, ['향수', '진달래꽃'])).toContain('두 작품');
  expect(missingCount(label, `<p>(가) ${long}</p><p>출전: 김소월, 「진달래꽃」.</p>`, ['향수', '진달래꽃'])).toContain('두 작품');
  // 작품 표시가 하나도 없으면 출전 줄로 나눠 센다(19R)
  expect(missingCount(label, `<p>${long}</p><p>출전: 김소월, 「진달래꽃」.</p>`, ['향수', '진달래꽃'])).toContain('두 작품');
  expect(missingCount(label, `<p>${long}</p><p>- 정지용, 「향수」</p><p>${long}</p><p>- 김소월, 「진달래꽃」</p>`, ['향수', '진달래꽃'])).toBeNull();
  expect([missingCount(label, `<p>(가) ${long}</p><p>(나) ${long}</p>`, []), missingCount('[1~2] 다음 글을', '<p>산</p>', ['향수'])]).toEqual([null, null]);
});

it('밑줄 그은 빈칸과 ____ 는 같다(14R)', () => {
  const q = (stem_html: string) => ({ stem_html, choices: [], question_type: '객관식' }) as unknown as ProblemDraft;
  expect(problemDiff(q('<p>㉠: <u>&nbsp;&nbsp;</u>에 들어갈 말은?</p>'), q('<p>㉠: ____에 들어갈 말은?</p>'), { freeStart: false, freeEnd: false }).texts).toEqual([]);
});

it('부정 낱말의 네모는 강조가 아니다 — 밑줄만 강조로 본다(17R)', () => {
  const q = (stem_html: string) => ({ stem_html, choices: [], question_type: '객관식' }) as unknown as ProblemDraft;
  const n = (tag: string) => problemDiff(q('<p>‘없는 사람’에서 고른 말의 품사는?</p>'), q(`<p>‘<${tag}>없는</${tag}> 사람’에서 고른 말의 품사는?</p>`), { freeStart: false, freeEnd: false }).texts.length;
  expect(n('code')).toBe(1);
  const under = (a: string, b: string) => problemDiff(q(a), q(b), { freeStart: false, freeEnd: false }).texts.length;
  expect(under('<p>‘없는 것’에서 밑줄 친 말의 품사는?</p>', '<p>‘<u>없는</u> 것’에서 밑줄 친 말의 품사는?</p>')).toBe(1);
  expect(under('<p>다음 밑줄 친 ‘없는 것’의 문장 성분은?</p>', '<p>다음 밑줄 친 ‘<u>없는 것</u>’의 문장 성분은?</p>')).toBe(1);
  expect(under('<p>밑줄 친 말로 알맞지 않은 것은?</p>', '<p>밑줄 친 말로 알맞지 <u>않은</u> 것은?</p>')).toBe(0);
});

it('이름이 겹치는 지문에만 순번을 단다', () => {
  const p = sampleDraft().passages[0];
  const twin = { ...p, id: '00000000-0000-4000-8000-00000000000a' };
  expect([passageNth([p, twin], twin), passageNth([{ ...p, label: '1~2' }], { ...p, label: '1~2' })]).toEqual([2, null]);
});

it('긴 머리글은 달라지는 곳을 보인다(15R)', () => {
  const same = `[1~2] ${'표현을 그대로 인용하시오. '.repeat(12)}`;
  const [a, b] = labelPair(`${same}단, 열 자 이내`, `${same}단, 스무 자 이내`);
  expect([a.includes('열 자'), b.includes('스무 자'), a.length < 120]).toEqual([true, true, true]);
  expect(labelPair('1~2', '1~3')).toEqual(['1~2', '1~3']);
});

it('그림만 남은 발문은 알린다 — 지문은 그림만이어도 된다(18R)', () => {
  const codes = (kind: 'problem' | 'passage') => { const out: AutoIngestWarning[] = []; cleanBody('<figure data-figure="1"></figure>', 1, { kind, label: '1번' }, out); return out.map((w) => w.code); };
  expect([codes('problem'), codes('passage')]).toEqual([['stem_unread'], []]);
});

it('전사 요청이 머리글을 40자로 줄이라고 하지 않는다(18R)', () => {
  const schema = PHOTO_OCR_SCHEMA as { properties: { items: { items: { properties: { label: { maxLength: number } } } } } };
  expect(schema.properties.items.items.properties.label.maxLength).toBe(300);
});

it('표시도 출전도 없으면 제목 줄로 나눠 센다(20R)', () => {
  const label = '[1~2] 다음 두 작품을 읽고';
  const long = '바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.';
  const titles = ['향수', '진달래꽃'];
  for (const last of ['<h3>진달래꽃</h3>', '<p>진달래꽃</p>', '<p>「진달래꽃」 - 김소월</p>']) expect(missingCount(label, `<p>${long}</p>${last}`, titles)).toContain('두 작품');
  expect(missingCount(label, `<h3>향수</h3><h3>진달래꽃</h3><p>${long}</p>`, titles)).toContain('두 작품');
  // 첫 작품 앞의 안내문은 작품이 아니다(22R)
  expect(missingCount(label, `<p>다음 두 작품을 읽고 화자의 상황과 정서를 바탕으로 각 물음에 가장 적절한 답을 고르시오.</p><h3>향수</h3><p>${long}</p>`, titles)).toContain('두 작품');
  expect(missingCount(label, `<p>다음 두 작품을 읽고 화자의 상황과 정서를 고려하여 제시된 조건에 맞게 답을 쓸 것.</p><h3>향수</h3><p>${long}</p>`, titles)).toContain('두 작품');
  expect(missingCount(label, `<p>다음 두 작품을 읽고 화자의 상황과 정서를 고려하여<br>제시된 조건에 맞게 답을 쓸 것.</p><h3>향수</h3><p>${long}</p>`, titles)).toContain('두 작품');
  expect(missingCount(label, `<p>다음 두 작품을 읽고 화자의 상황과 정서를 고려하여<br>제시된 조건에 맞게 답을 쓸 것.</p><p>정지용, 「향수」</p><p>${long}</p>`, titles)).toContain('두 작품');
  // 둘째 작품이 제목까지 통째로 빠졌다(21R)
  expect(missingCount(label, `<h3>향수</h3><p>${long}</p>`, titles)).toContain('두 작품');
  for (const body of [
    `<h3>향수</h3><p>${long}</p><h3>진달래꽃</h3><p>${long}</p>`, `<p>향수</p><p>정지용</p><p>${long}</p><p>진달래꽃</p><p>${long}</p>`,
    `<p>${long}</p><p>향수</p><p>${long}</p><p>진달래꽃</p>`, 
  ]) expect(missingCount(label, body, titles)).toBeNull();
});

it('취소선이 있고 없음도 알린다(22R)', () => {
  const q = (stem_html: string) => ({ stem_html, choices: [], question_type: '객관식' }) as unknown as ProblemDraft;
  const diff = problemDiff(q('<p>취소선이 그어진 낱말은? 떡볶이를 먹엇다.</p>'), q('<p>취소선이 그어진 낱말은? 떡볶이를 <s>먹엇다</s>.</p>'), { freeStart: false, freeEnd: false });
  expect(diff.texts.map((t) => t.kind)).toEqual(['mark']);
});

it('상자에서 빠진 조건 한 줄을 알린다 — 상자를 안 쓴 읽기는 표기 차이다(23R)', () => {
  const q = (stem_html: string) => ({ stem_html, choices: [], question_type: '객관식' }) as unknown as ProblemDraft;
  const [one, two] = ['<p>주어와 서술어가 호응할 것.</p>', '<p>피동 표현을 한 번만 쓸 것.</p>'];
  const box = (inside: string) => `<blockquote data-box="보기">${inside}</blockquote>`;
  const notes = (a: string, b: string) => problemDiff(q(a), q(b), { freeStart: false, freeEnd: false }).notes.length;
  expect(notes(box(one) + two, box(one + two))).toBe(1);
  expect([notes(box(one + two), box(one + two)), notes(`<p>〈보기〉</p>${one}${two}`, box(one + two))]).toEqual([0, 0]);
});

it('비워진 정답은 앞 고침을 되돌려도 되살아나지 않는다(23R)', () => {
  const d = sampleDraft();
  const choices = ['가 나 다 라', '마 바 사 아', '화자는 현실을 긍정적으로 본다.', '자 차 카 타', '파 하 거 너'];
  const saved = { ...d, problems: d.problems.map((q, i) => (i === 0 ? { ...q, type: '객관식' as const, choices, answer: '3', answerSource: '맞은 문항의 고른 번호' as const } : q)) };
  const id = saved.problems[0].id;
  const applied = (edits: DraftEdit[]) => { const r = applyDraftEdits(saved, edits); if (!r.ok) throw new Error('거절됨'); return r.draft; };
  const run = (steps: DraftEdit[]) => steps.reduce((edits, e) => mergeEdit(edits, e, applied(edits)), [] as DraftEdit[]);
  const answerOf = (steps: DraftEdit[]) => applied(run(steps)).problems.find((q) => q.id === id)?.answer;
  const third = choices.map((c, i) => (i === 2 ? '화자는 현실을 부정적으로 본다.' : c));
  const set = (list: string[]): DraftEdit => ({ op: 'choices', problemId: id, choices: list });
  expect(answerOf([set(third), set(third.map((c, i) => (i === 3 ? '자 차 카 파' : c))), set(third)])).toBeNull();
  const free = Math.max(...saved.problems.map((q) => q.number)) + 1;
  const number = (n: number): DraftEdit => ({ op: 'number', problemId: id, number: n });
  expect(answerOf([number(free), number(saved.problems[0].number)])).toBeNull();
  expect(answerOf([number(free), { op: 'answer', problemId: id, answer: '2' }, number(free + 1)])).toBe('2');
});

it('이어진 글자의 표시가 엇갈리면 따로 적는다(25R)', () => {
  const q = (stem_html: string) => ({ stem_html, choices: [], question_type: '객관식' }) as unknown as ProblemDraft;
  const diff = problemDiff(q('<p>다음 <u>㉠</u><code>㉡</code>의 뜻</p>'), q('<p>다음 <code>㉠</code><u>㉡</u>의 뜻</p>'), { freeStart: false, freeEnd: false });
  expect(diff.texts.map((t) => t.marks)).toEqual([[1, 8], [8, 1]]);
});

it('안내문 비슷하게 시작하는 작품의 글은 버리지 않는다', () => {
  const body = '<p>(가) 먼 산을 바라보고 섰노라면 푸른 바람이 불어온다. 꽃이 피고 새가 운다.</p><p>(나) 다음 날 아침 그를 보고 나는 말없이 고개를 돌렸다. 눈이 내리고 있었다.</p>';
  expect(missingParts('[1~2] 다음 (가), (나)를 읽고', body)).toEqual([]);
  expect(missingCount('[1~2] 다음 두 작품을 읽고', body, [])).toBeNull();
});

it('줄표로 시작하는 후렴은 출전이 아니다(26R)', () => {
  const long = '넓은 벌 동쪽 끝으로 옛이야기 지줄대는 실개천이 휘돌아 나가고 얼룩백이 황소가 해설피 우는 곳';
  const poem = `<p>${long}</p><p>— 그곳이 차마 꿈엔들 잊힐 리야.</p><p>${long}</p>`;
  expect(missingCount('[1~2] 다음 두 작품을 읽고', poem, [])).toContain('두 작품');
  expect(missingCount('[1~2] 다음 두 작품을 읽고', `<p>${long}</p><p>— 어머니, 어머니</p><p>${long}</p>`, [])).toContain('두 작품');
  for (const source of ['- 정지용, 「향수」 -', '- 정지용 -', '-정일록, <소음 공해, 참으면 병이 된다고?>', '— 김소월, 진달래꽃']) {
    expect(missingCount('[1~2] 다음 두 작품을 읽고', `<p>${long}</p><p>${source.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p><p>${long}</p>`, ['진달래꽃'])).toBeNull();
  }
});

it('출전 뒤의 낱말 풀이는 둘째 작품이 아니다(28R)', () => {
  const long = '넓은 벌 동쪽 끝으로 옛이야기 지줄대는 실개천이 휘돌아 나가고 얼룩백이 황소가 해설피 우는 곳';
  expect(missingCount('[1~2] 다음 두 작품을 읽고', `<p>${long}</p><p>- 정지용, 「향수」</p><p>※ 질화로는 진흙으로 빚어 만든 화로를 이르는 말로 예전에는 방 안에 두고 불씨를 보존하는 데 썼다.</p>`, ['향수'])).toContain('두 작품');
  for (const mark of ['* ', '＊', '1) ', '※ ']) {
    const note = `<p>${mark}질화로: 진흙으로 빚어 만든 화로를 이르는 말로, 예전에는 방 안에 두고 불씨를 보존하는 데 썼다.</p>`;
    expect(missingCount('[1~2] 다음 두 작품을 읽고', `<p>${long}</p><p>- 정지용, 「향수」</p>${note}`, ['향수'])).toContain('두 작품');
  }
});

it('숫자로 적은 작품 수도 센다(29R)', () => {
  const long = '넓은 벌 동쪽 끝으로 옛이야기 지줄대는 실개천이 휘돌아 나가고 얼룩백이 황소가 해설피 우는 곳';
  for (const head of ['2편의 시를', '２편의 시를', '2개의 작품을', '두 편의 시를', '두 수의 시조를', '시조 2수를']) {
    expect(missingCount(`[1~2] 다음 ${head} 읽고`, `<p>${long}</p><p>- 정지용, 「향수」</p>`, ['향수'])).toContain('두 작품');
  }
  expect(missingCount('[1~2] 모두 수필이다. 읽고', `<p>${long}</p>`, [])).toBeNull();
  expect(missingCount('[12~13] 시를 읽고', `<p>${long}</p>`, [])).toBeNull();
});
