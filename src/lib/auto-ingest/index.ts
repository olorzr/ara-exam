/**
 * 문제은행 자동 적재(sql/145) — 서버 전용 모음. 브라우저 코드에서 jobs·rpc 를 가져오지 말 것(함수는 service_role 전용).
 */
export * from './types';
export { UUID_RE } from './json-guards';
export {
  parseDraft, draftErrorPart, duplicateWorkPassage, splitWorkPassage, passageOk, problemOk, warningOk, type DraftParseResult,
} from './draft-schema';
export {
  isAutoIngestReason, isAutoIngestState, jobIdentity, parseJobRow, parseReadyCard, parseSuspects, parseSweepCounts,
  parseTransition,
} from './job-row';
export {
  AUTO_INGEST_ACTION_CODES, callAction, callRpc, rpcErrorFailure,
  type AutoIngestActionCode, type AutoIngestCallCode, type AutoIngestErrorCode, type AutoIngestFailure,
  type AutoIngestResult, type AutoIngestRpcClient, type RpcErrorLike,
} from './rpc';
export {
  claimJobs, commitJob, discardJob, failJob, finishDraft, markNotified, readJob, readReadyCard, saveProgress, sweepJobs,
  updateDraft, yieldJob, type JobActor,
} from './jobs';
// 2단계 2부 — 파이프라인·크론(사진 → 초안). 시험 가짜(pipeline-test-kit)는 내보내지 않는다
export * from './runs';
export * from './usage';
export * from './image-fit';
export * from './photos';
export * from './answers';
export * from './source-id';
export * from './areas';
export * from './photo-marks';
export * from './transcribe';
export * from './header';
export * from './proof';
export * from './proof-steps';
export * from './proof-scope';
export * from './section-overlap';
export * from './problem-slot';
export * from './figures';
export * from './draft-warnings';
export * from './draft';
export * from './completeness-scan';
export * from './completeness';
export * from './item-flags';
export * from './draft-fidelity';
export * from './owner-readings';
export * from './owner-checks';
export * from './loose-text';
export * from './loose-diff';
export * from './loose-heads';
export * from './choice-text';
export * from './lost-marks';
export * from './reading-diffs';
export * from './problem-numbers';
export * from './unread';
export * from './body-text';
export * from './content-edits';
export * from './photo-labels';
export * from './quiet-notes';
export * from './passage-boundary';
export * from './proof-apply';
export * from '@/lib/problem-ocr/reading-marks';
export * from './figure-need';
export * from './checks';
export * from './assemble';
export * from './pipeline-steps';
export * from './pipeline';
export * from './cron';
export * from './cron-deps';
// 2단계 3부 — 확인 화면·확인 라우트(초안 → 문제은행). 라우트 시험 가짜(route-test-kit)와 브라우저 전용 review-client
// (authFetch — 로그인 세션을 읽는다)는 내보내지 않는다. 화면은 순수 파일(review-view·review-edits·review-render·draft-edits)을 직접 가져온다
export * from './draft-edits';
export * from './review-view';
export * from './review-edits';
export * from './review-render';
export * from './job-photos';
export * from './bank-assets';
export * from './confirm';
export * from './confirm-lease';
export * from './post-commit-assets';
export * from './route-access';
