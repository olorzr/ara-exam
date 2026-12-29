import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADMIN_EMAIL } from '@/lib/constants';

const sql = readFileSync(path.resolve(__dirname, '../../../sql/147_private_vault.sql'), 'utf8');
const literal = `(select auth.jwt() ->> 'email') = '${ADMIN_EMAIL}'`;
const TABLES = ['vault_sources', 'vault_passages', 'vault_problems'];

/** `CREATE POLICY` 문들(세미콜론까지) */
const all = [...sql.matchAll(/CREATE POLICY [^;]+;/g)].map((m) => m[0]);
const policies = all.filter((p) => !p.includes('AS RESTRICTIVE'));

describe('sql/147 거울 — 비공개 보관함은 원장만 읽는다', () => {
  it('정책은 표 셋 + 버킷 하나뿐이고, 모두 원장 이메일(ADMIN_EMAIL)에만 열린 FOR SELECT 다', () => {
    expect(policies).toHaveLength(TABLES.length + 1);
    for (const p of policies) {
      expect(p).toContain('FOR SELECT TO authenticated');
      expect(p).toContain(literal);
      expect(p).toContain('(select exam.is_allowed_domain())');
    }
  });

  it('버킷에는 제한 정책이 하나 더 있어 다른 저장소 정책이 열려도 원장만 읽는다', () => {
    const locks = all.filter((p) => p.includes('AS RESTRICTIVE'));
    expect(locks).toHaveLength(1);
    expect(locks[0]).toContain('FOR ALL TO anon, authenticated');
    expect(locks[0].split(`bucket_id <> 'exam-vault' OR ${literal}`)).toHaveLength(3);
    // 모든 버킷 조회에 걸린다 — anon 이 못 부르는 exam 함수를 쓰면 다른 버킷까지 죽는다
    expect(locks[0]).not.toContain('exam.');
  });

  it.each(TABLES)('%s 는 RLS 를 켜고 원장 읽기 정책을 단다', (table) => {
    expect(sql).toMatch(new RegExp(`ALTER TABLE exam\\.${table}\\s+ENABLE ROW LEVEL SECURITY`));
    expect(sql).toContain(`CREATE POLICY "Director can read ${table}" ON exam.${table}`);
  });

  it('브라우저 롤에는 읽기만 준다', () => {
    const grants = [...sql.matchAll(/GRANT ([A-Z, ]+?)\s+ON exam\.vault[^;]+TO authenticated;/g)].map((m) => m[1].trim());
    expect(grants).toEqual(['SELECT']);
  });

  it('보관함은 비공개 세 유형만 받고, 기출 표(sql/143)는 그 유형을 받지 않는다', () => {
    const bank = readFileSync(path.resolve(__dirname, '../../../sql/143_drop_books_workbook_source_type.sql'), 'utf8');
    const bankCheck = /ADD CONSTRAINT problem_sources_source_type_check\s+CHECK \(source_type IN \(([^)]+)\)/.exec(bank)?.[1] ?? '';
    const vaultCheck = /ADD CONSTRAINT vault_sources_source_type_check\s+CHECK \(source_type IN \(([^)]+)\)/.exec(sql)?.[1] ?? '';
    const values = (s: string) => [...s.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(values(bankCheck)).toContain('내신기출');
    expect(values(vaultCheck)).toEqual(['평가문제집', '자습서', '출판사 문제']);
    expect(values(bankCheck).filter((v) => values(vaultCheck).includes(v))).toEqual([]);
  });
});

describe('sql/148 거울 — 보관함 유형 태그와 비슷한 문제', () => {
  const kinds = readFileSync(path.resolve(__dirname, '../../../sql/148_problem_kinds.sql'), 'utf8');

  it('보관함 태그 표는 원장만 읽는다', () => {
    const policy = /CREATE POLICY "Director can read vault_problem_kind_tags" [^;]+;/.exec(kinds)?.[0] ?? '';
    expect(policy).toContain('FOR SELECT TO authenticated');
    expect(policy).toContain(literal);
    expect([...kinds.matchAll(/CREATE POLICY [^;]+ ON exam\.vault_problem_kind_tags/g)]).toHaveLength(1);
  });

  it('⚠️ 브라우저 롤은 보관함 표를 직접 못 읽는다 — 행 수 추정(count=planned)이 새지 않게', () => {
    expect(kinds).toContain('REVOKE ALL ON exam.vault_sources, exam.vault_passages, exam.vault_problems FROM PUBLIC, anon, authenticated;');
    expect(kinds).not.toMatch(/GRANT SELECT ON [^;]*vault_/);
    for (const fn of ['vault_source_heads', 'vault_source_problems', 'vault_problem_detail']) {
      expect(kinds).toMatch(new RegExp(`FUNCTION exam\\.${fn}\\([^)]*\\) RETURNS JSONB[\\s\\S]{0,160}IF NOT exam\\.vault_reader\\(\\) THEN RETURN`));
    }
  });

  it('⚠️ similar_problems 는 원장일 때만 보관함 표를 질의에 넣는다', () => {
    const body = kinds.slice(kinds.indexOf('CREATE OR REPLACE FUNCTION exam.similar_problems'), kinds.indexOf('REVOKE ALL ON FUNCTION exam.similar_problems'));
    expect(body).toContain('v_owner := COALESCE(exam.is_owner_email(), false);');
    expect(body).toContain('IF p_from_vault AND NOT v_owner THEN RETURN; END IF;');
    expect(body).toMatch(/IF v_owner THEN\s+v_sql := v_sql \|\| ' UNION ALL ' \|\| format\(v_arm, true, 'vault_problems'/);
    // 보관함 표를 붙이는 곳은 그 한 줄뿐이다
    expect(body.split("'vault_problems'")).toHaveLength(2);
  });
});

// 지금 운영의 정의는 sql/150 이다(149 는 되돌릴 때 쓴다) — 둘 다 지킨다
describe.each(['149_similar_exact.sql', '150_similar_concept.sql'])('sql/%s 거울 — 비슷한 문제는 같은 유형 · 같은 꼴만', (file) => {
  const exact = readFileSync(path.resolve(__dirname, '../../../sql', file), 'utf8');
  const body = exact.slice(exact.indexOf('CREATE OR REPLACE FUNCTION exam.similar_problems'), exact.indexOf('REVOKE ALL ON FUNCTION exam.similar_problems'));

  it('⚠️ 함수를 갈아 끼워도 원장일 때만 보관함 표를 질의에 넣는다', () => {
    expect(body).toContain('LANGUAGE plpgsql STABLE SECURITY DEFINER');
    expect(body).toContain("IF exam.archive_caller_allowed() IS NOT TRUE THEN");
    expect(body).toContain('v_owner := COALESCE(exam.is_owner_email(), false);');
    expect(body).toContain('IF p_from_vault AND NOT v_owner THEN RETURN; END IF;');
    expect(body).toMatch(/IF v_owner THEN\s+v_sql := v_sql \|\| ' UNION ALL ' \|\| format\(v_arm, true, 'vault_problems'/);
    expect(body.split("'vault_problems'")).toHaveLength(2);
    expect(exact).not.toMatch(/GRANT [^;]*vault_/);
  });

  it('⚠️ 꼴이 같은 것만 고르고, 유형 · 꼴이 없으면 돌려주지 않는다', () => {
    expect(body).toContain('IF NOT FOUND OR v_kind IS NULL THEN RETURN; END IF;');
    // 작품 · 소단원 울타리 — 꼴 이름은 작품마다 지어서 울타리를 풀면 다른 작품의 같은 이름이 섞인다
    expect(body).toContain("v_where := 't.focus && $5 AND k.domain <> ''grammar'' AND q.work_titles && $1';");
    expect(body).toContain("v_where := 't.focus && $5 AND k.domain <> ''grammar'' AND q.unit_path = $3 AND s.textbook = $6 AND s.grade = $7';");
    // 문법은 유형까지 같아야 한다(현상만 같으면 '구개음화 이름 찾기' 아래에 '구개음화 표준 발음' 이 뜬다)
    expect(body).toContain("v_where := 't.kind_id = $4 AND ' || CASE WHEN cardinality(v_focus) > 0 THEN 't.focus && $5' ELSE 'cardinality(t.focus) = 0' END;");
  });
});

describe('sql/150 거울 — 화법·작문은 개념 이름이 붙은 꼴만 단원 울타리를 넘는다', () => {
  const concept = readFileSync(path.resolve(__dirname, '../../../sql/150_similar_concept.sql'), 'utf8');

  it('⚠️ 개념 이름만 남겨 견주고, 작품 없는 문항끼리만 잇는다', () => {
    expect(concept).toContain("v_focus := ARRAY(SELECT f FROM unnest(v_focus) f WHERE f LIKE '화법·작문 %');");
    expect(concept).toContain("v_where := 't.focus && $5 AND k.domain <> ''grammar'' AND COALESCE(cardinality(q.work_titles), 0) = 0';");
  });
});
