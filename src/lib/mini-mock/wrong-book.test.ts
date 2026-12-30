import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPaperBlocks } from '@/lib/problem-paper/blocks';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import {
  WRONG_BOOK_ROUNDS, batchesOf, parseWrongBook, wrongBookLabel, wrongBookVolume, wrongCountOf, type WrongBook,
} from './wrong-book';

/** 미니 모의고사 오답 모음집 — 틀린 번호와 문항 짝, 차례, 빠진 문항 막기 (sql/152) */

function snapshot(no: number, passageId = 'p1'): PaperItemSnapshot {
  return {
    number: no + 20, question_type: '객관식', stem_html: `<p>${no}번 발문</p>`, choices: ['가', '나', '다', '라', '마'],
    answer: '3', score: 2, explanation_html: '', area_path: [], work_title: '', render_mode: 'text', image_path: '', figure_paths: [],
    passage: {
      id: passageId, label: '', title: '', author: '', html: '<p>지문</p>', render_mode: 'text', image_path: '', figure_paths: [],
    } as unknown as PaperItemSnapshot['passage'],
    source: { source_type: '모의고사', title: '', school_name: '', year: '2024', grade: '고1', exam_type: '6월', publisher: '교육청' },
  };
}

const item = (round: number, no: number, passageId?: string) => ({ round, grade: '중2', no, problemId: `q${round}-${no}` as string | null, snapshot: snapshot(no, passageId) });

function raw() {
  return {
    year: 2027, from: 1,
    blocks: [{ year: 2027, from: 1, rounds: 2, results: 3 }],
    papers: [{ round: 1, grade: '중2', paperId: 'x1', total: 10 }, { round: 2, grade: '중2', paperId: 'x2', total: 10 }],
    students: [
      { id: 's1', name: '가나다', grade: '중2', classNames: ['토13:00'],
        rounds: [{ round: 2, grade: '중2', wrong: [4] }, { round: 1, grade: '중2', wrong: [7, 2, 3] }] },
      { id: 's2', name: '라마바', grade: '중2', classNames: [], rounds: [{ round: 1, grade: '중2', wrong: [] }, { round: 2, grade: '중2', wrong: null }] },
    ],
    items: [item(1, 2), item(1, 3), item(1, 7, 'p2'), item(2, 4, 'p3')],
  };
}
const parsed = (): WrongBook => {
  const book = parseWrongBook(raw());
  if (!book) throw new Error('못 읽음');
  return book;
};

describe('parseWrongBook', () => {
  it('응답을 읽고 번호 없는 성적은 다 맞음과 가른다', () => {
    const book = parsed();
    expect(book.students[1].rounds.map((r) => r.wrong)).toEqual([[], null]);
    expect(book.students.map((s) => wrongCountOf(book, s))).toEqual([4, 0]);
  });

  it('틀린 번호의 문항이 하나라도 없으면 통째로 거절한다 — 빠진 책을 인쇄하지 않는다', () => {
    const body = raw();
    body.items = body.items.slice(1);
    expect(parseWrongBook(body)).toBeNull();
  });

  it('그릴 수 없는 문항·틀린 모양은 거절한다', () => {
    const broken = raw();
    (broken.items[0].snapshot as unknown as { choices: unknown }).choices = [null];
    expect(parseWrongBook(broken)).toBeNull();
    expect(parseWrongBook({ ...raw(), students: 'x' })).toBeNull();
    expect(parseWrongBook({ ...raw(), from: null })).toBeNull();
    expect(parseWrongBook(null)).toBeNull();
  });

  it('확정한 회차가 없으면 빈 묶음이다', () => {
    const book = parseWrongBook({ year: null, from: null, blocks: [], papers: [], students: [], items: [] });
    expect(book?.year).toBeNull();
  });
});

describe('wrongBookVolume', () => {
  it('회차 → 번호 차례로 싣고, 원래 출처 대신 몇 회 몇 번인지 적는다', () => {
    const book = parsed();
    const volume = wrongBookVolume(book, book.students[0]);
    expect(volume?.entries.map((e) => [e.round, e.no])).toEqual([[1, 2], [1, 3], [1, 7], [2, 4]]);
    expect(volume?.items.map((i) => i.origin_label)).toEqual(['1회 2번', '1회 3번', '1회 7번', '2회 4번']);
    expect(volume?.paper.title).toBe('오답 모음집 27년 1~4회 · 가나다');
    expect(volume?.paper.settings).toEqual({ columns: 2, showScore: false, showSource: false, omr: false });
    expect(new Date(volume?.paper.created_at ?? '').getUTCFullYear()).toBe(2027);
    expect(volume?.cover.title).toContain('가나다');
    // 묶음의 원본 문항은 건드리지 않는다
    expect([...book.items.values()].some((i) => i.snapshot.origin_label)).toBe(false);
  });

  it('같은 지문에서 여럿 틀려도 지문은 한 번만 찍는다', () => {
    const book = parsed();
    const blocks = buildPaperBlocks(wrongBookVolume(book, book.students[0])?.items ?? []);
    expect(JSON.stringify(blocks).match(/다음 글을 읽고/g)).toHaveLength(3);
  });

  it('한 회차를 두 학년판으로 봤으면 둘 다 싣고, 겹친 문제는 한 번만 싣는다', () => {
    const body = raw();
    body.students[0].rounds = [...body.students[0].rounds, { round: 1, grade: '중1', wrong: [1, 5] }] as typeof body.students[0]['rounds'];
    body.items.push({ ...item(1, 1), grade: '중1', problemId: 'q1-2' }, { ...item(1, 5), grade: '중1', problemId: 'only1' });
    const book = parseWrongBook(body);
    if (!book) throw new Error('못 읽음');
    const labels = wrongBookVolume(book, book.students[0])?.items.map((i) => i.origin_label);
    expect(labels).toEqual(['1회 중1 1번', '1회 중1 5번', '1회 중2 3번', '1회 중2 7번', '2회 4번']);
    expect(wrongCountOf(book, book.students[0])).toBe(5);
  });

  it('다른 회차에 다시 나온 지문은 그 회차의 본문으로 따로 찍는다', () => {
    const body = raw();
    body.students[0].rounds = [{ round: 1, grade: '중2', wrong: [2, 3] }, { round: 2, grade: '중2', wrong: [4] }];
    const later = snapshot(4);
    if (later.passage) later.passage.html = '<p>고친 지문</p>';
    body.items = [item(1, 2), item(1, 3), { ...item(2, 4), snapshot: later }];
    const book = parseWrongBook(body);
    const text = JSON.stringify(buildPaperBlocks((book && wrongBookVolume(book, book.students[0]))?.items ?? []));
    expect(text.match(/다음 글을 읽고/g)).toHaveLength(2);
    expect(text).toContain('고친 지문');
  });

  it('다른 회차에 다시 나온 문제는 둘 다 싣는다', () => {
    const body = raw();
    body.items[3].problemId = 'q1-2';
    const book = parseWrongBook(body);
    expect(book && wrongCountOf(book, book.students[0])).toBe(4);
  });

  it('틀린 문항이 없으면 책이 없다', () => {
    const book = parsed();
    expect(wrongBookVolume(book, book.students[1])).toBeNull();
  });
});

describe('묶음', () => {
  it('이름과 회차 수가 SQL 과 같다', () => {
    expect(wrongBookLabel(2027, 5)).toBe('27년 5~8회');
    const sql = readFileSync('sql/152_mini_mock_wrong_book.sql', 'utf8');
    expect(sql).toContain(`c_size CONSTANT INT := ${WRONG_BOOK_ROUNDS};`);
  });

  it('인쇄 묶음은 하나도 빠지지 않는다', () => {
    const list = Array.from({ length: 41 }, (_, i) => i);
    expect(batchesOf(list).map((b) => b.length)).toEqual([20, 20, 1]);
    expect(batchesOf(list).flat()).toEqual(list);
    expect(batchesOf([])).toEqual([]);
  });
});
