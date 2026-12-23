import { describe, expect, it } from 'vitest';
import { draftErrorPart, duplicateWorkPassage, parseDraft, splitWorkPassage } from './draft-schema';
import { SAMPLE_IDENTITY, sampleDraft } from './test-fixtures';

/** 견본을 고친 사본 */
function edited(edit: (d: Record<string, unknown> & ReturnType<typeof sampleDraft>) => void): unknown {
  const d = structuredClone(sampleDraft()) as Record<string, unknown> & ReturnType<typeof sampleDraft>;
  edit(d);
  return d;
}

describe('parseDraft', () => {
  it('견본 초안은 통과한다(정체 대조 포함)', () => {
    const r = parseDraft(sampleDraft(), SAMPLE_IDENTITY);
    expect(r.ok).toBe(true);
  });

  it('배점은 소수 둘째 자리까지(코덱스 24R)', () => {
    expect(draftErrorPart(edited((d) => { d.problems[0].points = 4.25; }))).toBeNull();
    expect(draftErrorPart(edited((d) => { d.problems[0].points = 4.125; }))).not.toBeNull();
  });

  it('sql/145 검증 DO 와 같은 코드를 낸다', () => {
    expect(draftErrorPart(edited((d) => { d.problems = []; }))).toBe('problems');
    expect(draftErrorPart(edited((d) => { d.source.school = '다른학교'; }), SAMPLE_IDENTITY)).toBe('source');
    expect(draftErrorPart(edited((d) => { d.problems[0].passageKey = 'zz'; }))).toBe('passage_ref');
    expect(draftErrorPart(edited((d) => {
      d.problems.push({ ...d.problems[0], id: '00000000-0000-4000-8000-000000000004' });
    }))).toBe('numbers');
    expect(draftErrorPart(edited((d) => { d.extra = 1; }))).toBe('shape');
    // 코덱스 12R: 서답형 구역 표시는 선택 칸 — 참/거짓만, 자리는 구역으로 가른다.
    expect(draftErrorPart(edited((d) => {
      d.problems.push({ ...d.problems[0], id: '00000000-0000-4000-8000-000000000004', type: '주관식', choices: [], answer: '답', answerSource: '고쳐 적은 답', essaySection: true });
    }))).toBeNull();
    expect(draftErrorPart(edited((d) => {
      d.problems.push({ ...d.problems[0], id: '00000000-0000-4000-8000-000000000004', type: '서술형', choices: [], answer: null, answerSource: '비움' });
      d.problems.push({ ...d.problems[0], id: '00000000-0000-4000-8000-000000000005', type: '주관식', choices: [], answer: '답', answerSource: '고쳐 적은 답', essaySection: true });
    }))).toBe('numbers');
    expect(draftErrorPart(edited((d) => { Object.assign(d.problems[0], { essaySection: 'yes' }); }))).toBe('problems');
    expect(draftErrorPart(edited((d) => { d.problems[0].answer = '6'; }))).toBe('problems');
    expect(draftErrorPart(edited((d) => { d.problems[0].answer = null; }))).toBe('problems');
  });

  it('모르는 열쇠·빠진 null 칸을 거절한다', () => {
    expect(draftErrorPart(edited((d) => { Object.assign(d.passages[0], { title: 'x' }); }))).toBe('passages');
    expect(draftErrorPart(edited((d) => { delete (d.source as Partial<typeof d.source>).subject; }))).toBe('source');
    expect(draftErrorPart(edited((d) => { delete (d.problems[0] as Partial<(typeof d.problems)[0]>).points; }))).toBe('problems');
  });

  it('차례대로 본다 — version · pages · warnings · ids · passage_keys', () => {
    expect(draftErrorPart(edited((d) => { Object.assign(d, { version: 2 }); }))).toBe('version');
    expect(draftErrorPart(edited((d) => { d.pages[0].n = 2; }))).toBe('pages');
    expect(draftErrorPart(edited((d) => { d.pages = []; }))).toBe('pages');
    expect(draftErrorPart(edited((d) => { d.warnings[0].level = 'error' as 'warn'; }))).toBe('warnings');
    expect(draftErrorPart(edited((d) => { d.problems[0].id = d.passages[0].id; }))).toBe('ids');
    expect(draftErrorPart(edited((d) => { d.passages.push({ ...d.passages[0], id: '00000000-0000-4000-8000-000000000009' }); })))
      .toBe('passage_keys');
  });

  it('한 지문에 같은 작품명 둘은 work_dupes — work_titles 보다 먼저(코덱스 3R)', () => {
    const dup = edited((d) => { d.passages[0].works.push({ label: '', title: '동백꽃', author: '' }); });
    expect(draftErrorPart(dup)).toBe('work_dupes');
    expect(duplicateWorkPassage(dup as ReturnType<typeof sampleDraft>)).toBe(sampleDraft().passages[0].id);
    const two = edited((d) => { d.passages[0].works.push({ label: '', title: '봄봄', author: '' }); });
    expect(draftErrorPart(two)).toBeNull();
    expect(duplicateWorkPassage(two as ReturnType<typeof sampleDraft>)).toBeNull();
  });

  it('띄어쓰기·한자 괄호만 다른 작품명도 work_dupes — 은행 열쇠로 견준다(코덱스 4R, 정본은 SQL)', () => {
    const spaced = edited((d) => { d.passages[0].works.push({ label: '', title: '동백 꽃', author: '' }); });
    expect(draftErrorPart(spaced)).toBe('work_dupes');
    expect(duplicateWorkPassage(spaced as ReturnType<typeof sampleDraft>)).toBe(sampleDraft().passages[0].id);
    const hanja = edited((d) => { d.passages[0].works.push({ label: '', title: '동백꽃(冬柏)', author: '' }); });
    expect(draftErrorPart(hanja)).toBe('work_dupes');
  });

  it('은행이 둘로 나누는 작품명(· • ・ 이음)은 work_split — work_dupes 보다 먼저, 서버가 맞추는 검사에선 건너뛴다(코덱스 5R)', () => {
    for (const sep of [' · ', '•', ' ・ ']) {
      const joined = edited((d) => { d.passages[0].works[0].title = `동백꽃${sep}봄봄`; d.problems[0].workTitles = [`동백꽃${sep}봄봄`]; });
      expect(draftErrorPart(joined)).toBe('work_split');
      expect(splitWorkPassage(joined as ReturnType<typeof sampleDraft>)).toBe(sampleDraft().passages[0].id);
      expect(draftErrorPart(joined, undefined, { serverFixesWorks: true })).toBeNull();
    }
    expect(splitWorkPassage(sampleDraft())).toBeNull();
  });

  it('구분자가 하나라도 든 작품명은 갈린 수와 상관없이 work_split — "동백꽃 ·" · "•봄봄"(코덱스 6R)', () => {
    for (const title of ['동백꽃 ·', '•봄봄', '・']) {
      const trailing = edited((d) => { d.passages[0].works[0].title = title; d.problems[0].workTitles = [title]; });
      expect(draftErrorPart(trailing)).toBe('work_split');
      expect(splitWorkPassage(trailing as ReturnType<typeof sampleDraft>)).toBe(sampleDraft().passages[0].id);
    }
  });

  it('작품 수 상한 — 엄격 검사는 8편, 서버가 맞추는 초안은 전사 후보 16편까지(코덱스 6R)', () => {
    const many = (n: number) => edited((d) => {
      d.passages[0].works = Array.from({ length: n }, (_, i) => ({ label: '', title: `작품${i + 1}`, author: '' }));
      d.problems[0].workTitles = d.passages[0].works.map((w) => w.title);
    });
    expect(draftErrorPart(many(8))).toBeNull();
    expect(draftErrorPart(many(9))).toBe('passages');
    expect(draftErrorPart(many(16), undefined, { serverFixesWorks: true })).toBeNull();
    expect(draftErrorPart(many(17), undefined, { serverFixesWorks: true })).toBe('passages');
  });

  it('문항 규칙 — 정답 비움과 근거 짝 · 객관식 선지 수 · 서술형 선지 없음', () => {
    const blank = edited((d) => { d.problems[0].answer = null; d.problems[0].answerSource = '비움'; });
    expect(draftErrorPart(blank)).toBeNull();
    expect(draftErrorPart(edited((d) => { d.problems[0].choices = ['가']; }))).toBe('problems');
    expect(draftErrorPart(edited((d) => { d.problems[0].answer = '4or5'; }))).toBeNull();
    expect(draftErrorPart(edited((d) => { d.problems[0].answer = '1,3'; }))).toBeNull();
    const essay = edited((d) => { d.problems[0].type = '서술형'; d.problems[0].answer = '자유'; });
    expect(draftErrorPart(essay)).toBe('problems');
    expect(draftErrorPart(edited((d) => { d.problems[0].type = '서술형'; d.problems[0].choices = []; d.problems[0].answer = '자유'; })))
      .toBeNull();
  });

  it('그림 자리는 쪽 안·0~1 비율·크기 하한', () => {
    expect(draftErrorPart(edited((d) => { d.problems[0].figures[0].page = 2; }))).toBe('problems');
    expect(draftErrorPart(edited((d) => { d.problems[0].figures[0].w = 0; }))).toBe('problems');
    expect(draftErrorPart(edited((d) => { d.problems[0].figures[0].x = 1.2; }))).toBe('problems');
  });

  it('글자 수는 코드 포인트로 센다(SQL char_length 와 같게)', () => {
    expect(draftErrorPart(edited((d) => { d.passages[0].works[0].label = '😀'.repeat(10); }))).toBeNull();
    expect(draftErrorPart(edited((d) => { d.passages[0].works[0].label = '😀'.repeat(11); }))).toBe('passages');
  });

  it('경고 target 은 선택이고 있으면 엄격하다', () => {
    expect(draftErrorPart(edited((d) => { delete d.warnings[0].target; }))).toBeNull();
    expect(draftErrorPart(edited((d) => { Object.assign(d.warnings[0], { target: null }); }))).toBe('warnings');
    expect(draftErrorPart(edited((d) => { Object.assign(d.warnings[0].target ?? {}, { page: 3 }); }))).toBe('warnings');
  });

  it('정체가 다르면 source', () => {
    expect(draftErrorPart(sampleDraft(), { ...SAMPLE_IDENTITY, semester: 2 })).toBe('source');
    expect(parseDraft(null)).toEqual({ ok: false, part: 'shape' });
  });
});
