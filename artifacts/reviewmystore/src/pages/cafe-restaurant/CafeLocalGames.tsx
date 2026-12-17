import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Gamepad2, Play, RotateCcw, Sparkles, Trophy } from "lucide-react";
import { FoodArt, foodNames, GameArt } from "./ArcadeArt";
import "./guest-arcade-v3.css";

type GameKey = "tic_tac_toe" | "memory_match";
type Callbacks = { onStart?: (game: GameKey) => void; onComplete?: (game: GameKey) => void };
const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
function winningLine(board:(string|null)[]) { return lines.find(([a,b,c])=>board[a] && board[a]===board[b] && board[b]===board[c]); }
function TicTacToe({onStart,onComplete}:Callbacks) {
  const [board,setBoard]=useState<(string|null)[]>(()=>Array(9).fill(null));
  const [turn,setTurn]=useState("X");
  const boardRef=useRef(board),turnRef=useRef("X"),started=useRef(false),completed=useRef(false);
  const win=winningLine(board),winner=win?board[win[0]]:null,done=!!winner||board.every(Boolean);
  const play=(i:number)=>{
    if(boardRef.current[i]||completed.current)return;
    if(!started.current){started.current=true;onStart?.("tic_tac_toe")}
    const next=[...boardRef.current];next[i]=turnRef.current;boardRef.current=next;
    if(winningLine(next)||next.every(Boolean)){completed.current=true;onComplete?.("tic_tac_toe")}
    turnRef.current=turnRef.current==="X"?"O":"X";setTurn(turnRef.current);setBoard(next);
  };
  const reset=()=>{const next=Array(9).fill(null);boardRef.current=next;turnRef.current="X";started.current=false;completed.current=false;setBoard(next);setTurn("X")};
  return <section className="ga-play" aria-labelledby="tic-tac-toe-heading">
    <div className="ga-play-head"><div><h2 id="tic-tac-toe-heading">Tic-Tac-Toe</h2><p>Two players · Take turns on this device.</p></div><button type="button" className="ga-reset" onClick={reset} data-testid="button-reset-tic-tac-toe"><RotateCcw size={17}/> Reset</button></div>
    <div className="ga-score"><div className={`ga-player ga-x ${!done&&turn==="X"?"ga-active":""}`}><strong>X</strong><span>Player 1</span></div><span className="ga-vs">VS</span><div className={`ga-player ga-o ${!done&&turn==="O"?"ga-active":""}`}><strong>O</strong><span>Player 2</span></div></div>
    <p className="ga-status" aria-live="polite" data-testid="status-tic-tac-toe">{winner?`${winner} wins`:done?"It’s a draw":`${turn} to play`}</p>
    <div className="ga-tic-grid">{board.map((cell,i)=><button key={i} type="button" disabled={!!cell||done} onClick={()=>play(i)} aria-label={`Square ${i+1}${cell?", "+cell:", empty"}`} className={`ga-square ${cell==="X"?"ga-x":cell==="O"?"ga-o":""} ${win?.includes(i)?"ga-winning":""}`} data-testid={`button-tic-tac-toe-square-${i}`}>{cell}</button>)}</div>
    {done?<div className="ga-finish"><Trophy size={26} aria-hidden="true"/><strong>{winner?"Nice game!":"Well played, both of you!"}</strong><button type="button" className="gu-primary" onClick={reset}>Play again</button></div>:<p className="ga-hint">Get three in a row to win.</p>}
  </section>;
}
export function createDeck(random:()=>number=Math.random) {
  const deck=Array.from({length:16},(_,i)=>Math.floor(i/2));
  for(let i=deck.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[deck[i],deck[j]]=[deck[j]!,deck[i]!]}
  return deck;
}
function MemoryMatch({onStart,onComplete}:Callbacks) {
  const [deck,setDeck]=useState(()=>createDeck()),[open,setOpen]=useState<number[]>([]),[matched,setMatched]=useState<number[]>([]),[moves,setMoves]=useState(0),[lockedView,setLockedView]=useState(false);
  const openRef=useRef<number[]>([]),matchedRef=useRef<number[]>([]),started=useRef(false),completed=useRef(false),locked=useRef(false),timer=useRef<number|undefined>(undefined);
  const clear=()=>{if(timer.current!==undefined)window.clearTimeout(timer.current);timer.current=undefined};
  useEffect(()=>()=>{if(timer.current!==undefined)window.clearTimeout(timer.current)},[]);
  const reveal=(i:number)=>{
    if(locked.current||openRef.current.includes(i)||matchedRef.current.includes(i))return;
    if(!started.current){started.current=true;onStart?.("memory_match")}
    const next=[...openRef.current,i];openRef.current=next;setOpen(next);
    if(next.length!==2)return;
    locked.current=true;setLockedView(true);setMoves(m=>m+1);
    const match=deck[next[0]!]===deck[next[1]!];
    if(match){matchedRef.current=[...matchedRef.current,...next];setMatched(matchedRef.current);if(!completed.current&&matchedRef.current.length===16){completed.current=true;onComplete?.("memory_match")}}
    timer.current=window.setTimeout(()=>{openRef.current=[];setOpen([]);locked.current=false;setLockedView(false);timer.current=undefined},match?450:750);
  };
  const reset=()=>{clear();openRef.current=[];matchedRef.current=[];started.current=false;completed.current=false;locked.current=false;setDeck(createDeck());setOpen([]);setMatched([]);setMoves(0);setLockedView(false)};
  return <section className="ga-play" aria-labelledby="memory-match-heading">
    <div className="ga-play-head"><div><h2 id="memory-match-heading">Memory Match</h2><p>Find all eight food pairs in this 4 × 4 grid.</p></div><button type="button" className="ga-reset" onClick={reset} data-testid="button-reset-memory-match"><RotateCcw size={17}/> Reset</button></div>
    <div className="ga-memory-stats"><div><strong>{matched.length/2} / 8</strong><span>Pairs</span></div><div><strong data-testid="text-memory-moves">{moves}</strong><span>Moves</span></div></div>
    <progress className="ga-progress" max={8} value={matched.length/2} aria-label="Matched pairs"/>
    <p className="ga-status" aria-live="polite" data-testid="status-memory-match">{matched.length===16?"All pairs found":`${matched.length/2} of 8 pairs found`}</p>
    <div className="ga-memory-grid">{deck.map((value,i)=>{const found=matched.includes(i),shown=open.includes(i)||found;return <button key={i} type="button" aria-label={`Card ${i+1}${shown?", "+foodNames[value]+(found?", matched":""):", hidden"}`} aria-pressed={shown} aria-disabled={found||shown||lockedView} onClick={()=>reveal(i)} className={`ga-memory-card ${shown?"ga-revealed":""} ${found?"ga-matched":""}`} data-testid={`button-memory-card-${i}`}>{shown?<><FoodArt index={value}/>{found&&<Check className="ga-match-check" size={13} aria-hidden="true"/>}</>:<Sparkles size={25} aria-hidden="true"/>}</button>})}</div>
    {matched.length===16?<div className="ga-finish"><Trophy size={26} aria-hidden="true"/><strong>All eight pairs in {moves} moves!</strong><button type="button" className="gu-primary" onClick={reset}>Play again</button></div>:<p className="ga-hint">Flip two cards to find a match.</p>}
  </section>;
}
export default function CafeLocalGames({ticTacToe,memoryMatch,onGameStart,onGameComplete}:{ticTacToe:boolean;memoryMatch:boolean;onGameStart?:(game:GameKey)=>void;onGameComplete?:(game:GameKey)=>void}) {
  const [selected,setSelected]=useState<GameKey|null>(null);
  const back=useRef<HTMLButtonElement>(null),last=useRef<GameKey|null>(null),tic=useRef<HTMLButtonElement>(null),memory=useRef<HTMLButtonElement>(null);
  const active=selected==="tic_tac_toe"&&ticTacToe?selected:selected==="memory_match"&&memoryMatch?selected:null;
  useEffect(()=>{if(selected&&!active)setSelected(null)},[selected,active]);
  useEffect(()=>{if(active)back.current?.focus();else if(last.current){(last.current==="tic_tac_toe"?tic:memory).current?.focus();last.current=null}},[active]);
  const choose=(game:GameKey)=>{last.current=game;setSelected(game)};
  if(active)return <div className="ga-game-view"><button ref={back} type="button" className="ga-return" onClick={()=>setSelected(null)} data-testid="button-back-to-arcade"><ArrowLeft size={19}/> Back to arcade</button>{active==="tic_tac_toe"?<TicTacToe onStart={onGameStart} onComplete={onGameComplete}/>:<MemoryMatch onStart={onGameStart} onComplete={onGameComplete}/>}</div>;
  if(!ticTacToe&&!memoryMatch)return <p className="gu-card ga-empty" data-testid="empty-cafe-games">No games are available right now.</p>;
  return <div className="ga-selection">
    {ticTacToe&&<article className="ga-game-card ga-tic-preview"><div className="ga-game-copy"><h2>Tic-Tac-Toe</h2><p>A quick, classic two-player game.</p><button ref={tic} type="button" className="gu-primary" onClick={()=>choose("tic_tac_toe")} aria-label="Play Tic-Tac-Toe" data-testid="button-play-tic-tac-toe"><Play size={19} fill="currentColor" aria-hidden="true"/> Play Now</button></div><GameArt kind="tic_tac_toe"/></article>}
    {memoryMatch&&<article className="ga-game-card ga-memory-preview"><div className="ga-game-copy"><h2>Memory Match</h2><p>Flip, remember and find all the pairs.</p><button ref={memory} type="button" className="gu-primary" onClick={()=>choose("memory_match")} aria-label="Play Memory Match" data-testid="button-play-memory-match"><Play size={19} fill="currentColor" aria-hidden="true"/> Play Now</button></div><GameArt kind="memory_match"/></article>}
    <aside className="ga-family"><Gamepad2 size={29} aria-hidden="true"/><div><strong>Fun, light and family-friendly</strong><p>Short games for a more enjoyable dining experience.</p></div></aside>
  </div>;
}
