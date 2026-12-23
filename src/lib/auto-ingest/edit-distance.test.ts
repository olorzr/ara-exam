import { expect, it } from 'vitest';
import { editDistance } from './edit-distance';

it('넣기·빼기·바꾸기를 센다', () => {
  expect([editDistance('', '가나'), editDistance('은유뻡', '은유법'), editDistance('가나다', '나다'), editDistance('같다', '같다')]).toEqual([2, 1, 1, 0]);
});
