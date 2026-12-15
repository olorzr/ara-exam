import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADMIN_EMAIL } from '@/lib/constants';

const literal = `(select auth.jwt() ->> 'email') = '${ADMIN_EMAIL}'`;

/** `CREATE POLICY "<이름>"` 문 하나(세미콜론까지) */
function policyStatement(sql: string, name: string): string {
  const start = sql.indexOf(`CREATE POLICY "${name}"`);
  expect(start, name).toBeGreaterThan(-1);
  const rest = sql.slice(start);
  return rest.slice(0, rest.indexOf(';'));
}

describe('sql/84 거울 — 작품 전문 · 개념 쓰기는 원장만', () => {
  const sql = readFileSync(path.resolve(__dirname, '../../../sql/84_reference_texts_owner_writes.sql'), 'utf8');

  it('쓰기 정책 넷 자리(올리기 · 고치기 USING·WITH CHECK · 지우기)가 원장 이메일(ADMIN_EMAIL)에만 열린다', () => {
    expect(sql.split(literal).length - 1).toBe(4);
  });

  it('FOR ALL 정책을 지운다', () => {
    expect(sql).toContain('DROP POLICY IF EXISTS "Authenticated users can manage reference_texts"');
  });

  it('sql/142 가 적용된 DB 에서는 머리 가드로 멈춘다 — 다시 돌려 선생님 읽기를 되살리지 않는다', () => {
    const guard = sql.slice(sql.indexOf('DO $guard$'), sql.indexOf('$guard$;'));
    expect(guard).toContain("policyname = 'Director can read reference_texts'");
    expect(guard).toContain('RAISE EXCEPTION');
  });
});

describe('sql/142 거울 — 작품 전문 · 개념 읽기도 원장만(2026-12-16)', () => {
  const sql = readFileSync(
    path.resolve(__dirname, '../../../sql/142_books_out_of_paper_edit_reference_owner_read.sql'), 'utf8',
  );

  it('읽기 정책은 원장 이메일(ADMIN_EMAIL) 리터럴 한 곳이고 FOR SELECT 다', () => {
    expect(sql.split(literal).length - 1).toBe(1);
    const stmt = policyStatement(sql, 'Director can read reference_texts');
    expect(stmt).toContain('FOR SELECT');
    expect(stmt).toContain(literal);
    expect(stmt).toContain('(select exam.is_allowed_domain())');
  });

  it('도메인 전원 읽기 정책을 지우고 다시 만들지 않는다', () => {
    expect(sql).toContain('DROP POLICY IF EXISTS "Authenticated users can read reference_texts"');
    expect(sql).not.toContain('CREATE POLICY "Authenticated users can read reference_texts"');
  });
});
