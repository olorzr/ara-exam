import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADMIN_EMAIL } from '@/lib/constants';
import { MINI_MOCK_PAPER_HINT } from '@/lib/problem-paper/paper-edit';
import { MINI_MOCK_EDITION_SLOTS, MINI_MOCK_GRADES, MINI_MOCK_SLOTS, MINI_MOCK_SLOT_SIZES } from './editions';
import { MINI_MOCK_AUTO_ONLY_HINTS, MINI_MOCK_REJECTIONS } from './errors';
import { INLINE_ALLOWED_TAGS, PROBLEM_ALLOWED_TAGS } from '@/lib/sanitize-problem';
import { ANY_FIGURE_RE, DATA_FIGURE_RE, RAW_ELEMENT_RE, SIMPLE_TAG_RE, STRICT_FIGURE_RE } from './figure-gaps';
import { MINI_MOCK_FIRST_YEAR, MINI_MOCK_LAST_YEAR, MINI_MOCK_MAX_ROUND } from './next-round';

/** sql/138 ↔ 앱 거울 — 한쪽만 고치면 미리보기와 확정한 문제지가 달라진다 */
describe('sql/138 거울 — 미니 모의고사', () => {
  const sql = readFileSync(path.resolve(__dirname, '../../../sql/138_mini_mock.sql'), 'utf8');
  const quoted = (xs: readonly string[]) => xs.map((x) => `'${x}'`).join(', ');

  it('자리 목록이 같다', () => {
    expect(sql).toContain(`SELECT ARRAY[${quoted(MINI_MOCK_SLOTS)}]::text[]`);
    expect(sql).toContain(`slot IN (${quoted(MINI_MOCK_SLOTS)})`);
  });

  it('학년판 자리 차례가 같다', () => {
    for (const grade of MINI_MOCK_GRADES) {
      expect(sql).toContain(`WHEN '${grade}' THEN ARRAY[${quoted(MINI_MOCK_EDITION_SLOTS[grade])}]`);
    }
  });

  it('자리 문항 수가 후보 조건과 같다', () => {
    expect(sql).toMatch(new RegExp(`parea IN \\('화법', '작문'\\) AND n = ${MINI_MOCK_SLOT_SIZES.화작}\\b`));
    expect(sql).toMatch(new RegExp(`parea = '언어' AND n = ${MINI_MOCK_SLOT_SIZES.문법}\\b`));
    expect(sql).toMatch(new RegExp(`parea = '독서' AND n = ${MINI_MOCK_SLOT_SIZES.독서}\\b[\\s\\S]*?THEN '독서'`));
    expect(sql).toMatch(new RegExp(`parea = '독서' AND n = ${MINI_MOCK_SLOT_SIZES.독서2}\\b[\\s\\S]*?THEN '독서2'`));
    expect(sql).toMatch(new RegExp(`'복합 갈래'\\) AND n = ${MINI_MOCK_SLOT_SIZES.문학}\\b`));
  });

  it('문제지 제목 꼴이 같다', () => {
    expect(sql).toContain(`format('미니 모의고사 %s-%s회 · %s'`);
  });

  it('회차 상한이 같다', () => {
    expect(sql).toContain(`p_round NOT BETWEEN 1 AND ${MINI_MOCK_MAX_ROUND}`);
    expect(sql).toContain(`CHECK (round BETWEEN 1 AND ${MINI_MOCK_MAX_ROUND})`);
  });

  it('학원연도 범위가 같다', () => {
    expect(sql).toContain(`CHECK (year BETWEEN ${MINI_MOCK_FIRST_YEAR} AND ${MINI_MOCK_LAST_YEAR})`);
    expect(sql).toContain(`p_year NOT BETWEEN ${MINI_MOCK_FIRST_YEAR} AND ${MINI_MOCK_LAST_YEAR}`);
  });

  it('문제지 만든 날짜가 앱 miniMockPaperCreatedAt 과 같다(지금 시각을 1월 1일 12:00 ~ 12월 31일 00:00 UTC 로 조임)', () => {
    expect(sql).toMatch(/LEAST\(GREATEST\(now\(\), make_timestamptz\(v_set\.year, 1, 1, 12, 0, 0, 'UTC'\)\),\s+make_timestamptz\(v_set\.year, 12, 31, 0, 0, 0, 'UTC'\)\)/);
  });

  it('그림 자리표시자 꼴이 앱 figure-gaps 와 같다(\\b ↔ \\y, 작은따옴표는 SQL 에서 둘)', () => {
    const toSql = (re: RegExp) => `'${re.source.replaceAll('\\b', '\\y').replaceAll("'", "''")}'`;
    expect(sql).toContain(toSql(ANY_FIGURE_RE));
    expect(sql).toContain(`regexp_matches(COALESCE(p_html, ''), ${toSql(DATA_FIGURE_RE)}, 'gi')`);
    expect(sql).toContain(toSql(STRICT_FIGURE_RE));
    expect(sql).toContain(toSql(SIMPLE_TAG_RE));
    expect(sql).toContain(toSql(RAW_ELEMENT_RE));
  });

  it('허용 태그 목록이 정화기·앱과 같다(그림 든 HTML · 선지)', () => {
    const flat = sql.replace(/\s+/g, ' ');
    expect(flat).toContain(`<> ALL (ARRAY[${quoted(PROBLEM_ALLOWED_TAGS)}])`);
    expect(flat).toContain(`<> ALL (ARRAY[${quoted(INLINE_ALLOWED_TAGS)}])`);
  });

  it('자동 확정의 원장 계정이 ADMIN_EMAIL 이다', () => {
    expect(sql).toContain(`u.email = '${ADMIN_EMAIL}'`);
  });

  it('거절 HINT 토큰이 앱 목록 + 자동 확정 전용 목록과 같다', () => {
    const hints = [...sql.matchAll(/HINT = '([a-z_]+)'/g)].map((m) => m[1]);
    expect(new Set(hints)).toEqual(new Set([...MINI_MOCK_REJECTIONS, MINI_MOCK_PAPER_HINT, ...MINI_MOCK_AUTO_ONLY_HINTS]));
  });

  it('자동 확정 전용 거절(calendar)은 달력 판 헤더를 실은 호출에서만 나온다', () => {
    for (const hint of MINI_MOCK_AUTO_ONLY_HINTS) {
      expect(MINI_MOCK_REJECTIONS as readonly string[]).not.toContain(hint);
    }
    const blocks = sql.split(/HINT = 'calendar'/).slice(0, -1);
    expect(blocks).toHaveLength(3);
    for (const before of blocks) expect(before.slice(-700)).toContain(`'x-ara-mini-mock-rev'`);
  });

});

/** 뽑기·판정이 시한(8초) 안에 들게 — 후보 전부의 본문을 보는 함수는 관리 조회에서만 부른다(운영 26초, 2026-12-16) */
describe('sql/138 — 후보 계산 비용', () => {
  const sql = readFileSync(path.resolve(__dirname, '../../../sql/138_mini_mock.sql'), 'utf8');
  const raw = (name: string) => {
    const start = sql.indexOf(`CREATE OR REPLACE FUNCTION exam.${name}(`);
    expect(start).toBeGreaterThan(-1);
    return sql.slice(start, sql.indexOf('$$;', start));
  };
  const CONTENT_CHECKS = /mini_mock_(choices_filled|html_visible|passage_filled|asks|figures_ok|boxes_filled|work_boxes_ok|cites_number|line_number)\(/;

  it('mini_mock_candidates() 는 이 파일의 어느 함수·검증도 부르지 않는다(관리 조회 전용)', () => {
    const calls = sql.split('\n').filter((l) => /FROM exam\.mini_mock_candidates\(\)/.test(l) && !l.startsWith('--'));
    expect(calls).toEqual([]);
  });

  it('뼈대는 본문을 보지 않고, 본문 검사는 묶음 하나 함수에만 있다', () => {
    expect(raw('mini_mock_units')).not.toMatch(CONTENT_CHECKS);
    expect(raw('mini_mock_unit_ok')).toMatch(CONTENT_CHECKS);
  });

  it('지문 없는 묶음은 없는 지문을 가리키는 발문을 빼고, 버린 묶음은 열쇠 머리가 바뀌어도 번호로 뺀다(코덱스 r105)', () => {
    expect(raw('mini_mock_unit_ok')).toContain('AND (p_passage IS NOT NULL OR NOT exam.mini_mock_needs_passage(p.stem_html))');
    expect(raw('mini_mock_unit_ok')).toContain('mini_mock_detached d WHERE d.problem_id = p.id)');
    expect(sql).toContain('FOR EACH ROW WHEN (OLD.passage_id IS NOT NULL AND NEW.passage_id IS NULL)');
    expect(raw('mini_mock_pick_slot')).toContain('AND NOT (x.unit_key = ANY (COALESCE(p_rejected, \'{}\')))');
    expect(raw('mini_mock_pick_slot')).toContain("split_part(i.k, ':', 2)::bigint BETWEEN b.m[2]::bigint AND b.m[3]::bigint");
  });

  it('고르기는 차례대로 하나씩 보다 처음 통과한 묶음에서 멈추고, 판정은 이 벌의 묶음만 본다', () => {
    expect(raw('mini_mock_pick_slot')).toMatch(/LOOP\s+CONTINUE WHEN NOT exam\.mini_mock_unit_ok\(c\.problem_ids, c\.passage_id\);[\s\S]*RETURN NEXT;\s+RETURN;\s+END LOOP;/);
    for (const name of ['mini_mock_group_status', 'mini_mock_redraw']) {
      expect(raw(name)).toMatch(/CASE WHEN c\.slot = [\s\S]*?THEN exam\.mini_mock_unit_ok\(c\.problem_ids, c\.passage_id\) ELSE false END/);
    }
  });
});

/** 코덱스 r95 — 뼈대와 본문을 한 스냅샷으로 보고, 잠금·집계가 API 시한과 다른 저장을 막지 않는다 */
describe('sql/138 — 고르기의 스냅샷과 잠금 시간', () => {
  const sql = readFileSync(path.resolve(__dirname, '../../../sql/138_mini_mock.sql'), 'utf8');

  it('고르기는 STABLE 함수이고 저장하는 INSERT 한 문장이 부른다', () => {
    expect(sql).toMatch(/FUNCTION exam\.mini_mock_pick_slot\([^)]*\)\s+RETURNS TABLE \([^)]*\)\s+LANGUAGE plpgsql STABLE/);
    expect(sql.match(/exam\.mini_mock_pick_slot\(p_set_id, p_slot, COALESCE\(p_rejected, '\{\}'\) \|\| COALESCE\(p_avoid, '\{\}'\)\)/g)).toHaveLength(1);
    expect(sql).toMatch(/INSERT INTO exam\.mini_mock_set_groups [^;]*FROM exam\.mini_mock_pick_slot\(/);
  });

  it('공용 잠금 대기는 API 문장 시한(8초)보다 짧다', () => {
    const m = sql.match(/COALESCE\(p_wait_ms, (\d+)\), 100\), (\d+)\)/);
    expect(Number(m?.[1])).toBeLessThanOrEqual(3000);
    expect(Number(m?.[2])).toBeLessThanOrEqual(5000);
  });

  it('표·행 잠금 한도는 호출 전체의 남은 시간을 넘지 않고, 기다릴 수 있는 잠금 바로 앞마다 다시 건다(코덱스 r96·r97)', () => {
    const body = sql.slice(sql.indexOf('FUNCTION exam.mini_mock_lock_budget()'));
    expect(Number(body.match(/:= (\d+) - \(extract\(epoch FROM clock_timestamp\(\) - statement_timestamp\(\)\)/)?.[1])).toBeLessThan(8000);
    expect(sql).toMatch(/FOREACH v_grade IN ARRAY ARRAY\['중1', '중2', '중3'\] LOOP\s+PERFORM exam\.mini_mock_lock_budget\(\);/);
    const budget = 'PERFORM exam.mini_mock_lock_budget();';
    for (const [lock, times] of [
      ['SELECT r.rev INTO v_cal FROM public.mini_mock_calendar_rev r WHERE r.id = 1 FOR SHARE;', 3],
      ['WITH ins AS (', 1], ['SELECT rr.subtype_id INTO v_sub', 1], ['INSERT INTO exam.mini_mock_papers (set_id', 1],
    ] as const) {
      const before = sql.split(lock).slice(0, -1);
      expect(before, lock).toHaveLength(times);
      for (const text of before) expect(text.trimEnd().endsWith(budget), lock).toBe(true);
    }
  });

  it('바뀐 자리를 다시 뽑다 대신할 지문이 없어도, 그 자리가 되살아났으면 changed 다(코덱스 r103)', () => {
    expect(sql).toMatch(/IF p_only_stale AND v_fill_hint = 'no_candidate'\s+AND EXISTS \(SELECT 1 FROM exam\.mini_mock_group_status\(p_set_id\) st WHERE st\.slot = p_slot AND st\.fresh\) THEN\s+RAISE EXCEPTION [^;]*HINT = 'changed';\s+END IF;\s+RAISE;/);
  });

  it('커밋 뒤에는 아무 문장도 없다(적용됐는데 실행기가 실패로 알리지 않게)', () => {
    expect(sql.trimEnd().endsWith('\nCOMMIT;')).toBe(true);
  });
});

/** 자동 확정·다시 뽑기의 달력 판 대조 — 판 행을 잡는 조건·견주는 식을 본문 그대로 본다 */
describe('sql/138 — 미니 모의고사 달력 판 대조', () => {
  const sql = readFileSync(path.resolve(__dirname, '../../../sql/138_mini_mock.sql'), 'utf8');

  /** 함수 하나의 몸 — 공백을 한 칸으로 접는다(줄바꿈·들여쓰기와 무관하게 조건을 견주게) */
  const bodyOf = (name: string) => {
    const start = sql.indexOf(`CREATE OR REPLACE FUNCTION exam.${name}(`);
    expect(start).toBeGreaterThan(-1);
    const end = sql.indexOf('\n$$;', start);
    return sql.slice(start, end).replace(/\s+/g, ' ');
  };
  /**
   * 바깥 분기 하나 — 여는 `IF … THEN` 부터 짝이 맞는 `END IF;` 까지(안쪽 IF 를 센다). 잠금과 거절이 그 분기 **안에** 있는지
   * 블록 통째로 견주게 한다(코덱스 r64 — 시작과 문구만 보면 바깥 END IF 를 앞당겨도 지나갔다)
   */
  const branchOf = (body: string, opener: string) => {
    const start = body.indexOf(opener);
    expect(start).toBeGreaterThan(-1);
    const re = /END IF;|\bIF\b/g;
    re.lastIndex = start + 'IF'.length;
    let depth = 1;
    for (let m = re.exec(body); m; m = re.exec(body)) {
      depth += m[0] === 'END IF;' ? -1 : 1;
      if (depth === 0) return body.slice(start, m.index + m[0].length);
    }
    throw new Error(`짝 없는 IF: ${opener}`);
  };

  it('자동 확정(p_user NULL)은 판 행을 잡고 헤더가 없거나 다르면 거절한다 — 한 분기 안에서(코덱스 r63·r64)', () => {
    const body = bodyOf('mini_mock_confirm');
    expect(branchOf(body, 'IF p_user IS NULL THEN BEGIN v_hdr')).toBe(
      "IF p_user IS NULL THEN BEGIN v_hdr := current_setting('request.headers', true)::jsonb; "
      + 'EXCEPTION WHEN others THEN v_hdr := NULL; END; '
      + 'PERFORM exam.mini_mock_lock_budget(); SELECT r.rev INTO v_cal FROM public.mini_mock_calendar_rev r WHERE r.id = 1 FOR SHARE; '
      + "IF v_cal IS NULL OR v_hdr IS NULL OR jsonb_typeof(v_hdr) <> 'object' "
      + "OR (v_hdr ->> 'x-ara-mini-mock-rev') IS DISTINCT FROM v_cal::text THEN "
      + "RAISE EXCEPTION 'MINI_MOCK_CALENDAR_CHANGED: 쉬는 주·내신 기간·방학이 그 사이 바뀌었어요. 다음 실행에서 기한을 다시 세요.' "
      + "USING ERRCODE = 'P0001', HINT = 'calendar'; END IF; END IF;",
    );
    // 확정(문제지 만들기)보다 먼저 본다
    expect(body.indexOf(`HINT = 'calendar'`)).toBeLessThan(body.indexOf('INSERT INTO exam.problem_papers'));
  });

  it.each(['mini_mock_generate', 'mini_mock_redraw'])('%s 는 판 헤더가 있을 때만 판 행을 잡고 견준다 — 한 분기 안에서(코덱스 r63·r64, a41)', (name) => {
    const body = bodyOf(name);
    expect(branchOf(body, `IF v_hdr IS NOT NULL AND jsonb_typeof(v_hdr) = 'object'`)).toBe(
      "IF v_hdr IS NOT NULL AND jsonb_typeof(v_hdr) = 'object' AND v_hdr ? 'x-ara-mini-mock-rev' THEN "
      + 'PERFORM exam.mini_mock_lock_budget(); SELECT r.rev INTO v_cal FROM public.mini_mock_calendar_rev r WHERE r.id = 1 FOR SHARE; '
      + "IF v_cal IS NULL OR (v_hdr ->> 'x-ara-mini-mock-rev') IS DISTINCT FROM v_cal::text THEN "
      + "RAISE EXCEPTION 'MINI_MOCK_CALENDAR_CHANGED: 쉬는 주·내신 기간·방학이 그 사이 바뀌었어요. 다음 실행에서 기한을 다시 세요.' "
      + "USING ERRCODE = 'P0001', HINT = 'calendar'; END IF; END IF;",
    );
  });

  it('판 대조가 새 한 벌 만들기·초안 판(revision) 대조보다 먼저다', () => {
    const generate = bodyOf('mini_mock_generate');
    expect(generate.indexOf(`HINT = 'calendar'`)).toBeLessThan(generate.indexOf('INSERT INTO exam.mini_mock_sets'));
    // 이미 있는 한 벌은 판과 상관없이 그대로 돌려준다(멱등)
    expect(generate.indexOf(`'created', false`)).toBeLessThan(generate.indexOf(`HINT = 'calendar'`));
    const redraw = bodyOf('mini_mock_redraw');
    expect(redraw.indexOf(`HINT = 'calendar'`)).toBeLessThan(redraw.indexOf(`HINT = 'conflict'`));
  });

});
