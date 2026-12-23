/**
 * 문제은행 자동 적재(내신 분석 사진 → 초안 → 확인 → 은행) 타입과 상수.
 * 정본은 sql/145_auto_ingest_jobs.sql — 상태·사유·한도를 바꾸면 그 파일과 함께 고칠 것(types.test 가 대조한다).
 * 상태·사유 글자는 관리자센터 bankIngestStatus.ts 와도 같아야 한다(그쪽이 카드 글을 정한다).
 */

/** 작업 상태(한글, DB CHECK 와 같은 차례) */
export const AUTO_INGEST_STATES = [
  '대기', '진행중', '확인대기', '완료', '건너뜀', '보류', '실패', '취소', '만료', '버림',
] as const;
export type AutoIngestState = (typeof AUTO_INGEST_STATES)[number];

/** 살아 있는 상태 — 분석마다 이 상태의 작업은 하나뿐이다(부분 유니크 인덱스) */
export const AUTO_INGEST_LIVE_STATES = ['대기', '진행중', '확인대기'] as const satisfies readonly AutoIngestState[];

/** 건너뜀·실패 사유 코드(화면 글은 관리자센터가 정한다 — 여기엔 코드만) */
export const AUTO_INGEST_REASONS = [
  'no_school', 'no_year', 'no_exam', 'no_grade', 'already_in_bank', 'no_upload', 'upload_expired',
  'upload_not_analyzed', 'upload_not_owner', 'upload_bound_elsewhere', 'not_staff', 'not_author',
  'header_mismatch', 'auto_ingest_paused', 'owner_left', 'read_failed',
] as const;
export type AutoIngestReason = (typeof AUTO_INGEST_REASONS)[number];

/** 취소의 까닭(DB CHECK 와 같은 차례) — 확인·고치기가 이 코드로 410 을 돌려준다(코덱스 27R·29R) */
export const AUTO_INGEST_CANCEL_REASONS = ['photo_changed', 'analysis_gone'] as const;
export type AutoIngestCancelReason = (typeof AUTO_INGEST_CANCEL_REASONS)[number];

/** 크론이 auto_ingest_fail 로 보낼 수 있는 사유 */
export const AUTO_INGEST_FAIL_REASONS = [
  'read_failed', 'header_mismatch', 'auto_ingest_paused', 'owner_left', 'already_in_bank',
] as const satisfies readonly AutoIngestReason[];
export type AutoIngestFailReason = (typeof AUTO_INGEST_FAIL_REASONS)[number];

/** 정답 근거 — 학생 채점지에서 어떻게 정했는가 */
export const ANSWER_SOURCES = ['맞은 문항의 고른 번호', '고쳐 적은 답', '비움', '선생님 입력'] as const;
export type AnswerSource = (typeof ANSWER_SOURCES)[number];

/** 문항 유형(exam.problems.question_type 과 같다) */
export const DRAFT_QUESTION_TYPES = ['객관식', '서술형', '주관식'] as const;
export type DraftQuestionType = (typeof DRAFT_QUESTION_TYPES)[number];

/** 경고 수준 — block 이 하나라도 있으면 은행에 넣지 못한다 */
export const WARNING_LEVELS = ['info', 'warn', 'block'] as const;
export type WarningLevel = (typeof WARNING_LEVELS)[number];

/** 경고가 가리키는 것 */
export const WARNING_TARGET_KINDS = ['passage', 'problem', 'page'] as const;
export type WarningTargetKind = (typeof WARNING_TARGET_KINDS)[number];

/**
 * 전사 초안의 지문 작품·문항 작품 후보 상한 — 동의어는 서버(finish_draft 의 auto_ingest_canon_works)가 합친 **뒤에** 8편으로
 * 자르므로 전사 단계에선 넉넉히 들고 온다(코덱스 6R, SQL canon_works 의 16 과 같다). 선생님 저장·넣기는 DRAFT_LIMITS(8) 그대로
 */
export const WORK_CANDIDATES_MAX = 16;

/** 초안 한도(sql/145 auto_ingest_draft_error 와 같은 값) */
export const DRAFT_LIMITS = {
  pages: 30,
  pageSide: 20000,
  passages: 80,
  problems: 200,
  warnings: 500,
  figures: 20,
  works: 8,
  workTitles: 8,
  areaPath: 4,
  areaSegment: 60,
  html: 50000,
  choices: 5,
  choiceText: 5000,
  answer: 2000,
  label: 60,
  key: 20,
  order: 999,
  number: 999,
  school: 100,
  subject: 40,
  textbook: 60,
  workTitle: 200,
  workAuthor: 100,
  workLabel: 10,
  warningCode: 60,
  warningMessage: 300,
  targetLabel: 60,
  figureMin: 0.001,
} as const;

/** 임대 15분 · 동시에 2건 · 세 번째 실패에서 멈춤 · 확인 기한 30일(sql/145 와 같다) */
export const LEASE_MINUTES = 15;
export const MAX_ACTIVE_JOBS = 2;
export const MAX_ATTEMPTS = 3;
export const REVIEW_DAYS = 30;

/** 확인 임대 6분(넣기 라우트 maxDuration 300초보다 길게) · 알림은 다섯 번까지(sql/145 와 같다) */
export const CONFIRM_LEASE_MINUTES = 6;
export const NOTIFY_MAX_ATTEMPTS = 5;
/** 커밋 뒤 올리기: 크론은 다섯 번까지 다시 한다(sql/145 auto_ingest_claim_assets 와 같다) */
export const ASSETS_MAX_ATTEMPTS = 5;

/** 그림 자리 — 쪽 크기 대비 0~1 */
export interface DraftFigure { page: number; x: number; y: number; w: number; h: number }

/** 쪽 하나(n 은 1부터 차례대로) */
export interface DraftPage { n: number; width: number; height: number }

/** 지문에 실린 작품 */
export interface DraftWork { label: string; title: string; author: string }

/** 지문 하나 — id 는 은행에 넣을 때 그대로 쓰는 uuid, key 는 문항이 가리키는 짧은 이름 */
export interface DraftPassage {
  id: string;
  key: string;
  order: number;
  label: string;
  html: string;
  pageNo: number;
  areaPath: string[];
  works: DraftWork[];
  figures: DraftFigure[];
}

/** 문항 하나 — 정답이 null 이면 근거는 '비움'(그 역도) */
export interface DraftProblem {
  id: string;
  number: number;
  passageKey: string | null;
  type: DraftQuestionType;
  html: string;
  choices: string[];
  answer: string | null;
  answerSource: AnswerSource;
  points: number | null;
  areaPath: string[];
  pageNo: number;
  figures: DraftFigure[];
  /** 이 문항이 묻는 작품 — 자기 지문 works 의 title 중에서만(지문이 없으면 빈 배열) */
  workTitles: string[];
  /**
   * 인쇄된 서술형·서답형 구역의 문항인가(유형과 따로 — 그 구역의 단답형도 참, 코덱스 12R). 칸이 없으면(옛 초안) 유형이 서술형일
   * 때만 그 구역이다(problem-slot.inEssaySection). sql/145 problem_ok·slot_key 와 짝
   */
  essaySection?: boolean;
}

/** 경고가 가리키는 곳 */
export interface WarningTarget { kind: WarningTargetKind; id?: string; page?: number; label: string }

/** 확인 화면의 '확인할 곳' 하나 */
export interface AutoIngestWarning { code: string; level: WarningLevel; message: string; target?: WarningTarget }

/** 초안 출처 — 작업의 시험 정체와 같아야 한다 */
export interface DraftSource {
  school: string;
  year: number;
  grade: string;
  semester: number;
  examType: string;
  subject: string | null;
  textbook: string | null;
  sourceId: string;
}

/** 초안 전체(작업 행 draft 칸) */
export interface AutoIngestDraft {
  version: 1;
  source: DraftSource;
  pages: DraftPage[];
  passages: DraftPassage[];
  problems: DraftProblem[];
  warnings: AutoIngestWarning[];
}

/** 초안이 어긋난 부분(sql/145 auto_ingest_draft_error 가 내는 코드와 같다) */
export const DRAFT_ERROR_PARTS = [
  'shape', 'version', 'source', 'pages', 'passages', 'problems', 'warnings', 'ids', 'passage_keys', 'numbers', 'passage_ref',
  'work_split', 'work_dupes', 'work_titles',
] as const;
export type DraftErrorPart = (typeof DRAFT_ERROR_PARTS)[number];

/** 작업의 시험 정체(초안 출처 대조용) */
export interface JobIdentity { schoolName: string; year: number; grade: string; semester: number; examType: string }

/** 작업 행(exam.auto_ingest_jobs) — 낙타 표기 */
export interface AutoIngestJob extends Partial<JobIdentity> {
  id: string;
  analysisId: string | null;
  uploadId: string | null;
  ownerId: string;
  subject: string | null;
  sourceId: string | null;
  status: AutoIngestState;
  skipReason: AutoIngestReason | null;
  /**
   * 취소의 까닭 — 사진 칸이 바뀌어 닫혔으면 'photo_changed'(코덱스 27R), 내신 분석을 지워 닫혔으면 'analysis_gone'(29R).
   * 확인·고치기가 그 코드로 410 을 알린다(not_ready 409 대신)
   */
  cancelReason: AutoIngestCancelReason | null;
  leaseUntil: string | null;
  leaseToken: string | null;
  retryAfter: string | null;
  attempts: number;
  batches: Record<string, unknown>;
  /** 모양이 맞는 초안만. 칸은 있는데 모양이 틀렸으면 null + draftInvalid */
  draft: AutoIngestDraft | null;
  draftInvalid: boolean;
  draftRev: number;
  warnings: AutoIngestWarning[];
  notifiedAt: string | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
  /** 넣었지만 쪽 사진·그림을 아직 다 올리지 못했다(커밋 뒤 올리기 — 크론이 이어 한다) */
  assetsPending: boolean;
  /** 크론이 올리기를 시도한 수(ASSETS_MAX_ATTEMPTS 면 멈춤) */
  assetsAttempts: number;
  /** 지금 올리기 권한 토큰(커밋한 라우트는 확인 임대 토큰, 크론은 claim_assets 가 준 것) — 서버 전용, 화면에 내보내지 않는다 */
  assetsToken: string | null;
  /** 올리기 임대 끝(라우트 창·크론 임대) — 다섯 번 다 쓴 뒤에도 이때까진 올리는 중이다 */
  assetsAfter: string | null;
  /** 원장이 올리기를 포기한 시각(auto_ingest_assets_abandon) */
  assetsAbandonedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 초안 준비 DM 카드(auto_ingest_ready_card — 관리자센터 bankDraftCardOf 가 보는 모양) */
export interface ReadyCard {
  status: AutoIngestState;
  ownerId: string;
  schoolName: string;
  year: number;
  grade: string;
  semester: number;
  examType: string;
  problems: number;
  passages: number;
  warnings: number;
}

/** 닮은 작품명 하나(commit 이 멈춘 까닭) */
export interface SimilarTitleSuspect { title: string; similar: string; author: string; reason: string }

/** 정리(sweep) 결과 수 */
export interface SweepCounts { canceled: number; expired: number; retried: number; failed: number }

/** 상태 바뀜 결과(finish·fail) */
export interface JobTransition { status: AutoIngestState; reason: AutoIngestReason | null }
