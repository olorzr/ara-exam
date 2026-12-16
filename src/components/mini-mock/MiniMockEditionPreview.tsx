'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import ProblemPaperView from '@/components/problem-paper/ProblemPaperView';
import PaperBrokenImagesNotice from '@/components/problem-paper/PaperBrokenImagesNotice';
import PaperLookFontsPending from '@/components/problem-paper/PaperLookFontsPending';
import { useLookFonts } from '@/hooks/useLookFonts';
import { useDocumentImages } from '@/hooks/useDocumentImages';
import { useImagesReady } from '@/hooks/useImagesReady';
import { useSignedImageUrls } from '@/hooks/useSignedImageUrls';
import { imagePathsOf } from '@/lib/problem-paper/blocks';
import { trimmableGroupCount } from '@/lib/problem-paper/trim-works';
import { MINI_MOCK_GRADES, editionQuestionCount, isMiniMockGrade, type MiniMockGrade } from '@/lib/mini-mock/editions';
import { editionItems, previewPaper, type MiniMockPreview } from '@/lib/mini-mock/preview';
import { boxGapCount, figureGapCount, isMiniMockFigurePath } from '@/lib/mini-mock/figure-gaps';

/**
 * 미리보기 준비 열쇠 — 판(revision)이 같아도 내용 지문(token)이 바뀌면(다시 적재·그림 다시 쓰기) 새로 받아 본 뒤에야 연다
 * @param preview - 미리보기
 * @returns 열쇠
 */
export function miniMockReadyKey(preview: Pick<MiniMockPreview, 'id' | 'revision' | 'token'>): string {
  return `${preview.id}:${preview.revision}:${preview.token ?? ''}`;
}

/**
 * [확인 완료]를 여는 열쇠 — 준비 열쇠 + 보는 학년(코덱스 r38). 학년을 바꾼 첫 렌더에 앞 학년의 '준비됨' 이 새 학년에
 * 쓰이지 않게 화면도 지금 학년으로 견준다
 * @param preview - 미리보기
 * @param grade - 보는 학년
 * @returns 열쇠
 */
export function miniMockGradeReadyKey(preview: Pick<MiniMockPreview, 'id' | 'revision' | 'token'>, grade: MiniMockGrade): string {
  return `${miniMockReadyKey(preview)}:${grade}`;
}

/** 미리보기 디자인 — 미니 모의고사는 수능형으로 인쇄한다 */
const PREVIEW_DESIGN = 'exam' as const;

/** 그림 서명·그림 한 장을 기다리는 기한 — 응답이 멈춰도 [다시 시도]가 나오게(코덱스 r98) */
const IMAGE_TIMEOUT_MS = 30_000;

/** 서명을 받는 동안 문서에 줄 빈 지도 — 렌더마다 새로 만들지 않게 하나를 쓴다 */
const NO_URLS: Map<string, string> = new Map();

interface MiniMockEditionPreviewProps {
  preview: MiniMockPreview;
  /** 보는 학년 — 페이지가 회차마다 든다(바꿔 뽑으면 이 컴포넌트를 새로 마운트하므로 여기 두면 중3 으로 돌아간다) */
  grade: MiniMockGrade;
  onGradeChange: (grade: MiniMockGrade) => void;
  /** 세 학년판의 그림을 다 받고 지금 탭이 글꼴까지 그려져 2단 배치를 마쳤는가 — 그전엔 [확인 완료]를 잠근다(못 본 판을 확정하지 않게) */
  /** `readyNow` — [확인 완료]를 누른 순간 다시 묻는다. 그림이 막 바뀌었으면 단추가 잠기기 전이라도 거짓이다 */
  onReadyChange: (key: string, ready: boolean, readyNow: () => boolean) => void;
  /** 회차를 다시 읽는다 — [다시 시도]가 함께 부른다. 연 뒤에 파일이 지워졌으면 같은 주소를 다시 받아도 안 되고, 다시 읽어야
      그 자리가 '바꿔 뽑아 주세요' 로 바뀐다 */
  onRefresh: () => void;
}

/**
 * 확인 전 학년판 미리보기 — 중1·중2·중3 탭, 확정하면 만들어질 문제지와 같은 모양(수능형 2단·번호 1번부터·출처 숨김).
 *
 * '복합 지문은 묻는 작품만' 은 **문제지 화면의 기본값(켜짐)으로 고정**한다(코덱스 r33) — 저장값을 따르면 확인한
 * 선생님이 끈 채 확정했을 때 다른 선생님은 기본값(켜짐)으로 열어 확인 때 못 본 모양을 인쇄한다. 확정 뒤 문제지
 * 화면에서 각자 끄는 것은 그 화면을 보고 고르는 일이라 막지 않는다(끄면 지문이 더 찍힐 뿐 빠지지 않는다).
 *
 * 화면 확인용이라 통째로 `data-no-print` 다 — Cmd/Ctrl+P 로 확인 전 초안이 인쇄되지 않게. 인쇄는 확정한 뒤 문제지
 * 화면에서 한다(그 화면이 그림·글꼴 준비를 지켜 인쇄를 잠근다). 확정한 회차는 이 미리보기 대신 그 문제지를 연다.
 * @param props - 미리보기
 * @returns 탭과 문제지
 */
export default function MiniMockEditionPreview({ preview, grade, onGradeChange, onReadyChange, onRefresh }: MiniMockEditionPreviewProps) {
  const items = useMemo(() => editionItems(preview.groups, grade), [preview.groups, grade]);
  const paper = useMemo(() => previewPaper(preview, grade, items), [preview, grade, items]);
  // 문제지 화면을 처음 여는 선생님이 보는 모양 = 묻는 작품만 켜짐(빼낼 수 있는 지문이 있을 때)
  const trimWorks = useMemo(() => trimmableGroupCount(items) > 0, [items]);
  // 세 학년판의 그림을 다 받아 본다 — [확인 완료]는 세 판을 한꺼번에 만들어서, 지금 탭만 보면 다른 판의 깨진 그림을 모른다.
  // '묻는 작품만' 과 상관없이 **모든** 그림을 본다(코덱스 r31) — 확정 토큰(sql/138 mini_mock_figure_paths)이 스냅샷의
  // 그림 전부를 덮고, 확정 뒤 문제지 화면에서 그 설정을 끄면 숨겨 두었던 그림이 찍힌다
  // 못 쓰는 경로(빈 칸)는 받아 볼 것이 아니라 원본 문제라 아래 figureGaps 가 따로 알린다(코덱스 r110).
  const allPaths = useMemo(() => [...new Set(MINI_MOCK_GRADES.flatMap((g) =>
    imagePathsOf(editionItems(preview.groups, g), { trimWorks: false })))].filter(isMiniMockFigurePath), [preview.groups]);
  const images = useSignedImageUrls(allPaths, IMAGE_TIMEOUT_MS);
  // 경로가 빈 그림 자리는 받을 것이 없어 위 확인에 안 잡힌다 — 자리마다 문항을 한 번씩 센다(세 학년판에 겹치는 지문이 있어
  // 판마다 세면 한 곳이 세 곳이 된다, 코덱스 r109). 본문이 빈 상자(〈보기〉·[A] …)는 안내가 달라 따로 센다
  // (sql/138 mini_mock_boxes_filled 와 같은 판정, 코덱스 r66)
  const { figureGaps, boxGaps } = useMemo(() => {
    const all = preview.groups.flatMap((group) => group.items);
    return { figureGaps: figureGapCount(all), boxGaps: boxGapCount(all) };
  }, [preview.groups]);
  const readyKey = miniMockGradeReadyKey(preview, grade);
  // 내용 지문(token)까지 열쇠에 — 같은 판에서 다시 적재돼도 문서를 새로 마운트해 다시 배치한다
  const documentKey = `${readyKey}:${trimWorks}`;
  const fonts = useLookFonts(PREVIEW_DESIGN, documentKey);
  // 서명만으론 부족하다 — 그림을 실제로 받아 봐야 한다(문제지 화면과 같은 판정). 글꼴도 시트가 아니라 그 판이 청한 조각까지
  // 서명을 다시 받는 동안은 옛 URL 을 어디에도 안 준다 — 멈춘 옛 요청을 다시 부르지 않게(코덱스 r101)
  const imageUrls = images.loading ? NO_URLS : images.urls;
  const loaded = useImagesReady(useMemo(() => [...imageUrls.values()], [imageUrls]), IMAGE_TIMEOUT_MS, images.attempt);
  // 문서에는 받아 본 그림만 준다 — 멈춘 URL 을 문서의 <img> 가 다시 청하면 같은 URL 의 다시 시도가 거기에 묶인다(코덱스 r102)
  const documentUrls = useMemo(() => {
    if (loaded.loading) return NO_URLS;
    if (loaded.failed.length === 0) return imageUrls;
    const failed = new Set(loaded.failed);
    return new Map([...imageUrls].filter(([, url]) => !failed.has(url)));
  }, [imageUrls, loaded.loading, loaded.failed]);
  const resourcesReady = fonts.ready && !images.loading && !loaded.loading;
  // 그림·글꼴이 다 온 순간 문서를 한 번 새로 마운트한다(코덱스 r38) — 엔진은 배치가 바뀔 때만 알려, 자원이 오기 전의
  // 배치 신호를 그대로 믿으면 그 자원으로 다시 배치했다는 신호 없이 [확인 완료]가 열렸다. 새로 마운트한 문서는 자원이
  // 다 온 채로 처음 배치하고 그 결과를 반드시 한 번 알린다(받은 그림은 브라우저 캐시에서 뜬다)
  const viewKey = `${documentKey}${fonts.fallback ? '|fallback' : ''}${resourcesReady ? '|ready' : '|wait'}`;
  // 지금 마운트된 문서의 2단 배치가 한 번이라도 끝났는가(코덱스 r37) — 엔진은 재기 전 한 단으로 본문을 그린다.
  // 문서는 열쇠마다 새로 마운트되므로 '그 열쇠로 배치를 알렸는가' 가 곧 이 판의 배치 완료다
  // 열쇠가 바뀔 때마다 차례를 올려 문서와 배치 완료를 그 차례에 묶는다(코덱스 r97) — 그림을 다시 받으면 '|ready' → '|wait' →
  // 같은 '|ready' 로 돌아와, 열쇠만 견주면 앞서 실패한 문서의 배치 완료가 새 문서의 것으로 쓰였다
  const [view, setView] = useState({ key: viewKey, round: 0 });
  if (view.key !== viewKey) setView({ key: viewKey, round: view.round + 1 });
  const [laidOutRound, setLaidOutRound] = useState<number | null>(null);
  // 문서의 <img> 도 본다 — 미리 받은 응답을 브라우저가 다시 안 쓰면 문서의 그림만 늦거나 실패한다(코덱스 r105)
  const documentRef = useRef<HTMLDivElement>(null);
  const { settled, failed: documentFailed, recheck, settledNow } = useDocumentImages(
    documentRef, view.round, resourcesReady && fonts.sheetsReady, IMAGE_TIMEOUT_MS);
  const handleLayout = useCallback(() => {
    setLaidOutRound((prev) => Math.max(prev ?? 0, view.round));
    recheck();
  }, [view.round, recheck]);
  const brokenCount = images.missing.length + loaded.failed.length + documentFailed.length;
  // 문제 은행에서 바뀐 자리(fresh 거짓 — 파일이 지워졌거나 그림이 아님)만의 그림은 다시 받아도 안 된다. 그 자리는 위 목록이
  // '바꿔 뽑아 주세요' 로 알리고 확인도 막으니 [다시 시도]를 권하지 않는다(코덱스 r111)
  const retryable = useMemo(() => new Set(imagePathsOf(
    preview.groups.filter((group) => group.fresh).flatMap((group) => group.items), { trimWorks: false })), [preview.groups]);
  const goneUrls = new Set([...imageUrls].filter(([path]) => !retryable.has(path)).map(([, url]) => url));
  const retryCount = images.missing.filter((path) => retryable.has(path)).length
    + [...loaded.failed, ...documentFailed].filter((url) => !goneUrls.has(url)).length;
  const ready = resourcesReady && view.key === viewKey && laidOutRound === view.round && settled && brokenCount === 0
    && figureGaps === 0 && boxGaps === 0;
  const readyRef = useRef(ready);
  useLayoutEffect(() => {
    readyRef.current = ready;
    return () => { readyRef.current = false; };
  }, [ready]);
  useEffect(() => {
    const readyNow = () => readyRef.current && settledNow();
    onReadyChange(readyKey, ready, readyNow);
    return () => onReadyChange(readyKey, false, readyNow);
  }, [onReadyChange, readyKey, ready, settledNow]);

  return (
    <section aria-label="학년판 미리보기" className="space-y-3" data-no-print>
      <p className="text-xs text-gray-500">확인용 미리보기예요 — 인쇄는 [확인 완료] 뒤 학년별 문제지를 열어서 해 주세요.</p>
      <Tabs value={grade} onValueChange={(v) => { if (isMiniMockGrade(v)) onGradeChange(v); }}>
        <TabsList>
          {MINI_MOCK_GRADES.map((g) => (
            <TabsTrigger key={g} value={g} className="px-3">
              {g} · {editionQuestionCount(g)}문항
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {trimWorks && (
        <p className="text-xs text-gray-500">
          (가)(나) 지문은 문항이 묻는 작품만 보여요 — 확정한 문제지를 처음 열 때의 모양이에요.
        </p>
      )}
      {retryCount > 0 && <PaperBrokenImagesNotice count={retryCount} onRetry={() => { images.reload(); onRefresh(); }} />}
      {figureGaps > 0 && (
        <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          그림 자리·발문·선지가 비었거나 잘못된 곳이 {figureGaps}곳 있어 확인할 수 없어요 — 그 지문을 [이 지문 바꾸기]로 다시 뽑아 주세요.
        </p>
      )}
      {boxGaps > 0 && (
        <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          본문이 빈 상자(〈보기〉 등)가 {boxGaps}곳 있어 확인할 수 없어요 — 그 지문을 [이 지문 바꾸기]로 다시 뽑아 주세요.
        </p>
      )}
      {!fonts.sheetsReady ? (
        <PaperLookFontsPending />
      ) : (
        <div ref={documentRef} className="overflow-x-auto">
          <ProblemPaperView
            key={`${viewKey}#${view.round}`}
            paper={paper} items={items} imageUrls={documentUrls}
            design={PREVIEW_DESIGN} fontFallback={fonts.fallback} trimWorks={trimWorks} onLayout={handleLayout}
          />
        </div>
      )}
    </section>
  );
}
