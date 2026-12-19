import { useId } from "react";

export const foodNames = ["Burger","Pizza","Coffee","Cupcake","Ice cream","Strawberry","Donut","Taco"] as const;
export function FoodArt({index}:{index:number}) {
  const n=index%8;
  return <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" className="ga-food">
    <ellipse cx="32" cy="55" rx="23" ry="4" fill="#4b3020" opacity=".12"/>
    {n===0?<><path d="M8 31Q8 8 32 8T56 31Z" fill="#efa74a"/><path d="M11 27Q15 13 32 13T52 27" fill="none" stroke="#ffd78c" strokeWidth="4"/><g stroke="#fff2c8" strokeWidth="2" strokeLinecap="round"><path d="m22 16 3 2m14-1 3-2m-11 7 3 1"/></g><rect x="7" y="31" width="50" height="6" rx="3" fill="#508640"/><path d="M9 36H55L42 44L31 38L21 44Z" fill="#ffcd50"/><rect x="8" y="42" width="48" height="8" rx="4" fill="#85442c"/><path d="M9 49H55Q54 58 45 58H19Q10 58 9 49Z" fill="#df943d"/></>:
    n===1?<><path d="M10 14Q34 0 55 15L34 57Z" fill="#e9a24c" stroke="#a66528" strokeWidth="2"/><path d="M15 19Q34 9 50 20L34 49Z" fill="#f9d46e"/><g fill="#b43d2a"><circle cx="27" cy="24" r="5"/><circle cx="40" cy="23" r="5"/><circle cx="34" cy="37" r="5"/></g><path d="M17 15Q34 6 49 15" stroke="#fff0ba" strokeWidth="3" fill="none"/></>:
    n===2?<><ellipse cx="30" cy="51" rx="26" ry="7" fill="#c88952"/><path d="M46 25Q63 20 60 35Q58 45 45 43" fill="none" stroke="#bc966f" strokeWidth="7"/><path d="M9 22H49L45 44Q31 58 15 44Z" fill="#e5c7a3"/><ellipse cx="29" cy="22" rx="20" ry="8" fill="#fff0cf"/><ellipse cx="29" cy="22" rx="16" ry="5" fill="#9d522b"/><path d="M29 26Q12 17 24 19L29 22Q37 16 40 20Z" fill="#fff3d9"/></>:
    n===3?<><path d="M12 34H52L46 56H18Z" fill="#b578b8"/><path d="M20 38L24 53M32 38V53M44 38L40 53" stroke="#8d4f92" strokeWidth="2"/><path d="M10 34Q8 25 18 22Q14 14 27 12Q30 3 37 10Q49 9 48 21Q59 23 54 34Z" fill="#f3b8c6"/><path d="M19 23Q30 18 44 23M25 13Q32 10 40 15" fill="none" stroke="#ffe6ee" strokeWidth="3"/><circle cx="35" cy="8" r="5" fill="#b63b42"/></>:
    n===4?<><path d="M15 29L32 59L49 29Z" fill="#d6a45e" stroke="#a67537" strokeWidth="2"/><path d="M19 34L40 46M24 43L35 50M45 34L25 47" stroke="#ad7b3c" strokeWidth="1.5"/><circle cx="32" cy="21" r="18" fill="#f3b8ce"/><path d="M18 16Q23 5 35 8" fill="none" stroke="#ffe1eb" strokeWidth="4" strokeLinecap="round"/><path d="M16 30Q18 39 24 32Q31 40 35 32Q45 38 48 29" fill="#f3b8ce"/></>:
    n===5?<><path d="M12 24Q12 12 32 15Q52 12 52 24Q49 43 32 57Q15 43 12 24Z" fill="#d64c46"/><path d="M19 19Q15 8 27 12L32 5L37 12Q49 8 45 19L32 15Z" fill="#4b8b40"/><g fill="#ffe7a3">{[0,1,2,3,4,5,6,7].map(i=><ellipse key={i} cx={22+i%3*10} cy={26+Math.floor(i/3)*9} rx="1.3" ry="2"/>)}</g></>:
    n===6?<><circle cx="32" cy="32" r="24" fill="#c98d4c"/><path d="M9 31A23 23 0 1 1 53 39Q48 43 44 38Q38 46 31 39Q22 43 18 37Q12 40 9 31Z" fill="#eea6bb"/><circle cx="32" cy="32" r="9" fill="#fff8e9" stroke="#b77c43" strokeWidth="2"/><g strokeWidth="3" strokeLinecap="round"><path d="m19 18 4 3m19-4-3 5" stroke="#fff1a4"/><path d="m13 31 4-2m31 2 4 3" stroke="#6f9d83"/><path d="m24 46 4-3m15 2 3-4" stroke="#82518b"/></g></>:
    <><path d="M6 46Q5 15 33 12Q59 15 58 46Z" fill="#edb95d" stroke="#bd8b3f" strokeWidth="2"/><path d="M9 40Q8 19 29 18Q51 18 54 40Z" fill="#75402b"/><path d="M12 25L20 20L27 24L35 19L43 25L52 22L54 34L44 30L34 34L25 29L14 34Z" fill="#5c9843"/><path d="M19 30L28 26L35 33L44 27" stroke="#ec5950" strokeWidth="5" strokeLinecap="round"/><path d="M8 42Q30 27 56 42V48H8Z" fill="#ffd078"/></>}
  </svg>;
}
export function GameArt({kind}:{kind:"tic_tac_toe"|"memory_match"}) {
  const uid=useId().replace(/:/g,"");
  return <svg viewBox="0 0 200 180" className="ga-game-art" aria-hidden="true" focusable="false">
    <defs><linearGradient id={uid+"tile"} x2=".8" y2="1"><stop stopColor="#fffef6"/><stop offset="1" stopColor="#e8e5d8"/></linearGradient><linearGradient id={uid+"back"} x2=".8" y2="1"><stop stopColor="#936bbd"/><stop offset="1" stopColor="#4a326d"/></linearGradient><filter id={uid+"shadow"} x="-35%" y="-35%" width="170%" height="180%"><feDropShadow dx="1" dy="5" stdDeviation="4" floodColor="#312819" floodOpacity=".22"/></filter></defs>
    <g stroke="#d99019" strokeWidth="4.5" strokeLinecap="round"><path d="m19 33-10-7m20-4-3-12m-12 35-12 1" fill="none"/></g>
    {kind==="tic_tac_toe"?<g transform="translate(25 12) rotate(7 76 76)" filter={"url(#"+uid+"shadow)"}>
      <rect width="156" height="156" rx="16" fill="#ddd8c9" stroke="#fffaf0" strokeWidth="3"/>
      {Array.from({length:9},(_,i)=><rect key={i} x={5+(i%3)*50} y={5+Math.floor(i/3)*50} width="46" height="46" rx="9" fill={"url(#"+uid+"tile)"} stroke="#d3cfc0"/>)}
      {[0,4,8].map(i=><path key={i} d={`M${17+(i%3)*50} ${17+Math.floor(i/3)*50}l22 22m0-22-22 22`} stroke="#247044" strokeWidth="8" strokeLinecap="round" fill="none"/>)}
      {[1,5,6].map(i=><circle key={i} cx={28+(i%3)*50} cy={28+Math.floor(i/3)*50} r="12" fill="none" stroke="#dd8c14" strokeWidth="8"/>)}
    </g>:<g filter={"url(#"+uid+"shadow)"}>
      {[{x:99,y:13,r:14},{x:31,y:83,r:-12}].map((p,i)=><g key={i} transform={`translate(${p.x} ${p.y}) rotate(${p.r} 32 38)`}><rect width="65" height="77" rx="10" fill={"url(#"+uid+"back)"} stroke="#9e79c6" strokeWidth="3"/><rect x="5" y="5" width="55" height="67" rx="7" fill="none" stroke="#b79bd4"/><path d="M32 20Q35 35 50 38Q35 41 32 56Q29 41 14 38Q29 35 32 20Z" fill="#fff6ff"/></g>)}
      {[{x:27,y:17,r:-12},{x:99,y:89,r:12}].map((p,i)=><g key={i} transform={`translate(${p.x} ${p.y}) rotate(${p.r} 33 38)`}><rect width="66" height="77" rx="10" fill="#fff9ec" stroke="#ae83d2" strokeWidth="4"/><svg x="5" y="8" width="56" height="60" viewBox="0 0 64 64"><FoodArt index={0}/></svg></g>)}
    </g>}
  </svg>;
}
