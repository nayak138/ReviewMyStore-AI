import { useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";

type GameKey = "tic_tac_toe" | "memory_match";

function TicTacToe({
  onStart,
  onComplete,
}: {
  onStart?: (game: GameKey) => void;
  onComplete?: (game: GameKey) => void;
}) {
  const [board, setBoard] = useState<(string | null)[]>(Array(9).fill(null));
  const [turn, setTurn] = useState("X");
  const turnRef = useRef("X");
  const boardRef = useRef(board);
  const winnerRef = useRef<string | null>(null);
  const startedRef = useRef(false);
  const completedRef = useRef(false);
  const winner = (() => {
    for (const [a, b, c] of [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]) {
      if (board[a] && board[a] === board[b] && board[b] === board[c]) return board[a];
    }
    return null;
  })();
  const play = (index: number) => {
    if (boardRef.current[index] || winnerRef.current) return;
    if (!startedRef.current) {
      startedRef.current = true;
      onStart?.("tic_tac_toe");
    }
    const next = [...boardRef.current];
    next[index] = turnRef.current;
    boardRef.current = next;
    for (const [a, b, c] of [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]) {
      if (next[a] && next[a] === next[b] && next[b] === next[c]) winnerRef.current = next[a];
    }
    if (!completedRef.current && (winnerRef.current || next.every(Boolean))) {
      completedRef.current = true;
      onComplete?.("tic_tac_toe");
    }
    setBoard(next);
    turnRef.current = turnRef.current === "X" ? "O" : "X";
    setTurn(turnRef.current);
  };
  const reset = () => {
    const empty = Array(9).fill(null);
    boardRef.current = empty;
    winnerRef.current = null;
    startedRef.current = false;
    completedRef.current = false;
    turnRef.current = "X";
    setBoard(empty);
    setTurn("X");
  };
  return (
    <section className="rounded-2xl border border-[#dce2d9] bg-[#f7f7f0] p-5 sm:p-6" aria-labelledby="tic-tac-toe-heading">
      <div className="flex items-start justify-between gap-3"><div><h2 id="tic-tac-toe-heading" className="cafe-display text-2xl text-[#36564e]">Tic-tac-toe</h2><p className="mt-1 text-xs text-[#71827b]">A quick, local two-player game.</p></div><button type="button" onClick={reset} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold text-[#527a70] hover:bg-[#e5ece2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="button-reset-tic-tac-toe"><RotateCcw className="h-3.5 w-3.5" /> Reset</button></div>
      <p className="my-4 text-center text-sm font-semibold text-[#36564e]" aria-live="polite" data-testid="status-tic-tac-toe">{winner ? `${winner} wins` : board.every(Boolean) ? "It’s a draw" : `${turn} to play`}</p>
      <div className="mx-auto grid max-w-[260px] grid-cols-3 gap-2">{board.map((cell, i) => <button key={i} type="button" disabled={!!cell || !!winner} onClick={() => play(i)} aria-label={`Square ${i + 1}${cell ? `, ${cell}` : ", empty"}`} className="aspect-square rounded-xl border border-[#d6ded4] bg-[#fbfaf5] text-3xl font-semibold text-[#36564e] hover:bg-[#edf3e9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70] disabled:cursor-default" data-testid={`button-tic-tac-toe-square-${i}`}>{cell}</button>)}</div>
    </section>
  );
}

function createDeck() {
  return [..."AABBCCDDEEFFGGHH"].sort(() => Math.random() - 0.5);
}

function MemoryMatch({
  onStart,
  onComplete,
}: {
  onStart?: (game: GameKey) => void;
  onComplete?: (game: GameKey) => void;
}) {
  const [deck, setDeck] = useState(createDeck);
  const [open, setOpen] = useState<number[]>([]);
  const [matched, setMatched] = useState<number[]>([]);
  const openRef = useRef<number[]>([]);
  const matchedRef = useRef<number[]>([]);
  const startedRef = useRef(false);
  const completedRef = useRef(false);
  const locked = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);
  const reveal = (index: number) => {
    if (locked.current || openRef.current.includes(index) || matchedRef.current.includes(index)) return;
    if (!startedRef.current) {
      startedRef.current = true;
      onStart?.("memory_match");
    }
    const next = [...openRef.current, index];
    openRef.current = next;
    setOpen(next);
    if (next.length !== 2) return;
    locked.current = true;
    const isMatch = deck[next[0]] === deck[next[1]];
    if (isMatch) {
      matchedRef.current = [...matchedRef.current, ...next];
      setMatched(matchedRef.current);
      if (!completedRef.current && matchedRef.current.length === 16) {
        completedRef.current = true;
        onComplete?.("memory_match");
      }
    }
    const timer = window.setTimeout(() => {
      openRef.current = [];
      setOpen([]);
      locked.current = false;
    }, isMatch ? 450 : 750);
    timers.current.push(timer);
  };
  const reset = () => {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
    openRef.current = [];
    matchedRef.current = [];
    startedRef.current = false;
    completedRef.current = false;
    locked.current = false;
    setDeck(createDeck());
    setOpen([]);
    setMatched([]);
  };
  return (
    <section className="rounded-2xl border border-[#dce2d9] bg-[#f7f7f0] p-5 sm:p-6" aria-labelledby="memory-match-heading">
      <div className="flex items-start justify-between gap-3"><div><h2 id="memory-match-heading" className="cafe-display text-2xl text-[#36564e]">Memory Match</h2><p className="mt-1 text-xs text-[#71827b]">Find all eight pairs in this 4 × 4 grid.</p></div><button type="button" onClick={reset} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold text-[#527a70] hover:bg-[#e5ece2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="button-reset-memory-match"><RotateCcw className="h-3.5 w-3.5" /> Reset</button></div>
      <p className="my-4 text-center text-sm font-semibold text-[#36564e]" aria-live="polite" data-testid="status-memory-match">{matched.length === 16 ? "All pairs found" : `${matched.length / 2} of 8 pairs found`}</p>
      <div className="mx-auto grid max-w-[320px] grid-cols-4 gap-2">{deck.map((value, i) => { const shown = open.includes(i) || matched.includes(i); return <button key={i} type="button" aria-label={`Card ${i + 1}${shown ? `, ${value}` : ", hidden"}`} aria-pressed={shown} onClick={() => reveal(i)} className={`aspect-square rounded-xl border text-xl font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70] ${shown ? "border-[#b8cbb8] bg-[#e5ece2] text-[#36564e]" : "border-[#d6ded4] bg-[#fbfaf5] text-[#789185] hover:bg-[#edf3e9]"}`} data-testid={`button-memory-card-${i}`}>{shown ? value : "Card"}</button>; })}</div>
    </section>
  );
}

export default function CafeLocalGames({
  ticTacToe,
  memoryMatch,
  onGameStart,
  onGameComplete,
}: {
  ticTacToe: boolean;
  memoryMatch: boolean;
  onGameStart?: (game: GameKey) => void;
  onGameComplete?: (game: GameKey) => void;
}) {
  return (
    <div className="grid gap-5">
      {ticTacToe && <TicTacToe onStart={onGameStart} onComplete={onGameComplete} />}
      {memoryMatch && <MemoryMatch onStart={onGameStart} onComplete={onGameComplete} />}
      {!ticTacToe && !memoryMatch && (
        <p className="rounded-xl bg-[#f5f6ef] p-5 text-sm text-[#71827b]" data-testid="empty-cafe-games">
          No games are available right now.
        </p>
      )}
    </div>
  );
}
