import { fetchPassages, fetchProblemsOfSource, fetchSource } from './source-queries';
import { sortByReadingOrder } from './reading-order';
import { signProblemFiles } from './storage';
import { sourcePagePath } from './storage-paths';
import { sourcePagesPublished } from './exam-view-files';
import type { Passage, Problem, ProblemSource } from '@/types/problem-bank';

/**
 * 검수 화면이 한 번에 읽어 오는 것들.
 *
 * 훅(`useProblemReview`)에서 떼어 둔 이유는 길이뿐이지만, 덕분에 "무엇을 읽는가" 와
 * "읽은 것을 어떻게 들고 있는가" 가 갈렸다.
 */
export interface ReviewData {
  source: ProblemSource | null;
  passages: Passage[];
  problems: Problem[];
  /** Storage 경로 → 서명 URL (원본 대조용 쪽 이미지) */
  pageUrls: Map<string, string>;
}

/**
 * 출처 하나의 검수 자료를 읽는다.
 *
 * ⚠️ 쪽 이미지는 **OCR 이 읽은 쪽까지** 서명한다. 항목이 있는 쪽만 서명하면
 *    정답표 쪽이 빠져 정답을 대조할 수 없고, 이어지는 쪽도 빠진다(합쳐진 지문은
 *    시작 쪽만 들고 있다 — 코덱스 리뷰 4R).
 * ⚠️ 사진 자동 적재 출처는 쪽 사진을 다 올리기 전(`page_count` 0)엔 서명하지 않는다(`sourcePagesPublished` — 옛 쪽 사진이
 *    남은 경로일 수 있다, 자동 적재 코덱스 6R). 그동안 원본 칸은 비어 보인다.
 * @param sourceId - 출처 id
 * @returns 출처·지문·문항과 쪽 이미지 URL
 * @throws 조회 실패 시
 */
export async function loadReviewData(sourceId: string): Promise<ReviewData> {
  const [source, fetched, problems] = await Promise.all([
    fetchSource(sourceId),
    fetchPassages(sourceId),
    fetchProblemsOfSource(sourceId),
  ]);

  // ⚠️ 조회는 `page_no` 다음에 **무작위 UUID** 로 정렬한다. 한 쪽에 지문이 둘이면
  //    화면 차례가 원본과 무관해지고, 그 차례로 '앞 지문에 붙이기' 대상을 고르면
  //    엉뚱한 글에 이어 붙는다 — 되돌릴 수 없는 동작이다
  const passages = sortByReadingOrder(fetched);

  const itemPages = [...passages.map((p) => p.page_no), ...problems.map((q) => q.page_no)];
  const ocrPages = (source?.ocr_meta?.pages ?? []).filter((n) => Number.isInteger(n) && n >= 1);
  const pages = [...new Set([...itemPages, ...ocrPages])]
    .filter((n) => n >= 1)
    .sort((a, b) => a - b);

  const pageUrls = await signSourcePages(sourceId, pages, source);
  return { source, passages, problems, pageUrls };
}

/**
 * 출처의 원본 쪽 이미지를 서명한다 — 검수 화면의 처음 읽기와 '다시 불러오기' 가 같이 쓰는 한 곳.
 * 사진 자동 적재 출처가 쪽 사진을 다 올리기 전(`page_count` 0)이면 서명하지 않는다(`sourcePagesPublished` — 같은 열쇠에
 * 앞 시도의 옛 쪽 사진이 남아 있을 수 있다, 자동 적재 코덱스 6·7R).
 * @param sourceId - 출처 id
 * @param pages - 쪽 번호들
 * @param source - 방금 읽은 출처. 빼면 **지금 출처 행을 다시 읽어** 판정한다(다시 불러오기 — 화면이 연 뒤 올리기가 끝났거나 멈췄을 수 있다)
 * @param shownJob - 다시 읽을 때만: 화면이 보여 주는 출처의 자동 적재 작업 id(아니면 null). 지금 행의 작업이 다르면 서명하지 않는다
 *   (그사이 지워지고 다른 작업이 같은 출처 id 로 들어갔다 — 화면의 문항과 다른 시험의 사진이다, 코덱스 9R)
 * @returns 경로 → 서명 URL (막히거나 출처 행이 없으면 빈 지도)
 * @throws 조회·서명 실패 시
 */
export async function signSourcePages(
  sourceId: string,
  pages: readonly number[],
  source?: Pick<ProblemSource, 'page_count' | 'ocr_meta'> | null,
  shownJob?: string | null,
): Promise<Map<string, string>> {
  const current = source === undefined ? await fetchSource(sourceId) : source;
  // 출처 행이 없으면(지워짐) 서명하지 않는다 — 저장소의 쪽 열쇠는 남아 버린 시도의 옛 사진일 수 있다(코덱스 8R)
  if (current === null || !sourcePagesPublished(current)) return new Map<string, string>();
  const job = autoIngestJobOf(current);
  if (shownJob !== undefined && job !== shownJob) return new Map<string, string>();
  // 자동 적재 출처는 올린 쪽 수 안만 — 그 밖의 열쇠는 앞 시도가 남긴 사진일 수 있다(코덱스 9R)
  const allowed = job === null ? pages : pages.filter((n) => n >= 1 && n <= current.page_count);
  return signProblemFiles(allowed.map((n) => sourcePagePath(sourceId, n)));
}

/**
 * 출처의 자동 적재 작업 id — 사진 자동 적재로 들어온 출처가 아니면 null.
 * @param source - 출처
 * @returns 작업 id 또는 null
 */
export function autoIngestJobOf(source: Pick<ProblemSource, 'ocr_meta'> | null): string | null {
  const job = source?.ocr_meta?.auto_ingest?.job;
  return typeof job === 'string' && job !== '' ? job : null;
}
