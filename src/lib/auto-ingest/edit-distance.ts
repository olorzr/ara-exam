/**
 * 편집 거리(순수 함수) — 두 글을 같게 만드는 데 드는 글자 고침 수. 짧은 글(앞글·선지)에만 쓴다.
 * @param a - 글
 * @param b - 견줄 글
 * @returns 넣기·빼기·바꾸기 수
 */
export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row.push(Math.min(prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), prev[j] + 1, row[j - 1] + 1));
    }
    prev = row;
  }
  return prev[b.length];
}
