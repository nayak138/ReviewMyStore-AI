import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import CafeLocalGames, { createDeck } from "./CafeLocalGames";
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.useRealTimers()});
describe("arcade rounds",()=>{
  it("shuffles exactly eight pairs",()=>{const deck=createDeck(()=>.5);expect(deck).toHaveLength(16);for(let i=0;i<8;i++)expect(deck.filter(n=>n===i)).toHaveLength(2)});
  it("completes a draw once, then starts a fresh round",()=>{
    const onStart=vi.fn(),onComplete=vi.fn();
    render(<CafeLocalGames ticTacToe memoryMatch={false} onGameStart={onStart} onGameComplete={onComplete}/>);
    fireEvent.click(screen.getByTestId("button-play-tic-tac-toe"));
    for(const i of [0,1,2,4,3,5,7,6,8])fireEvent.click(screen.getByTestId("button-tic-tac-toe-square-"+i));
    expect(screen.getByTestId("status-tic-tac-toe")).toHaveTextContent("draw");
    expect(onStart).toHaveBeenCalledTimes(1);expect(onComplete).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button",{name:"Play again"}));
    fireEvent.click(screen.getByTestId("button-tic-tac-toe-square-0"));expect(onStart).toHaveBeenCalledTimes(2);
  });
  it("completes eight pairs once, counts moves and clears pending timers on exit",()=>{
    vi.useFakeTimers();vi.spyOn(Math,"random").mockReturnValue(.999999);
    const onStart=vi.fn(),onComplete=vi.fn();
    render(<CafeLocalGames ticTacToe={false} memoryMatch onGameStart={onStart} onGameComplete={onComplete}/>);
    fireEvent.click(screen.getByTestId("button-play-memory-match"));
    expect(onStart).not.toHaveBeenCalled();
    for(let i=0;i<16;i+=2){fireEvent.click(screen.getByTestId("button-memory-card-"+i));fireEvent.click(screen.getByTestId("button-memory-card-"+(i+1)));if(i<14)act(()=>vi.advanceTimersByTime(750))}
    expect(screen.getByTestId("status-memory-match")).toHaveTextContent("All pairs found");
    expect(screen.getByTestId("text-memory-moves")).toHaveTextContent("8");
    expect(onStart).toHaveBeenCalledTimes(1);expect(onComplete).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("button-back-to-arcade"));act(()=>vi.advanceTimersByTime(1000));
    expect(screen.queryByTestId("button-memory-card-0")).not.toBeInTheDocument();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
