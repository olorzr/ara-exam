import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { AutoIngestListItem } from '@/lib/auto-ingest/review-view';

const { fetchMyJobs } = vi.hoisted(() => ({ fetchMyJobs: vi.fn() }));
vi.mock('@/lib/auto-ingest/review-client', () => ({ fetchMyJobs }));

import { myPendingJobs, useAutoIngestList } from './useAutoIngestList';

const item = (over: Partial<AutoIngestListItem>): AutoIngestListItem => ({
  id: 'a', mine: true, schoolName: '검증중', year: 2025, grade: '중2', semester: 1, examType: '중간', subject: null,
  status: '확인대기', expiresAt: null, createdAt: '2026-12-23T00:00:00Z', ...over,
});

describe('useAutoIngestList', () => {
  beforeEach(() => fetchMyJobs.mockReset());

  it('읽은 목록과 원장 여부를 돌려준다', async () => {
    fetchMyJobs.mockResolvedValue({ ok: true, jobs: [item({})], isAdmin: true });
    const { result } = renderHook(() => useAutoIngestList());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.jobs).toHaveLength(1);
    expect(result.current.isAdmin).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it('못 읽으면 코드를 남기고, 다시 읽기로 지운다', async () => {
    fetchMyJobs.mockResolvedValueOnce({ ok: false, code: 'failed' });
    const { result } = renderHook(() => useAutoIngestList());
    await waitFor(() => expect(result.current.error).toBe('failed'));
    fetchMyJobs.mockResolvedValueOnce({ ok: true, jobs: [], isAdmin: false });
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.error).toBeNull());
    expect(fetchMyJobs).toHaveBeenCalledTimes(2);
  });
});

describe('myPendingJobs', () => {
  it('내 확인대기만', () => {
    const jobs = [item({ id: '1' }), item({ id: '2', mine: false }), item({ id: '3', status: '진행중' })];
    expect(myPendingJobs(jobs).map((j) => j.id)).toEqual(['1']);
  });
});
