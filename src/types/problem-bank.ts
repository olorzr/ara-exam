/**
 * 기출 문제 은행 타입 (sql/17_problem_bank.sql 미러).
 *
 * 분류 텍스트는 `categories` 관례를 따라 **빈 문자열이 "미지정"** 이다(NULL 아님).
 * 표시값 '미지정' ↔ 저장값 '' 변환은 `src/lib/external-category.ts` 한 곳에서만 한다.
 */
import type { PaperOmrCard } from '@/lib/problem-paper/omr-card-advice';

import type { OcrWarning } from '@/lib/problem-ocr/warnings';

/** 업로드한 원본 문서의 종류 */
export type ProblemSourceType = '내신기출' | '모의고사' | '문제집' | '프린트' | '평가문제집';

/** 출처 처리 단계. 업로드 → 추출중(OCR) → 검수중 → 완료 */
export type ProblemSourceStatus = '업로드' | '추출중' | '검수중' | '완료';

/** 문항 유형 */
export type QuestionType = '객관식' | '주관식' | '서술형';

/** 인쇄 방식. 'image' 면 본문 HTML 대신 잘라 둔 영역 이미지를 싣는다 */
export type RenderMode = 'text' | 'image';

/** 문항 검수 상태 */
export type ProblemStatus = '초안' | '검수완료';

/** 페이지 대비 정규화(0~1) 영역 좌표 */
export interface Bbox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** OCR 실행 기록. 감사 로그 대신 출처 행에 남긴다(대량 INSERT 감사를 피하려고) */
export interface OcrMeta {
  model?: string | null;
  effort?: string | null;
  /** 읽은 쪽 번호들 */
  pages?: number[];
  batches?: number;
  /** 실패한 묶음을 쪽 단위로 다시 읽은 횟수 — "왜 오래 걸렸나"를 설명한다 */
  retries?: number;
  /**
   * PDF 에 박힌 글자를 참고로 썼는가 — 'layer'(모든 쪽)·'partial'(일부)·'none'(스캔본).
   * 검수 화면이 "글자 데이터를 썼으니 오독이 적다" 를 알리는 데 쓴다.
   */
  textSource?: 'layer' | 'partial' | 'none';
  durationMs?: number;
  imagesSent?: number;
  /**
   * 확인이 필요한 것들.
   *
   * ⚠️ 옛 출처에는 **문자열**이 들어 있다(대상 개념이 생기기 전에 저장된 행). 화면은
   *    두 모양을 모두 그려야 한다 — 객체만 받으면 옛 출처의 경고가 통째로 사라진다.
   */
  warnings?: OcrWarning[];
  /** 별도로 올린 답지 파일 수(사진이면 장수, PDF 면 쪽 수) — 검수 화면 요약용 */
  answerKeyFiles?: number;
  /** 실행 시각 (ISO) */
  ranAt?: string;
  /**
   * 내신 분석 사진으로 만든 초안을 선생님이 확인해 넣은 출처(sql/145 auto_ingest_commit, 2026-12-23) — 작업 id·확인한 사람·
   * 문항 번호 → 정답 근거. 이 열쇠가 있으면 기출 공유가 가져가지 않는다. 목록은 '사진 전사' 꼬리표를 단다.
   */
  auto_ingest?: { job: string; confirmedBy: string; answerSources?: Record<string, string> | null };
}

/** 업로드한 원본 문서 1건 */
export interface ProblemSource {
  id: string;
  source_type: ProblemSourceType;
  title: string;
  school_name: string;
  /**
   * 관리자시스템 `public.schools.id` 스냅샷. FK 가 아니다 —
   * 학교가 지워져도 기출은 남아야 하므로. 표시·필터는 계속 `school_name` 을 쓴다.
   */
  school_id: string | null;
  year: string;
  grade: string;
  semester: string;
  /** '' | '중간' | '기말' */
  exam_type: string;
  /** 문제집이면 출판사, 모의고사면 주관(교육청·평가원) */
  publisher: string;
  /** 교과서 = `exam.publishers.name` 이름 스냅샷. '' 는 미지정 */
  textbook: string;
  /** Storage 경로(버킷 exam-problem-bank 기준). 업로드 실패 시 '' */
  file_path: string;
  /**
   * 별도로 올린 답지 파일 경로들(`sources/{id}/answer-key/{n}.pdf|jpg`).
   * 원본 PDF 안에 붙어 있던 정답표 쪽은 여기가 아니라 `ocr_meta.pages` 에 있다.
   */
  answer_key_paths: string[];
  page_count: number;
  status: ProblemSourceStatus;
  ocr_meta: OcrMeta;
  notes: string;
  user_id: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * 지문에 실린 작품 한 편.
 *
 * `(가) 진달래꽃 – 김소월 / (나) 엄마 걱정 – 기형도` 처럼 한 지문에 여러 편이 실리므로
 * **작품은 낱개**다(sql/33). 작품 트리·필터·참고자료 찾기가 전부 이 낱개를 본다.
 */
export interface PassageWork {
  /** 시험지의 구분 표시 — 괄호 없이 '가'·'나'. 없으면 '' */
  label: string;
  /** 작품명 / 글 제목 (표준 표기) */
  title: string;
  /** 지은이. 모르면 '' */
  author: string;
}

/** 여러 문항이 공유하는 지문 */
export interface Passage {
  id: string;
  source_id: string;
  /** 시험지에 인쇄된 머리글 범위 ('[1~3]') */
  label: string;
  /**
   * 이 지문에 실린 작품들 — **작품 축의 원본**이다(sql/33).
   * (가)(나) 지문이면 두 편이 들어 있다.
   */
  works: PassageWork[];
  /**
   * 작품명 파생 문자열 (`works` 의 제목을 ' · ' 로 이은 값).
   * ⚠️ **DB 트리거가 채운다 — 앱에서 보내지 말 것**(`search_text` 와 같은 계약).
   *    읽기 전용으로는 계속 쓴다(인쇄 라벨·지문 고르기·참고자료 신호).
   */
  title: string;
  /** 지은이 파생 문자열 (중복 없이 ' · ' 로 이은 값). 트리거가 채운다 */
  author: string;
  html: string;
  page_no: number;
  bbox: Bbox | null;
  image_path: string;
  /**
   * 본문 제자리에 끼울 그림들 (Storage 경로, 1-based).
   * `html` 의 `<figure data-figure="n">` 과 **순번으로 짝을 이룬다**.
   * 못 만든 자리는 빈 문자열 — 압축하면 번호가 어긋나 엉뚱한 그림이 그려진다.
   */
  figure_paths: string[];
  render_mode: RenderMode;
  /** ara-system 영역 분류 마스터의 **이름 경로 스냅샷**(id 아님) */
  area_path: string[];
  /** 교과서 단원의 이름 경로 스냅샷 [대단원, 소단원] (최대 2단). 문항의 unit_path 와 같은 규약 */
  unit_path: string[];
  user_id: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

/** 문항 */
export interface Problem {
  id: string;
  source_id: string;
  passage_id: string | null;
  /** 원본 시험지의 문항 번호. 문제지로 조합하면 1..N 으로 다시 매긴다 */
  number: number | null;
  question_type: QuestionType;
  stem_html: string;
  /** 선지 본문 (①~⑤ 기호는 렌더에서 붙인다). 주관식·서술형은 빈 배열 */
  choices: string[];
  /** 객관식은 '1'~'5', 그 밖은 자유 텍스트. '' = 미입력 */
  answer: string;
  /**
   * 배점.
   * ⚠️ 2026-09-08 부터 **읽지도 보여 주지도 않는다** — OCR 이 채우지 않고 화면·인쇄에도
   *    나오지 않는다. 옛 행의 값을 잃지 않으려고 컬럼과 타입만 남겨 둔 자리다.
   */
  score: number | null;
  explanation_html: string;
  area_path: string[];
  /**
   * 교과서 단원의 **이름 경로 스냅샷** [대단원, 소단원] (최대 2단).
   * 마스터(`exam.major_chapters`/`sub_chapters`)의 id 가 아니다 — area_path 와 같은 이유로,
   * 마스터에서 이름이 바뀌거나 지워져도 이미 태깅한 문항이 흔들리면 안 된다.
   */
  unit_path: string[];
  /**
   * 문법 분류의 **이름 경로 스냅샷 목록**. 원소 하나가 경로 하나이고 `' > '` 로 잇는다
   * (예: `['단어 > 품사 > 명사', '문장 > 문법 요소 > 피동 표현']`).
   * ⚠️ area_path·unit_path 와 **모양이 다르다** — 그쪽은 배열 하나가 경로 하나라 한 개만
   *    붙지만, 수능 문법 문항은 개념 두셋을 걸친다. 마스터는 코드 상수(grammar-tree.ts).
   */
  grammar_paths: string[];
  /**
   * 이 문항이 묻는 작품명들 — **작품 축의 원본**이다(sql/33).
   *
   * ⚠️ **비워 보내면 '이 지문 전체'** 라는 뜻이고, DB 트리거가 그 자리에서 딸린 지문의
   *    작품 목록으로 채운다. 그래서 저장된 값은 늘 명시적이다.
   *    `(나)의 화자는` 처럼 한 편만 묻는 문항은 그 한 편만 들고 있고, 지문 쪽 작품명이
   *    바뀌어도 그 좁힘은 보존된다.
   * ⚠️ 지문에 작품이 **새로 붙을 때** 따라가는 것은 작품이 **두 편 이상**이던 지문에서
   *    전체를 묻던 문항뿐이다 — 한 편뿐이던 지문에서는 '전체' 와 '좁힘' 이 구별되지 않아,
   *    따라가게 두면 한 편만 묻던 문항이 말없이 넓어진다(sql/33).
   */
  work_titles: string[];
  /**
   * `work_titles` 를 ' · ' 로 이은 파생 문자열.
   * ⚠️ **DB 트리거가 채운다 — 앱에서 보내지 말 것.** 검색 평문·인쇄 스냅샷이 이 값을 쓴다.
   */
  work_title: string;
  /**
   * **딸린 지문**의 대영역(`passages.area_path[1]`, 지문이 없으면 `''`) — 지문 쪽 값의 복제다(sql/67).
   * '문학·독서 지문 없는 문법 문항' 필터가 이 칸으로 거른다(solo-filter.ts).
   * ⚠️ **DB 트리거가 채운다 — 앱에서 보내지 말 것.** 보내도 덮인다.
   */
  passage_area: string;
  tags: string[];
  page_no: number;
  bbox: Bbox | null;
  image_path: string;
  /**
   * 본문 제자리에 끼울 그림들 (Storage 경로, 1-based).
   * `stem_html` 의 `<figure data-figure="n">` 과 **순번으로 짝을 이룬다**.
   */
  figure_paths: string[];
  render_mode: RenderMode;
  status: ProblemStatus;
  verified_by: string | null;
  verified_at: string | null;
  /** 검색용 평문. DB 트리거가 채운다 — 앱에서 보내지 말 것 */
  search_text: string;
  user_id: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

/** 문제지 인쇄 설정. RPC 가 화이트리스트로 재조립한 값만 저장된다 */
export interface PaperSettings {
  columns: 1 | 2;
  /**
   * @deprecated 배점을 인쇄하지 않는다(2026-09-08). 렌더러는 이 값을 보지 않는다.
   * DB RPC `create_problem_paper` 가 저장할 때마다 이 키를 화이트리스트로 다시 조립하고
   * 이미 만든 문제지에 `true` 가 들어 있어, 타입에서 빼면 저장된 행과 어긋난다.
   */
  showScore: boolean;
  showSource: boolean;
  /**
   * OMR(90A) 채점 문제지인가 — 켜면 저장 직후 학원 성적 시스템에 시험으로 등록되고
   * 인쇄물에 답안지 안내가 붙는다(2026-09-29, sql/54). 기본 **꺼짐**.
   * ⚠️ 만들 때만 정한다 — 고치기(sql/103)도 이 값은 저장값 그대로 둔다. 문항·순서는 채점 전까지 고칠 수 있다.
   */
  omr: boolean;
  /** 고른 OMR 카드(sql/122) — 없으면 옛 문제지 = 90A. `omr` 이 켜졌을 때만 있다 */
  omrCard?: PaperOmrCard;
}

/** 조합한 문제지 */
export interface ProblemPaper {
  id: string;
  title: string;
  settings: PaperSettings;
  source_labels: string[];
  total_questions: number;
  user_id: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

/** 문제지 항목의 지문 스냅샷 */
export interface PaperPassageSnapshot {
  id: string;
  label: string;
  /** 작품명 파생 문자열. ⚠️ 스냅샷은 굳은 값이라 **여러 편이면 ' · ' 로 이어져 있다** */
  title: string;
  author: string;
  html: string;
  render_mode: RenderMode;
  image_path: string;
  /**
   * 지문 본문에 끼운 그림들.
   * ⚠️ **선택값이다** — sql/23 이전에 만든 문제지의 스냅샷에는 이 키가 없다.
   */
  figure_paths?: string[];
  /**
   * 지문에 실린 작품들 — (가)(나) 구역 표시(`label`)까지. 묻지 않는 구역을 빼고 인쇄하는 데 쓴다
   * (problem-paper/trim-works.ts).
   * ⚠️ **선택값이다** — sql/68(2026-10-11) 전에 만든 문제지에는 없고, 그때는 지문 전체를 인쇄한다.
   */
  works?: PassageWork[];
}

/** 문제지 항목의 출처 스냅샷 (머리말 표시용) */
export interface PaperSourceSnapshot {
  source_type: ProblemSourceType;
  title: string;
  school_name: string;
  year: string;
  grade: string;
  /**
   * 학기.
   *
   * ⚠️ **옵셔널이다** — sql/35(2026-09-20) 전에 만든 문제지의 스냅샷에는 이 키가 없다.
   *    스냅샷은 불변이라 옛 문제지는 앞으로도 학기 없이 인쇄된다.
   */
  semester?: string;
  exam_type: string;
  publisher: string;
}

/**
 * 문제지 항목의 본문 스냅샷.
 * 원본 문항을 고치거나 지워도 이미 만든 문제지는 이 값으로 계속 인쇄된다
 * (exam_words 와 같은 규약). 문제지를 고쳐도(sql/103) 남긴 항목의 스냅샷은 그대로이고 새로 담은 항목만 새로 굳힌다.
 */
export interface PaperItemSnapshot {
  number: number | null;
  question_type: QuestionType;
  stem_html: string;
  choices: string[];
  answer: string;
  score: number | null;
  explanation_html: string;
  area_path: string[];
  work_title: string;
  /**
   * 이 문항이 묻는 작품 목록 — `work_title` 은 이것을 ' · ' 로 이은 파생 문자열이다.
   * ⚠️ **선택값이다** — sql/68(2026-10-11) 전에 만든 문제지에는 없다(쓰는 쪽이 `work_title` 로 물러선다).
   */
  work_titles?: string[];
  render_mode: RenderMode;
  image_path: string;
  figure_paths: string[];
  passage: PaperPassageSnapshot | null;
  source: PaperSourceSnapshot;
  /** 출처 대신 찍을 말('1회 3번') — 미니 모의고사 오답 모음집이 그릴 때만 붙인다. **DB 스냅샷에는 없다** */
  origin_label?: string;
}

/** 문제지에 담긴 항목 한 개 */
export interface ProblemPaperItem {
  id: string;
  paper_id: string;
  order_index: number;
  /** 원본이 지워지면 null 이 된다(스냅샷은 남는다) */
  problem_id: string | null;
  passage_id: string | null;
  snapshot: PaperItemSnapshot;
  created_at: string;
}
