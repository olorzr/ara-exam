import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADMIN_EMAIL } from '@/lib/constants';
import { PAPER_MAX_ITEMS } from './bulk-add';
import { PAPER_EDIT_BLOCKS, PAPER_EDIT_STATES_MAX } from './paper-edit';

/** sql/103 ↔ 앱 거울 — 원장 판정(`exam.is_owner_email`)은 여전히 sql/103 이 정식 정의다 */
describe('sql/103 거울 — 원장 판정', () => {
  const sql = readFileSync(path.resolve(__dirname, '../../../sql/103_problem_paper_edit.sql'), 'utf8');

  it('원장 판정이 ADMIN_EMAIL 리터럴 한 곳이다', () => {
    expect(sql.split(`(select auth.jwt() ->> 'email') = '${ADMIN_EMAIL}'`).length - 1).toBe(1);
  });
});

/**
 * sql/142 ↔ 앱 거울 — 고치기 · 상태 RPC · 권한 판정의 정식 정의(sql/103 → 122 → 142). 한쪽만 고치면 화면과 DB 가 다른 판정을 한다
 */
describe('sql/142 거울 — 문제지 고치기', () => {
  const sql = readFileSync(path.resolve(__dirname, '../../../sql/142_books_out_of_paper_edit_reference_owner_read.sql'), 'utf8');
  /** CREATE FUNCTION 문의 $$ 본문 — 주석·검증 블록이 아니라 실제로 깔리는 글만 본다 */
  const body = (name: string) => {
    const start = sql.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`);
    expect(start).toBeGreaterThan(-1);
    const open = sql.indexOf('$$', start) + 2;
    return sql.slice(open, sql.indexOf('$$', open));
  };
  const access = body('exam.paper_edit_access');
  const update = body('exam.update_problem_paper');
  const states = body('exam.problem_paper_edit_states');

  it('막힘 HINT 토큰이 앱의 까닭 목록과 같다 — in_book 은 없다', () => {
    for (const reason of PAPER_EDIT_BLOCKS) {
      expect(`${access}\n${update}`).toMatch(new RegExp(`(HINT = '${reason}'|'${reason}')`));
    }
    expect(update).toContain("HINT = 'conflict'");
    expect(update).toContain("HINT = 'missing'");
    expect(`${access}\n${update}`).not.toContain('in_book');
  });

  it('세 함수 본문에 책 표 참조가 없다', () => {
    for (const text of [access, update, states]) {
      expect(text).not.toMatch(/exam\.book|book_chapters/);
    }
  });

  it('상태 응답은 배포 전에 열어 둔 탭을 위해 in_book · workbook 키를 늘 false 로 남긴다', () => {
    expect(states).toContain("'in_book', false,");
    expect(states).toContain("'workbook', false");
    expect(states).not.toContain('평가문제집');
  });

  it('문항 상한·상태 RPC 상한이 같다', () => {
    expect(update).toContain(`v_count > ${PAPER_MAX_ITEMS}`);
    expect(states).toContain(`cardinality(p_paper_ids), 0) > ${PAPER_EDIT_STATES_MAX}`);
  });

  it('설정은 columns · showSource 만 받고 omr · showScore 는 저장값을 지킨다', () => {
    expect(update).toContain("jsonb_build_object('omr', v_old_settings -> 'omr', 'showScore', v_old_settings -> 'showScore')");
  });

  it('옛 정의 파일을 다시 돌리면 멈춘다 — sql/122 가 sql/142 적용 DB 를 알아본다', () => {
    const old = readFileSync(path.resolve(__dirname, '../../../sql/122_problem_paper_omr_card.sql'), 'utf8');
    const guard = old.slice(old.indexOf('DO $guard$'), old.indexOf('$guard$;'));
    expect(guard).toContain("position('exam.books' IN p.prosrc) = 0");
    expect(guard).toContain('sql/142 가 적용된 DB 다');
  });
});

/** sql/104 ↔ 앱 거울 — 지우기는 만든 선생님과 원장만 */
describe('sql/104 거울 — 문제지 지우기', () => {
  const sql = readFileSync(path.resolve(__dirname, '../../../sql/104_problem_paper_delete_owner.sql'), 'utf8');

  it('원장 판정이 ADMIN_EMAIL 리터럴 한 곳이고, 작성자 조건과 OR 로 묶인다', () => {
    expect(sql.split(`(select auth.jwt() ->> 'email') = '${ADMIN_EMAIL}'`).length - 1).toBe(1);
    expect(sql).toMatch(/user_id = \(select auth\.uid\(\)\)\s+OR \(select auth\.jwt\(\) ->> 'email'\)/);
  });

  it('sql/17 · 65 를 다시 돌려도 옛 전원 삭제 정책을 되살리지 않는다', () => {
    for (const file of ['17_problem_bank.sql', '65_exam_rls_initplan.sql']) {
      const old = readFileSync(path.resolve(__dirname, `../../../sql/${file}`), 'utf8');
      const guard = old.indexOf("policyname = 'Owner or director can delete problem_papers'");
      const create = old.indexOf('CREATE POLICY "Authenticated users can delete problem_papers"');
      expect(guard).toBeGreaterThan(-1);
      expect(create).toBeGreaterThan(guard);
    }
  });
});
