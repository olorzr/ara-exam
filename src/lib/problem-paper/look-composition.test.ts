import { describe, expect, it } from 'vitest';
import type { QuestionType } from '@/types/problem-bank';
import { lookCompositionOf } from './look-composition';

const item = (question_type: QuestionType, choiceCount = 5) => ({
  question_type,
  choices: Array.from({ length: question_type === '객관식' ? choiceCount : 0 }, (_, i) => `선지 ${i + 1}`),
});

describe('lookCompositionOf', () => {
  it('전부 선지 다섯인 객관식이면 오지선다형', () => {
    const composition = lookCompositionOf(Array.from({ length: 20 }, () => item('객관식')));
    expect(composition).toEqual({
      total: 20, objective: 20, written: 0, kindLabel: '오지선다형', summary: '오지선다형 20문항',
    });
  });

  it('선지가 넷인 문항이 하나라도 있으면 선택형', () => {
    const composition = lookCompositionOf([item('객관식'), item('객관식', 4)]);
    expect(composition.kindLabel).toBe('선택형');
    expect(composition.summary).toBe('선택형 2문항');
  });

  it('서술형이 섞이면 둘을 나눠 적는다', () => {
    const composition = lookCompositionOf([item('객관식'), item('객관식'), item('서술형'), item('주관식')]);
    expect(composition).toEqual({
      total: 4, objective: 2, written: 2, kindLabel: '선택·서답형', summary: '선택형 2 · 서답형 2',
    });
  });

  it('객관식이 없으면 서답형', () => {
    expect(lookCompositionOf([item('서술형'), item('주관식')])).toMatchObject({
      kindLabel: '서답형', summary: '서답형 2문항', objective: 0, written: 2,
    });
  });

  it('빈 문제지도 죽지 않는다', () => {
    expect(lookCompositionOf([])).toMatchObject({ total: 0, kindLabel: '오지선다형', summary: '오지선다형 0문항' });
  });
});
