import type { ProblemPaper } from '@/types/problem-bank';

interface PaperPickMetaProps {
  paper: Pick<ProblemPaper, 'title' | 'total_questions' | 'source_labels' | 'created_at'>;
  /** 만든 선생님 이름 — 다른 선생님 것을 볼 때만 준다 */
  creator?: string;
  /** 제목 뒤에 붙일 말 — 장 고르기 창의 ' · 담김' */
  titleSuffix?: string;
}

/**
 * 고르기 창(담긴 문항 빼기 · 장 담기)의 문제지 한 줄 글 — 제목 / 만든 선생님 · 문항 수 · 만든 날 / 첫 출처 외 N곳.
 *
 * 원장님(2026-11-29): "설명 너무 길어가지고 … 스크롤도 옆으로 가 있고 걍 개노답 모달". 예전엔 출처를 전부 쉼표로 이어
 * 줄바꿈 금지(`truncate`) 한 줄에 찍어(문제지 하나에 최대 46곳·1,064자) 그 줄의 최소 폭이 창을 옆으로 밀었다.
 * ⚠️ 체크박스 `<label>`·`<button>` 안에 들어가므로 **글(span)만** 둔다 — 펼치기 단추를 넣으면 단추 안 단추가 된다.
 *    전체 출처는 문제지 목록 화면에서 펼쳐 본다(`PaperSourceSummary`).
 * ⚠️ 말줄임·줄바꿈 금지를 쓰지 않는다 — 긴 제목은 비상 줄바꿈으로 꺾는다(띄어쓰기 없는 제목이 창을 넓히지 않게).
 */
export default function PaperPickMeta({ paper, creator, titleSuffix }: PaperPickMetaProps) {
  const [first, ...rest] = paper.source_labels;
  return (
    <span className="block min-w-0 flex-1">
      <span className="block text-sm font-medium break-keep [overflow-wrap:anywhere] text-gray-900">
        {paper.title}{titleSuffix}
      </span>
      <span className="block text-xs text-gray-500">
        {creator && `${creator} 선생님 · `}
        {paper.total_questions}문항 · {new Date(paper.created_at).toLocaleDateString('ko-KR')}
      </span>
      {first && (
        <span className="block text-xs break-keep [overflow-wrap:anywhere] text-gray-500">
          {first}{rest.length > 0 && ` 외 ${rest.length}곳`}
        </span>
      )}
    </span>
  );
}
