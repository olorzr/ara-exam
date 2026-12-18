import { describe, expect, it } from 'vitest';
import { MAX_TURN_IMAGES } from '../tasks';
import { MAX_IMAGE_CHARS, parseDraftRequest } from './draftRequest';

const IMG = 'data:image/jpeg;base64,AAAA';

describe('parseDraftRequest', () => {
  it('작업·프롬프트·이미지만 받는다', () => {
    expect(parseDraftRequest({ task: 'print_ocr', prompt: '읽어 줘', images: [IMG] }))
      .toEqual({ task: 'print_ocr', prompt: '읽어 줘', images: [IMG] });
    expect(parseDraftRequest({ task: 'passage_quiz', prompt: '만들어 줘' }))
      .toEqual({ task: 'passage_quiz', prompt: '만들어 줘', images: [] });
  });

  it('모르는 작업·빈 프롬프트는 거절한다', () => {
    expect(parseDraftRequest({ task: 'report_comment', prompt: 'x' })).toEqual({ error: 'request_rejected' });
    expect(parseDraftRequest({ task: 'print_ocr', prompt: '  ' })).toEqual({ error: 'request_rejected' });
    expect(parseDraftRequest(null)).toEqual({ error: 'request_rejected' });
  });

  it('글 작업에는 이미지를 못 싣는다 — 값이 몇 배가 된다', () => {
    expect(parseDraftRequest({ task: 'passage_quiz', prompt: 'x', images: [IMG] })).toEqual({ error: 'request_rejected' });
  });

  it('이미지는 data URL 이미지·장수·크기 상한 안이어야 한다', () => {
    expect(parseDraftRequest({ task: 'print_ocr', prompt: 'x', images: ['https://a.com/a.jpg'] }))
      .toEqual({ error: 'request_rejected' });
    expect(parseDraftRequest({ task: 'print_ocr', prompt: 'x', images: Array(MAX_TURN_IMAGES + 1).fill(IMG) }))
      .toEqual({ error: 'context_exceeded' });
    expect(parseDraftRequest({ task: 'print_ocr', prompt: 'x', images: [IMG + 'A'.repeat(MAX_IMAGE_CHARS)] }))
      .toEqual({ error: 'context_exceeded' });
  });

  it('프롬프트가 작업 상한을 넘으면 context_exceeded', () => {
    expect(parseDraftRequest({ task: 'concept_pick', prompt: 'x'.repeat(200_001) })).toEqual({ error: 'context_exceeded' });
  });
});
