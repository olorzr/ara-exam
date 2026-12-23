import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchSource = vi.fn();
const signProblemFiles = vi.fn(async (paths: string[]) => new Map(paths.map((p) => [p, `signed:${p}`])));
vi.mock('./source-queries', () => ({ fetchSource, fetchPassages: vi.fn(), fetchProblemsOfSource: vi.fn() }));
vi.mock('./storage', () => ({ signProblemFiles }));

const { autoIngestJobOf, signSourcePages } = await import('./review-data');

const ID = '24d7c451-ad55-5b4f-9a51-9e394c35491f';
const auto = { auto_ingest: { job: 'j', confirmedBy: 'u' } };

describe('signSourcePages (자동 적재 코덱스 7·8·9R)', () => {
  beforeEach(() => { fetchSource.mockReset(); signProblemFiles.mockClear(); });

  it('출처를 안 주면(다시 불러오기) 지금 행을 다시 읽어 — 올리기 전 자동 적재 출처는 서명하지 않는다', async () => {
    fetchSource.mockResolvedValue({ page_count: 0, ocr_meta: auto });
    expect((await signSourcePages(ID, [1])).size).toBe(0);
    expect(fetchSource).toHaveBeenCalledWith(ID);
    expect(signProblemFiles).not.toHaveBeenCalled();
  });

  it('다 올린 뒤에는 서명한다 · 준 출처로 판정하면 다시 읽지 않는다', async () => {
    fetchSource.mockResolvedValue({ page_count: 2, ocr_meta: auto });
    expect([...(await signSourcePages(ID, [1])).keys()]).toEqual([`sources/${ID}/pages/1.jpg`]);
    fetchSource.mockClear();
    expect((await signSourcePages(ID, [1, 2], { page_count: 0, ocr_meta: {} })).size).toBe(2);
    expect(fetchSource).not.toHaveBeenCalled();
  });

  it('다시 읽은 출처 행이 없으면(지워짐) 서명하지 않는다 (코덱스 8R)', async () => {
    fetchSource.mockResolvedValue(null);
    expect((await signSourcePages(ID, [1])).size).toBe(0);
    expect(signProblemFiles).not.toHaveBeenCalled();
    expect((await signSourcePages(ID, [1], null)).size).toBe(0);
    expect(signProblemFiles).not.toHaveBeenCalled();
  });

  it('다시 읽은 행의 작업이 화면의 작업과 다르면 서명하지 않는다 (코덱스 9R)', async () => {
    fetchSource.mockResolvedValue({ page_count: 4, ocr_meta: { auto_ingest: { job: 'C', confirmedBy: 'u' } } });
    expect((await signSourcePages(ID, [1], undefined, 'B')).size).toBe(0);
    expect((await signSourcePages(ID, [1], undefined, null)).size).toBe(0);
    expect(signProblemFiles).not.toHaveBeenCalled();
    expect((await signSourcePages(ID, [1], undefined, 'C')).size).toBe(1);
  });

  it('자동 적재 출처는 올린 쪽 수 안만 서명한다 · 다른 출처는 예전 그대로 (코덱스 9R)', async () => {
    fetchSource.mockResolvedValue({ page_count: 4, ocr_meta: auto });
    expect([...(await signSourcePages(ID, [4, 5, 0], undefined, 'j')).keys()]).toEqual([`sources/${ID}/pages/4.jpg`]);
    expect((await signSourcePages(ID, [5], { page_count: 4, ocr_meta: {} })).size).toBe(1);
  });
});

describe('autoIngestJobOf', () => {
  it('자동 적재 작업 id 만, 없거나 빈 글이면 null', () => {
    expect(autoIngestJobOf({ ocr_meta: auto })).toBe('j');
    expect(autoIngestJobOf({ ocr_meta: {} })).toBeNull();
    expect(autoIngestJobOf({ ocr_meta: { auto_ingest: { job: '', confirmedBy: 'u' } } })).toBeNull();
    expect(autoIngestJobOf(null)).toBeNull();
  });
});
