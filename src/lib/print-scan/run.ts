'use client';

import { aiErrorMessage } from '@/lib/ai/errors';
import { AiError, isAiError } from '@/lib/ai/types';
import { FATAL_CODES } from '@/lib/problem-ocr/batch-run';
import { registerBundleWords, skippedWordsReceipt } from '@/lib/print-words/register';
import { probePageOrientation } from '@/lib/page-orientation';
import type { OpenPdf } from '@/lib/pdf/pdfPages';
import type { PrintBundle } from '@/types/print-scan';
import { bundleWordsCategory } from './bundle-plan';
import { readBundle } from './read-bundle';
import type { PrintRunEnv } from './run-env';
import { createSheetForBundle, ensureSchoolMaterial, fetchBundleWordsState, updateBundle } from './save';

/** 읽기가 멈춰 단어 등록을 건너뛴 프린트의 경고 — 다시 등록해도 읽힌 쪽 단어만 들어간다(목록 등록은 읽어 둔 원문을 쓴다) */
export const STOPPED_WORDS_WARNING = '읽기가 멈춰 단어 등록은 하지 않았어요 — 목록에서 단어 등록을 누르면 읽힌 쪽의 단어만 들어가요. 빠진 쪽 단어까지 넣으려면 프린트를 다시 올려 읽어 주세요.';

/**
 * 묶음(= 프린트 한 장) 하나를 읽어 시험지로 만든다 (브라우저 전용).
 *
 * 기출 OCR(`problem-ocr/run.ts`)의 축소판이다 — 같은 묶음 실행기(`runOcrBatches`)를 쓰고
 * 실패를 다루는 규칙도 같다. 다른 점 셋:
 *   ① 결과가 지문·문항이 아니라 **평문 HTML** 이라 병합이 없다(그래서 겹쳐 읽지 않는다).
 *   ② 정답표·크롭이 없다.
 *   ③ 저장 대상이 새 표가 아니라 **개념지** 다.
 *
 * 읽기 자체는 [read-bundle.ts](./read-bundle.ts) 가 맡는다 — 이 파일은 **상태 전이**다.
 */

// 환경 타입은 `run-env.ts` 가 단일 출처다. ⚠️ 여기서 다시 선언하면 `read-bundle` 이
// 이 파일을 값으로 import 하게 되어 순환이 된다(import-cycles 테스트가 잡는다)
export type { PrintRunEnv, PrintRunProgress } from './run-env';

/** 묶음 하나를 끝까지 처리한 결과 */
export interface PrintBundleRunResult {
  /** 만들어진(또는 이미 있던) 시험지 id */
  sheetId: string;
  /** 이 묶음에서 등록된 단어 수 (안 켰거나 못 했으면 0) */
  wordsRegistered: number;
  /**
   * 단어 단계가 **다음 묶음도 같은 이유로 죽을** 오류로 끝났는가(취소·한도·권한).
   * 호출자가 이어 읽기를 멈추는 데 쓴다. 이 값이 있어도 이 묶음의 시험지는 멀쩡하다.
   */
  wordsFatal: AiError | null;
  /** 읽기 경고(빠진 쪽 등)가 붙었는가 — 단어·분류 경고와 가르려고(다음에 할 일이 다르다, 코덱스 11R) */
  readWarned: boolean;
  /** 단어·분류 경고가 붙었는가 — 읽기 경고와 **따로** 센다(둘 다 붙은 프린트도 두 안내를 다 받게, 코덱스 12R) */
  otherWarned: boolean;
  /**
   * 읽기가 **멈춰야 하는 오류**(취소·한도·크레딧 소진·권한)로 남은 쪽을 못 보낸 채 끝났는가.
   * 읽힌 쪽으로 시험지는 만들어졌고 '확인 필요' 경고가 붙는다 — 호출자는 이어 읽기를 멈춘다.
   */
  readFatal: AiError | null;
}

/**
 * 묶음 하나를 읽어 **시험지까지 만든다**. 상태 전이를 책임진다.
 *
 * ⚠️ 어떤 길로 빠져나가도 **'읽는중' 으로 남기지 않는다.** 업로드가 그 상태로 만들어 두고
 *    성공 경로만 상태를 바꾸면, 실패·취소한 묶음이 **영영 돌고 있는 것처럼** 보인다
 *    (기출에서 실제로 겪은 결함이다). 다만 탭이 닫히면 이 `catch` 가 아예 못 돌아서
 *    행이 '읽는중' 으로 남는다 — 그쪽 복구는 [reading-state.ts](./reading-state.ts) 가 맡는다.
 * ⚠️ **일부만 읽힌 것을 성공으로 알리지 않는다.** 배치가 몇 개 실패하거나 본문이 잘려도
 *    살아남은 쪽으로 시험지가 만들어지므로, `onWarnings` 로 그 사실을 함께 올린다.
 *
 * @param bundle - 묶음
 * @param doc - 열어 둔 PDF
 * @param env - 읽기 환경
 * @returns 시험지 id 와 단어 등록 결과
 * @throws 읽기·저장이 실패했을 때 — 읽기가 한도·권한·취소로 멈춘 뒤의 저장 실패면 **그 AI 까닭**을 던진다
 *   (저장 오류는 묶음 경고에 남긴다). 저장 오류만 던지면 호출자가 다음 프린트를 또 부른다(코덱스 5R)
 */
export async function runBundle(
  bundle: PrintBundle,
  doc: OpenPdf,
  env: PrintRunEnv,
): Promise<PrintBundleRunResult> {
  await updateBundle(bundle.id, { status: '읽는중' });
  let sheetId: string;
  let html: string;
  let readFatal: AiError | null = null;
  // 읽기 경고(빠진 쪽 등) — 시험지는 저장됐는데 뒤 기록만 실패해도 실패 경고에 남긴다(코덱스 9R)
  let readWarnings: string[] = [];
  // 단어·분류 경고 — 다음 할 일이 읽기 경고와 달라 따로 든다(코덱스 12R)
  let otherWarned = false;
  // '읽기완료' 를 쓴 판 — 건너뛴 단어 영수증을 그 판일 때만 남긴다(코덱스 24R)
  let readDoneAt = '';
  const noteOther = (warnings: string[]): void => {
    otherWarned = true;
    env.onWarnings?.(warnings);
  };
  try {
    // 읽기 전에 종이를 바로 세운다. 스캔 전체를 한 번에 확인한 값이 있으면 그것을 쓴다.
    const orientation = env.orientation ?? await probePageOrientation(doc, bundle.pages, {
      signal: env.signal,
      onProgress: (done, total) => env.onProgress?.({ phase: 'orient', done, total }),
    });
    const read = await readBundle(bundle, doc, env, orientation);
    readFatal = read.fatal;
    html = read.html;
    const meta = read.meta;
    readWarnings = meta.warnings ?? [];

    // 저장보다 **먼저** 알린다 — 뒤에서 저장이 실패해도 무엇이 모자랐는지는 남아야 한다
    if (meta.warnings && meta.warnings.length > 0) env.onWarnings?.(meta.warnings);

    env.onProgress?.({ phase: 'save', done: 0, total: 1 });
    sheetId = await createSheetForBundle(bundle, html);
    // 카테고리 트리에도 올려 둔다(실패해도 시험지는 멀쩡하다).
    // 못 올렸으면 **말한다** — 시험지는 멀쩡한데 트리에서만 안 보이는 것이 가장 찾기 어렵다
    await ensureSchoolMaterial(bundle, (warning) => noteOther([warning]));

    const saved = await updateBundle(bundle.id, {
      status: '읽기완료',
      ocr_html: html,
      ocr_meta: meta,
      page_paths: bundle.page_paths,
    });
    readDoneAt = saved.updated_at;
    env.onProgress?.({ phase: 'save', done: 1, total: 1 });
  } catch (e) {
    // 읽기가 멈춰야 하는 까닭으로 끝난 뒤 저장이 실패했으면, 호출자에게는 그 까닭을 던진다 —
    // 이 오류 자체가 멈춰야 하는 것이면 그대로
    const stopWith = readFatal && !(isAiError(e) && FATAL_CODES.has(e.code)) ? readFatal : null;
    await updateBundle(bundle.id, {
      status: '실패',
      ocr_meta: {
        pages: [...bundle.pages],
        ranAt: new Date().toISOString(),
        warnings: [
          e instanceof Error && e.message
            ? `읽기가 끝나지 못했어요: ${e.message}`
            : '읽기가 끝나지 못했어요.',
          ...(stopWith ? [`읽기도 도중에 멈췄어요: ${aiErrorMessage(stopWith.code)}`] : []),
          ...readWarnings,
          '목록에서 다시 읽기를 누르면 올려 둔 원본으로 다시 시도합니다.',
        ],
      },
    }).catch(() => {
      // 상태 정리까지 실패하면 어쩔 수 없다 — 원래 오류를 가리지 않는다
    });
    throw stopWith ?? e;
  }

  // ⚠️ 단어 등록은 **위 try/catch 바깥**이다. 시험지는 이미 저장됐고 상태도 '읽기완료' 라,
  //    여기서 무슨 일이 나도 묶음을 '실패' 로 되돌리면 안 된다 — 멀쩡한 시험지가 실패로 보인다.
  //    (`registerBundleWords` 는 던지지 않고 영수증·경고로만 말한다.)
  //    읽기가 한도·권한·취소로 멈췄으면 단어 등록도 같은 이유로 죽는다 — 부르지 않는다
  const words = bundle.register_words && !readFatal
    ? await registerWordsForBundle(bundle, html, { ...env, onWarnings: noteOther })
    : null;
  // 단어 등록을 켰는데 읽기가 멈춰 건너뛰었으면 말한다 — 안 그러면 알림이 빠진 쪽만 안내한다(코덱스 13R)
  if (bundle.register_words && readFatal) {
    // 목록의 단어 등록은 읽어 둔 원문(ocr_html)만 쓴다 — 시험지를 고쳐도 빠진 쪽 단어는 안 들어간다(코덱스 14R)
    // 영수증에도 남겨 목록의 단어 칩이 '단어 등록 실패' 와 그 까닭을 보인다(코덱스 23R) — 다른 탭의 기록은 덮지 않는다
    await saveSkippedWords(bundle, readDoneAt);
    noteOther([STOPPED_WORDS_WARNING]);
  }

  return {
    sheetId,
    wordsRegistered: words?.meta.registered ?? 0,
    wordsFatal: words?.fatal ?? null,
    readWarned: readWarnings.length > 0,
    otherWarned,
    readFatal,
  };
}

/**
 * 건너뛴 단어 등록 영수증을 남긴다(이미 올린 단어 수·카테고리는 그대로) — 다른 탭의 등록 기록은 덮지 않는다.
 * 읽는 동안 다른 탭이 등록을 끝냈으면(영수증 `ranAt` 이 읽기 시작 때와 다름, 코덱스 25R) 남기지 않고,
 * '읽기완료' 뒤 누가 먼저 썼으면 판 대조(`expectUpdatedAt`)로 멈춘다(코덱스 24R).
 * 실패는 삼킨다 — 시험지는 이미 저장됐고 진행 알림의 경고는 그대로 간다.
 * @param bundle - 읽기 시작 때의 묶음
 * @param readDoneAt - '읽기완료' 를 쓴 판
 */
async function saveSkippedWords(bundle: PrintBundle, readDoneAt: string): Promise<void> {
  try {
    const latest = await fetchBundleWordsState(bundle.id);
    if (!latest || latest.updated_at !== readDoneAt) return;
    if ((latest.words_meta?.ranAt ?? null) !== (bundle.words_meta?.ranAt ?? null)) return;
    await updateBundle(bundle.id, {
      words_meta: skippedWordsReceipt(latest.words_meta, STOPPED_WORDS_WARNING),
    }, { expectUpdatedAt: readDoneAt });
  } catch {
    // 먼저 쓴 탭이 있어 멈췄거나(BundleConflictError) 저장 실패 — 덮지 않는 쪽이 낫다
  }
}

/**
 * 이 묶음의 단어를 등록한다.
 *
 * 카테고리와 저장 함수를 **여기서 주입한다** — `print-words` 는 묶음 표를 모르고,
 * 알게 하면 `print-scan` ↔ `print-words` 순환 import 가 된다(import-cycles 테스트가 잡는다).
 *
 * 단어 뽑기는 이미 읽어 낸 **글자만** 다루므로 서버 작업표가 노력을 낮춰 부른다 —
 *    본문 전사만큼 꼼꼼할 이유가 없다.
 * @param bundle - 묶음
 * @param html - 읽어 낸 본문
 * @param env - 읽기 환경
 * @returns 영수증과 치명 오류
 */
async function registerWordsForBundle(
  bundle: PrintBundle,
  html: string,
  env: PrintRunEnv,
) {
  env.onProgress?.({ phase: 'words', done: 0, total: 1 });
  const result = await registerBundleWords({
    bundle,
    html,
    category: bundleWordsCategory(bundle),
    previous: bundle.words_meta,
    persist: async (meta) => { await updateBundle(bundle.id, { words_meta: meta }); },
    signal: env.signal,
    onWarnings: (w) => env.onWarnings?.(w),
  });
  env.onProgress?.({ phase: 'words', done: 1, total: 1 });
  return result;
}
