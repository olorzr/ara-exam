'use client';

import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { WRONG_BOOK_ROUNDS, wrongCountOf, type WrongBook, type WrongBookRound, type WrongBookStudent } from '@/lib/mini-mock/wrong-book';

interface WrongBookTableProps {
  /** 문항 — 두 학년판에 겹친 문제를 한 번만 센다 */
  items: WrongBook['items'];
  students: readonly WrongBookStudent[];
  /** 묶음의 첫 회차 */
  from: number;
  /** 확정한 회차들 — 아직 확정 전인 회차는 '—' */
  openRounds: ReadonlySet<number>;
  /** 뺀 학생 id */
  excluded: ReadonlySet<string>;
  onToggle: (id: string, checked: boolean) => void;
}

/** 한 회차 칸 */
function RoundCell({ student, round, open }: { student: WrongBookStudent; round: number; open: boolean }) {
  const taken = student.rounds.filter((r) => r.round === round);
  if (!open) return <span className="text-gray-300">—</span>;
  if (taken.length === 0) return <span className="text-gray-400">안 봄</span>;
  return taken.map((r) => (
    <span key={r.grade} className="block">
      <WrongNumbers wrong={r.wrong} />
      {(taken.length > 1 || r.grade !== student.grade) && <span className="ml-1 text-xs text-gray-400">({r.grade}판)</span>}
    </span>
  ));
}

/** 틀린 번호들 — 번호 없이 점수만 있는 성적은 '다 맞음' 과 가른다 */
function WrongNumbers({ wrong }: Pick<WrongBookRound, 'wrong'>) {
  if (wrong === null) return <span className="text-amber-700">번호 없음</span>;
  if (wrong.length === 0) return <span className="text-primary">다 맞음</span>;
  return <span>{wrong.join(', ')}</span>;
}

/**
 * 학생마다 회차별 틀린 번호 — 책을 뽑을 학생을 고른다. 틀린 문항이 없으면 책이 없어 고를 수 없다.
 * @param props - 학생들과 고르기
 * @returns 표
 */
export default function WrongBookTable({ items, students, from, openRounds, excluded, onToggle }: WrongBookTableProps) {
  const rounds = Array.from({ length: WRONG_BOOK_ROUNDS }, (_, i) => from + i);
  return (
    <div className="overflow-x-auto rounded-md border border-gray-200 bg-white">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10"><span className="sr-only">고르기</span></TableHead>
            <TableHead>학생</TableHead>
            <TableHead>반</TableHead>
            {rounds.map((r) => <TableHead key={r}>{r}회</TableHead>)}
            <TableHead className="text-right">틀린 문항</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {students.map((s) => {
            const count = wrongCountOf({ items }, s);
            return (
              <TableRow key={s.id}>
                <TableCell>
                  <Checkbox
                    aria-label={`${s.name} 책 뽑기`} disabled={count === 0}
                    checked={count > 0 && !excluded.has(s.id)} onCheckedChange={(on) => onToggle(s.id, on === true)}
                  />
                </TableCell>
                <TableCell className="font-medium">{s.name} <span className="text-xs text-gray-500">{s.grade}</span></TableCell>
                <TableCell className="text-gray-600">{s.classNames.join(', ') || '—'}</TableCell>
                {rounds.map((r) => <TableCell key={r}><RoundCell student={s} round={r} open={openRounds.has(r)} /></TableCell>)}
                <TableCell className="text-right font-semibold">{count}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
