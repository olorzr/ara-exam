// 지문 이어 읽기 출력 모양 — 화면(continue-passage.ts)과 서버(`/api/ai/draft` 작업표)가 같이 쓴다.
// 'use client' 파일에서 떼어 냈다: 서버 라우트가 클라이언트 모듈을 가져오면 값 대신 참조 껍데기를 받는다.

/** 이어지는 글은 길어야 한 쪽이다 */
export const CONTINUATION_MAX = 12000;

export const CONTINUATION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['html', 'continues', 'has_figure', 'warnings'],
  properties: {
    html: { type: 'string', maxLength: CONTINUATION_MAX },
    continues: { type: 'boolean' },
    has_figure: { type: 'boolean' },
    warnings: {
      type: 'array',
      maxItems: 5,
      items: { type: 'string', maxLength: 300 },
    },
  },
} as const;
