import { supabase } from '@/lib/supabase';
import { expandGrammarAncestors } from './grammar-tree';
import { tallyWeightedGrammarCounts } from './grammar-counts';
import {
  collectWorkAuthors, collectWorkKinds, tallyWorkCounts, toWorkFacets,
  type PassageWorkRow, type WorkKind,
} from './work-counts';
import {
  MOCK_EXAM_SOURCE_TYPE, SCHOOL_EXAM_SOURCE_TYPE, schoolExamKey, type SchoolExamFacet,
} from './school-exam-tree';
import { collectSchoolsByLevel } from './school-level';
import { WORKBOOK_SOURCE_TYPE, type SchoolLevel } from './source-form';
import { workbookKey, type WorkbookFacet } from './workbook-tree';
import { parseArchiveFacets, type ArchiveFacetsPayload, type SourceFacetRow } from './facets-payload';
import { cachedArchiveFacets } from './facets-cache';

/**
 * 아카이브 필터 선택지(패싯) 모으기.
 *
 * 재료는 `exam.archive_facets()`(sql/66 → 71 → **정식 정의 sql/121**) **한 번의 호출**로 받는다 — jsonb 하나라
 * PostgREST 1,000행 상한과 무관하고, 한 탭 안에서는 `facets-cache.ts` 가 몇 분 동안 나눠 쓴다.
 * 서버는 캐시 행을 (낡았어도) 그대로 돌려주고, 다시 짓기는 pg_cron 이 1분마다 뒤에서 한다(sql/121 — 예전 sql/71 은
 * 요청 안에서 다시 지어 8초 제한에 잘리고 DB 가 멈췄다, 2026-12-04). 캐시 행이 없으면 55000 이고 아래가 기다린다.
 * `.rpc()` 기본값인 POST 로 부르는 것은 그대로다(facets.test.ts 가 고정 — sql/71 판이 다시 들어와도 GET 이면 못 짓는다).
 *
 * ⚠️ 예전에는 문항 표의 한 열을 1,000행씩 **순서대로** 긁어 여기서 셌다(열마다 19~29번 왕복). 문항이
 *    29,000개가 되자 아카이브가 수 초씩 멈췄고, 안전판(20,000행)에 영역 열이 이미 걸려 있었다
 *    (작품 열도 18,810행으로 코앞이었다 — 걸리면 뒤쪽 문항이 트리·건수에서 **조용히** 빠진다, 2026-10-11).
 *    다시 표를 긁는 길을 만들지 말 것.
 * ⚠️ 서버는 DISTINCT·GROUP BY 개수만 한다. 세는 규칙(문법 조상 펴기·문학/문법/비문학 표결·지은이 다수결)은
 *    여기서 부르는 `grammar-counts.ts`·`work-counts.ts` 가 그대로 맡는다 — SQL 에 거울을 두지 않는다.
 * ⚠️ 평가문제집은 책 만들기에서만 보였다(2026-11-05; 책 만들기는 2026-12-16 에 걷었다). 함수마다 `withWorkbook`(기본 false)을 받고, 서버가 갈라 준
 *    몫(sql/85)을 켜졌을 때만 이어 붙인다 — 받아 온 재료는 그대로라 캐시는 두 화면이 함께 쓴다.
 */

/**
 * 서버 캐시가 아직 없을 때의 오류 코드(sql/121 — 선생님 요청에서는 다시 짓지 않고 곧바로 실패한다).
 * 서버의 1분 cron 이 캐시를 지으므로 잠시 뒤 다시 묻는다 — 말없이 빈 필터로 남지 않게.
 */
export const FACETS_NOT_READY_CODE = '55000';
/** 캐시가 준비되기를 기다리며 다시 묻는 간격 — 처음 몇 번(cron 한두 번이면 지어진다) */
export const FACETS_RETRY_DELAY_MS = 20_000;
/** 처음 간격으로 묻는 횟수 */
export const FACETS_RETRY_FAST = 6;
/** 느린 간격 — 준비 중 오류는 캐시 표 한 행만 보고 곧바로 끝나서 서버 부담이 거의 없다 */
export const FACETS_RETRY_SLOW_MS = 60_000;
/**
 * 느린 간격으로 묻는 횟수 — 합쳐 10분쯤 기다린 뒤 55000 을 그대로 돌려준다.
 * ⚠️ 끝없이 묻지 않는 까닭(코덱스 sql/121 4R): 고리는 부른 화면이 떠나도 돈다. 열린 화면은 `useFacetRevalidate` 가
 *    몇 분마다 다시 읽고 작품 고르기 창은 열 때마다 다시 읽어, 그 뒤에 지어진 캐시도 받는다.
 */
export const FACETS_RETRY_SLOW = 8;

/**
 * RPC 한 번의 기한 — 답이 끝내 안 오면 끊는다.
 * ⚠️ 탭 캐시는 기다리는 약속을 유효 시간이 지나도 돌려주고 기다림 고리는 탭에 하나라, 멈춘 요청 하나가 그 탭의 패싯을
 *    끝까지 묶었다(코덱스 sql/121 5R). 끊으면 실패로 끝나 캐시에서 빠지고 다음 읽기가 새로 묻는다.
 *    캐시만 읽는 RPC 라 정상이면 1초도 안 걸린다.
 * ⚠️ 끊기 신호만으로는 모자란다 — 클라이언트는 fetch 전에 로그인 세션(`auth.getSession`)을 기다리는데 거기서 멈추면
 *    신호가 닿을 fetch 가 아직 없다(코덱스 6R). 그래서 기한이 지나면 기다림 자체를 실패로 끝낸다(fetch 도 끊는다).
 */
export const FACETS_RPC_TIMEOUT_MS = 15_000;

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** 기한을 넘긴 패싯 요청 — 서버 준비 중(55000)과 갈라 다시 묻는 고리를 끝낸다 */
export const FACETS_TIMEOUT_MESSAGE = '필터 목록을 불러오는 데 너무 오래 걸려요. 잠시 뒤 다시 열어 주세요';

/** 패싯 RPC 를 기한을 걸어 부른다 — 기한이 지나면 세션 기다림이든 fetch 든 실패로 끝낸다 */
async function callFacetsRpc() {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(FACETS_TIMEOUT_MESSAGE));
    }, FACETS_RPC_TIMEOUT_MS);
  });
  try {
    return await Promise.race([supabase.rpc('archive_facets').abortSignal(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** 탭이 보일 때까지 기다린다 — 숨긴 탭은 묻지 않는다(횟수도 쓰지 않는다) */
function untilVisible(): Promise<void> {
  if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return Promise.resolve();
  return new Promise<void>((resolve) => {
    const onChange = () => {
      if (document.visibilityState === 'hidden') return;
      document.removeEventListener('visibilitychange', onChange);
      resolve();
    };
    document.addEventListener('visibilitychange', onChange);
  });
}

/**
 * 서버 캐시 준비를 기다리며 다시 묻는 고리 — 탭에 **하나만** 돈다.
 *
 * ⚠️ 탭 캐시는 쓰기 뒤에 무효화되지만(facets-cache.ts) 이미 도는 고리는 멈추지 않는다. 고리를 읽기마다 따로 두면
 *    '쓰기 → 다시 읽기' 를 되풀이할 때마다 1분마다 묻는 고리가 하나씩 쌓였다(코덱스 sql/121 3R). 고리는 매번 서버에
 *    새로 물으므로 쓰기 뒤에 시작한 읽기가 이 고리를 함께 써도 옛 값을 받지 않는다.
 */
let waitingForCache: Promise<ArchiveFacetsPayload> | null = null;

/** 캐시가 준비될 때까지 묻는다 — 빠른 간격 몇 번, 느린 간격 몇 번(합쳐 10분쯤) 뒤에는 마지막 55000 을 던진다 */
async function pollUntilReady(): Promise<ArchiveFacetsPayload> {
  let last: unknown = null;
  for (let attempt = 0; attempt < FACETS_RETRY_FAST + FACETS_RETRY_SLOW; attempt += 1) {
    await wait(attempt < FACETS_RETRY_FAST ? FACETS_RETRY_DELAY_MS : FACETS_RETRY_SLOW_MS);
    await untilVisible();
    const { data, error } = await callFacetsRpc();
    if (!error) return parseArchiveFacets(data);
    if (error.code !== FACETS_NOT_READY_CODE) throw error;
    last = error;
  }
  throw last;
}

/** RPC 를 부르고 응답을 검사한다 — 캐시 준비 중이면 탭에 하나뿐인 기다림 고리에 합류한다 */
async function fetchArchiveFacets(): Promise<ArchiveFacetsPayload> {
  if (waitingForCache) return waitingForCache;
  const { data, error } = await callFacetsRpc();
  if (!error) return parseArchiveFacets(data);
  if (error.code !== FACETS_NOT_READY_CODE) throw error;
  if (!waitingForCache) {
    const loop = pollUntilReady().finally(() => {
      if (waitingForCache === loop) waitingForCache = null;
    });
    waitingForCache = loop;
  }
  return waitingForCache;
}

/** 평가문제집 몫을 이어 붙인다 — 가중치 행이라 같은 집계 함수가 그대로 합친다 */
function withShare<T>(own: readonly T[], share: readonly T[], withWorkbook: boolean): readonly T[] {
  return withWorkbook ? [...own, ...share] : own;
}

/**
 * 아카이브 패싯 재료 — 캐시가 있으면 그것, 없으면 한 번 읽는다.
 * @returns 출처 조합·영역·단원·문법 묶음·작품 묶음·지문 작품 표
 */
export function loadArchiveFacets(): Promise<ArchiveFacetsPayload> {
  return cachedArchiveFacets(fetchArchiveFacets);
}

/** 출처에서 모은 선택지 */
export interface SourceFacets {
  schools: string[];
  years: string[];
  grades: string[];
  /** 교과서(= exam.publishers.name 스냅샷) */
  textbooks: string[];
  /** 학기 ('1학기'·'2학기') */
  semesters: string[];
  /** 기출 트리를 만들 갈래 (학교가 있는 내신기출 + 모의고사, 중복 없음) */
  schoolExams: SchoolExamFacet[];
  /** 평가문제집 책들 (기출 트리의 평가문제집 가지, 중복 없음) */
  workbooks: WorkbookFacet[];
  /** 학교급 → 그 학교급 학년의 출처가 있는 학교들 (학교 칸을 좁힌다) */
  schoolsByLevel: Record<SchoolLevel, string[]>;
}

/** 아직 못 읽었을 때 쓰는 빈 선택지 */
export const EMPTY_SOURCE_FACETS: SourceFacets = {
  schools: [], years: [], grades: [], textbooks: [], semesters: [], schoolExams: [], workbooks: [],
  schoolsByLevel: { 중등: [], 고등: [] },
};

/**
 * 출처 칸에서 실제로 존재하는 값들을 모은다.
 *
 * 기출 트리의 갈래도 **같은 재료**에서 뽑는다 — 서버가 7칸의 서로 다른 조합을 돌려주므로
 * 아래의 중복 제거(`uniq`·`collectSchoolExams`)가 그대로 맞다.
 * ⚠️ 숨길 때는 평가문제집 행을 **먼저** 걷는다 — 평가문제집에만 있는 교과서·학년도가 칸에 남으면 골랐을 때 0건이다.
 * @param withWorkbook - 평가문제집을 보이는 화면인가 (기본 숨김)
 * @returns 학교·학년도·학년·교과서·학기 목록과 기출 갈래
 */
export async function fetchSourceFacets(withWorkbook = false): Promise<SourceFacets> {
  const all = (await loadArchiveFacets()).sources;
  const rows = withWorkbook ? all : all.filter((r) => r.source_type !== WORKBOOK_SOURCE_TYPE);
  const uniq = (values: string[]) => [...new Set(values.filter(Boolean))].sort();
  return {
    schools: uniq(rows.map((r) => r.school_name)),
    years: uniq(rows.map((r) => r.year)).reverse(),
    grades: uniq(rows.map((r) => r.grade)),
    textbooks: uniq(rows.map((r) => r.textbook)),
    semesters: uniq(rows.map((r) => r.semester)),
    schoolExams: collectSchoolExams(rows),
    workbooks: collectWorkbooks(rows),
    schoolsByLevel: collectSchoolsByLevel(rows),
  };
}

/** 내신기출(학교가 있는 것)·모의고사 행에서 기출 트리 갈래를 중복 없이 모은다 */
function collectSchoolExams(rows: readonly SourceFacetRow[]): SchoolExamFacet[] {
  const seen = new Set<string>();
  const out: SchoolExamFacet[] = [];
  for (const row of rows) {
    const isSchool = row.source_type === SCHOOL_EXAM_SOURCE_TYPE && Boolean(row.school_name);
    if (!isSchool && row.source_type !== MOCK_EXAM_SOURCE_TYPE) continue;
    const facet: SchoolExamFacet = {
      source_type: row.source_type, school_name: row.school_name, year: row.year, grade: row.grade,
      semester: row.semester, exam_type: row.exam_type,
    };
    const key = schoolExamKey(facet);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(facet);
  }
  return out;
}

/**
 * 평가문제집 행에서 책(출처 제목)을 중복 없이 모은다 — 패싯은 평가문제집에만 제목을 싣는다(sql/82).
 * @param rows - 패싯 출처 행
 * @returns 책들
 */
export function collectWorkbooks(rows: readonly SourceFacetRow[]): WorkbookFacet[] {
  const seen = new Map<string, WorkbookFacet>();
  for (const row of rows) {
    if (row.source_type !== WORKBOOK_SOURCE_TYPE) continue;
    const facet: WorkbookFacet = {
      source_type: row.source_type, school_name: '', year: row.year, grade: row.grade, semester: row.semester,
      exam_type: '', textbook: row.textbook, title: row.title,
    };
    seen.set(workbookKey(facet), facet);
  }
  return [...seen.values()];
}

/**
 * 경로들을 중복 없이 사전순으로 — 필터 선택지를 만든다.
 * @param paths - 서버가 돌려준 서로 다른 경로들
 * @returns 중복 없는 경로 목록 (한글 사전순)
 */
function sortPaths(paths: readonly string[][]): string[][] {
  const seen = new Set<string>();
  const out: string[][] = [];
  for (const path of paths) {
    const key = path.join(' > ');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(path);
  }
  return out.sort((a, b) => a.join('>').localeCompare(b.join('>'), 'ko'));
}

/** 아카이브에 실제로 있는 작품 하나 */
export interface WorkFacet {
  /** `problems.work_titles` 의 한 원소 (표준 표기) */
  title: string;
  /** 지은이 — 지문에서 가져온다. 모르면 '' */
  author: string;
  /** 이 작품으로 태깅된 문항 수 */
  count: number;
  /** 문학인가 비문학인가 — 지문의 영역(`area_path`)으로 가린다. 모르면 'unknown' */
  kind: WorkKind;
}

/**
 * 아카이브에 쓰인 작품 목록.
 *
 * 개수를 함께 세는 이유: 트리에 '동백꽃 (12)' 로 보여야 어느 작품이 문제 은행에 두툼하게
 * 쌓였는지 한눈에 보인다.
 *
 * ⚠️ **작품명은 문항마다 여러 개다**(`work_titles`, sql/33). `(가)(나)` 지문의 문항은 두 작품
 *    아래에 함께 걸린다 — 파생 문자열(`work_title`)로 세면 `'먼 후일 · 독은 아름답다'` 라는
 *    **가짜 작품 하나**가 트리에 생기고 한 편만 골라서는 그 문항이 안 나온다.
 *
 * 지은이와 갈래(문학/비문학)는 `problems` 에 없다 — 지문(`passages.works`·`area_path`)에서
 * 같은 제목을 찾아 붙인다. 폴더를 지은이로 나누고 문학·비문학으로 가르기 때문이다.
 * 세는 규칙은 `work-counts.ts` 에 있다.
 * @param withWorkbook - 평가문제집 문항까지 세는가 (기본 숨김)
 * @returns 작품 목록 (제목 한글 사전순)
 */
export async function fetchWorkFacets(withWorkbook = false): Promise<WorkFacet[]> {
  const payload = await loadArchiveFacets();
  const counts = tallyWorkCounts(withShare(payload.work_titles, payload.workbook.work_titles, withWorkbook));
  if (counts.size === 0) return [];
  // 지문 표는 (제목, 지은이, 영역) 하나씩이라 지은이 표·갈래 표가 같은 행을 함께 쓴다
  const rows: PassageWorkRow[] = payload.passage_works.map((v) => ({
    works: [{ label: '', title: v.title, author: v.author }],
    area_path: v.area_path,
    n: v.n,
  }));
  return toWorkFacets(counts, collectWorkAuthors(rows), collectWorkKinds(rows));
}

/**
 * 아카이브에 쓰인 영역 경로 목록.
 * @param withWorkbook - 평가문제집 문항까지 보는가 (기본 숨김)
 * @returns 중복 없는 경로 목록
 */
export async function fetchAreaFacets(withWorkbook = false): Promise<string[][]> {
  const payload = await loadArchiveFacets();
  return sortPaths(withShare(payload.area_paths, payload.workbook.area_paths, withWorkbook));
}

/**
 * 아카이브에 쓰인 교과서 단원 경로 목록.
 * @param withWorkbook - 평가문제집 문항까지 보는가 (기본 숨김)
 * @returns 중복 없는 경로 목록
 */
export async function fetchUnitFacets(withWorkbook = false): Promise<string[][]> {
  const payload = await loadArchiveFacets();
  return sortPaths(withShare(payload.unit_paths, payload.workbook.unit_paths, withWorkbook));
}

/** 문법 개념 하나 — 경로와 그 아래(자기 자신 포함) 문항 수 */
export interface GrammarFacet {
  /** 저장 표기 그대로의 경로 ('단어 > 품사 > 명사') */
  path: string;
  /** 이 경로에 걸리는 문항 수 */
  count: number;
}

/**
 * 아카이브에 태깅된 문법 분류와 그 문항 수.
 *
 * 세는 규칙(조상 중복 제거)은 `tallyGrammarCounts` 에 있다. 개수를 함께 세는 이유는
 * 작품 패싯과 같다 — 트리에 '명사 (5)' 로 보여야 어디에 기출이 쌓였는지, 어디가
 * 아직 비었는지 한눈에 보인다.
 *
 * ⚠️ 선택지는 이것으로 만들지 **않는다.** 태깅된 경로만 모으므로 아무도 안 붙인 개념은
 *    영영 안 나온다 — 선택지·트리는 마스터(`GRAMMAR_ALL_PATHS`)에서 만들고 여기 건수를
 *    얹는다. 이 함수는 '얼마나 쌓였나' 만 답한다.
 * @param withWorkbook - 평가문제집 문항까지 세는가 (기본 숨김)
 * @returns 경로와 문항 수 (교재 목차 순서, 마스터에 없는 옛 경로는 뒤로)
 */
export async function fetchGrammarFacets(withWorkbook = false): Promise<GrammarFacet[]> {
  const payload = await loadArchiveFacets();
  const counts = tallyWeightedGrammarCounts(
    withShare(payload.grammar_paths, payload.workbook.grammar_paths, withWorkbook),
  );
  return expandGrammarAncestors([...counts.keys()])
    .map((path) => ({ path, count: counts.get(path) ?? 0 }));
}
