import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUTO_INGEST_CANCEL_REASONS, AUTO_INGEST_FAIL_REASONS, AUTO_INGEST_REASONS, AUTO_INGEST_STATES, DRAFT_ERROR_PARTS } from './types';
import { AUTO_INGEST_ACTION_CODES } from './rpc';

const SQL = readFileSync(join(process.cwd(), 'sql/145_auto_ingest_jobs.sql'), 'utf8');

/** SQL 의 'a', 'b' 목록을 읽는다 */
function quoted(text: string): string[] {
  return [...text.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

describe('sql/145 거울', () => {
  it('상태 CHECK 목록과 같다', () => {
    const m = SQL.match(/CHECK \(status IN \(([^)]+)\)\)/);
    expect(quoted(m?.[1] ?? '')).toEqual([...AUTO_INGEST_STATES]);
  });

  it('사유 CHECK 목록과 같다', () => {
    const m = SQL.match(/skip_reason IS NULL OR skip_reason IN \(([^)]+)\)/);
    expect(quoted(m?.[1] ?? '')).toEqual([...AUTO_INGEST_REASONS]);
  });

  it('취소 까닭 CHECK 목록과 같다(코덱스 29R)', () => {
    const m = SQL.match(/cancel_reason IS NULL OR cancel_reason IN \(([^)]+)\)/);
    expect(quoted(m?.[1] ?? '')).toEqual([...AUTO_INGEST_CANCEL_REASONS]);
  });

  it('auto_ingest_fail 이 받는 사유와 같다', () => {
    const m = SQL.match(/p_reason NOT IN \(([^)]+)\)/);
    expect(quoted(m?.[1] ?? '')).toEqual([...AUTO_INGEST_FAIL_REASONS]);
  });

  it('동작 거절 코드가 SQL 에 모두 있다(바로 돌려주거나 confirm_error 가 돌려준다)', () => {
    for (const code of AUTO_INGEST_ACTION_CODES) {
      expect(SQL.includes(`'code', '${code}'`) || SQL.includes(`RETURN '${code}'`)).toBe(true);
    }
  });

  it('초안 오류 코드가 auto_ingest_draft_error 와 같은 차례다', () => {
    const body = SQL.split('CREATE OR REPLACE FUNCTION exam.auto_ingest_draft_error(')[1]?.split('$$;')[0] ?? '';
    const parts = [...body.matchAll(/RETURN '([a-z_]+)'/g)].map((m) => m[1]);
    const order = parts.filter((p, i) => p !== parts[i - 1]);
    expect(order).toEqual([...DRAFT_ERROR_PARTS]);
  });
});
