'use client';

import { useState, type ChangeEvent, type KeyboardEvent } from 'react';

/** 칸의 상태 — 깨끗함 · 쳤지만 아직 안 넘김 · 넘긴 값이 거절됨 */
export type CommitFieldStatus = 'clean' | 'pending' | 'invalid';

/** 칸 하나의 상태와 이벤트 */
export interface CommitField {
  value: string;
  /** 마지막으로 넘긴 값이 거절됐는가(규칙에 어긋남) */
  invalid: boolean;
  /** 넣기 잠금에 쓰는 상태 */
  status: CommitFieldStatus;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  onBlur: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
}

/**
 * 치는 동안은 칸 안에만 두고, 칸을 떠나거나 Enter 를 누를 때 넘긴다(Esc 는 처음 값으로).
 * 넘긴 값이 거절되면 `invalid` 로 알리고 친 글은 남긴다 — 고쳐 다시 넘길 수 있게.
 * 처음 값이 바뀌면(넘긴 값이 다듬어짐·다른 칸 때문에 바뀜·저장) 치는 중이 아닐 때만 그 값으로 따라간다 — 칸을 새로
 * 마운트하지 않으므로 Enter 로 넘겨도 초점이 남는다. `resetKey` 가 바뀌면(고친 것 되돌리기·다시 불러오기) 치던 글도 버린다.
 * @param initial - 처음 값
 * @param commit - 넘기기(받아들였으면 true)
 * @param resetKey - 바뀌면 처음 값으로 되돌린다
 * @returns 칸 상태와 이벤트
 */
export function useCommitField(initial: string, commit: (value: string) => boolean, resetKey: unknown = 0): CommitField {
  const [value, setValue] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [base, setBase] = useState({ initial, resetKey });

  // 그리는 중에 처음 값을 따라간다(효과에서 setState 하지 않는 규약)
  if (base.initial !== initial || base.resetKey !== resetKey) {
    const reset = base.resetKey !== resetKey;
    setBase({ initial, resetKey });
    if (reset || (!dirty && !invalid)) {
      setValue(initial);
      setInvalid(false);
      setDirty(false);
    }
  }

  const flush = () => {
    setDirty(false);
    if (value === initial) {
      setInvalid(false);
      return;
    }
    setInvalid(!commit(value));
  };

  return {
    value,
    invalid,
    status: invalid ? 'invalid' : dirty ? 'pending' : 'clean',
    onChange: (e) => {
      setValue(e.target.value);
      setInvalid(false);
      setDirty(true);
    },
    onBlur: flush,
    onKeyDown: (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        flush();
      } else if (e.key === 'Escape') {
        setValue(initial);
        setInvalid(false);
        setDirty(false);
      }
    },
  };
}
