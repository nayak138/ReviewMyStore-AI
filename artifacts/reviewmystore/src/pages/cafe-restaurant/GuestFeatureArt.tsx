import { useId } from "react";
import { ArrowLeft } from "lucide-react";
import { Link } from "wouter";
import type { ReactNode } from "react";

// Original, locally rendered vector artwork. No external image requests.
// Illustration colours depict the objects; surrounding botanical art follows the restaurant theme.
export function GuestFeatureArt({kind}:{kind:"cloche"|"coffee"}) {
  const uid=useId().replace(/:/g,"");
  const id=(name:string)=>uid+"-"+name;
  const fill=(name:string)=>"url(#"+id(name)+")";
  return <svg viewBox="0 0 260 210" className="gu-art" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={id("gold")} x1="0" y1="0" x2=".85" y2="1"><stop stopColor="#fff1b0"/><stop offset=".22" stopColor="#eab74f"/><stop offset=".53" stopColor="#a65a09"/><stop offset=".76" stopColor="#ffd570"/><stop offset="1" stopColor="#b26b13"/></linearGradient>
      <linearGradient id={id("gold2")} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff3b3"/><stop offset=".45" stopColor="#f2b84b"/><stop offset="1" stopColor="#8c4a09"/></linearGradient>
      <linearGradient id={id("ceramic")} x1="0" y1="0" x2=".8" y2="1"><stop stopColor="#fff8e8"/><stop offset=".52" stopColor="#e6cdb0"/><stop offset="1" stopColor="#ac7750"/></linearGradient>
      <linearGradient id={id("saucer")} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#f6d4a5"/><stop offset=".57" stopColor="#b8773d"/><stop offset="1" stopColor="#78441f"/></linearGradient>
      <radialGradient id={id("latte")} cx=".37" cy=".28" r=".8"><stop stopColor="#f5bb72"/><stop offset=".65" stopColor="#b55b26"/><stop offset="1" stopColor="#8c4019"/></radialGradient>
      <linearGradient id={id("pasta")} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ffcd55"/><stop offset="1" stopColor="#c45610"/></linearGradient>
    </defs>
    <path d="M260 19C202 13 158 35 124 80C87 130 58 164 0 192V210H260Z" fill="var(--gv-secondary)" opacity=".7"/>
    <ellipse cx="154" cy="194" rx="99" ry="10" fill="#332510" opacity=".13"/>
    <g stroke="#d58b13" strokeWidth="5" strokeLinecap="round" fill="none"><path d="M39 54L26 42M48 36L44 21M27 73L11 73"/></g>
    {kind==="cloche"?<>
      <ellipse cx="151" cy="176" rx="100" ry="25" fill={fill("gold2")}/>
      <ellipse cx="151" cy="170" rx="93" ry="22" fill="#f9d88e" stroke="#c9973c" strokeWidth="2"/>
      <path d="M68 153Q78 190 151 190Q224 190 234 153Z" fill={fill("ceramic")}/>
      <ellipse cx="151" cy="153" rx="83" ry="23" fill="#fff4d9" stroke="#dec49e" strokeWidth="2"/>
      <ellipse cx="151" cy="153" rx="64" ry="16" fill="#ad4b12"/>
      <g fill="none" strokeLinecap="round" strokeWidth="6">
      {Array.from({length:12},(_,i)=><path key={i} d={`M${98+i*4} ${148+(i%3)*4}q24 -19 47 -5t39 4q-12 17 -42 10t-37 3`} stroke={i%3===0?"#d65b15":fill("pasta")}/>)}
      </g>
      <g fill="#a63719"><circle cx="116" cy="148" r="5"/><circle cx="174" cy="153" r="6"/><circle cx="156" cy="160" r="4"/></g>
      <g fill="#398048" stroke="#1f5730" strokeWidth="1"><path d="M150 148Q122 138 128 125Q146 125 150 148Z"/><path d="M150 148Q157 119 175 128Q169 143 150 148Z"/><path d="M150 148Q143 128 151 117Q165 128 150 148Z"/></g>
      <g transform="rotate(24 160 82)">
        <path d="M69 95Q71 32 157 27Q243 32 245 95Z" fill={fill("gold")} stroke="#bc7a24" strokeWidth="1.5"/>
        <path d="M85 78Q103 38 155 35" stroke="#fff6c8" strokeWidth="7" opacity=".7" fill="none" strokeLinecap="round"/>
        <ellipse cx="157" cy="95" rx="89" ry="17" fill="#8b4b09" stroke="#f6cd73" strokeWidth="6"/>
        <ellipse cx="157" cy="95" rx="78" ry="10" fill="#683607" opacity=".8"/>
        <path d="M146 29L149 17H165L168 29Z" fill={fill("gold2")}/>
        <circle cx="157" cy="13" r="12" fill={fill("gold")}/><ellipse cx="153" cy="8" rx="5" ry="3" fill="#fff1ae"/>
      </g>
    </>:<>
      <g fill="#658143" opacity=".8"><path d="M256 58Q204 9 187 33Q198 72 256 58Z"/><path d="M251 61Q213 72 213 111Q255 104 251 61Z"/><path d="M254 58Q261 17 236 5Q219 39 254 58Z"/></g>
      <ellipse cx="150" cy="181" rx="103" ry="24" fill={fill("saucer")}/><ellipse cx="150" cy="173" rx="97" ry="21" fill="#d6a36d" stroke="#f7d4a2" strokeWidth="3"/><ellipse cx="150" cy="172" rx="65" ry="12" fill="#9c6034" opacity=".35"/>
      <path d="M207 92Q251 80 246 117Q242 151 204 151" fill="none" stroke="#a36a41" strokeWidth="20"/><path d="M208 92Q244 84 238 115Q232 139 205 143" fill="none" stroke="#f5dfc2" strokeWidth="10"/>
      <path d="M72 87C75 135 87 172 139 177C188 180 211 150 215 87Z" fill={fill("ceramic")} stroke="#b38a62" strokeWidth="1.5"/>
      {Array.from({length:20},(_,i)=><circle key={i} cx={91+(i*37)%101} cy={107+(i*19)%47} r={i%3===0?1.2:.7} fill="#9c7452" opacity=".35"/>)}
      <ellipse cx="143.5" cy="87" rx="72" ry="28" fill="#fdf0d9" stroke="#c49b75" strokeWidth="2"/>
      <ellipse cx="143.5" cy="87" rx="64" ry="22" fill={fill("latte")}/>
      <ellipse cx="143" cy="87" rx="55" ry="18" stroke="#edb881" strokeWidth="2" fill="none"/>
      <g fill="#fff3d9"><path d="M143 100Q132 89 114 86Q104 76 119 76Q135 77 143 88Q152 77 169 76Q183 77 172 86Q152 91 143 100Z"/><path d="M143 90Q129 77 133 70Q143 64 153 70Q157 77 143 90Z"/><path d="M143 103Q144 91 143 83" fill="none" stroke="#fff3d9" strokeWidth="2.5"/></g>
      <path d="M118 51Q106 39 118 27M147 47Q135 33 147 20" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="4" strokeLinecap="round"/>
    </>}
  </svg>;
}

export function GuestFeatureHeader({slug,title,description,kind,icon}:{slug:string;title:string;description:string;kind:"cloche"|"coffee";icon?:ReactNode}) {
  return <header className="gu-header">
    <Link href={`/cafe/${slug}`} className="gu-back" data-testid={kind==="coffee"?"link-back-cafe":"link-surprise-back-cafe"}><ArrowLeft size={20} aria-hidden="true"/> Cafe home</Link>
    <div className="gu-hero">
      <div className="gu-hero-copy">{icon&&<span className="gu-hero-icon">{icon}</span>}<h1 data-testid={kind==="coffee"?"text-cafe-utility-name":undefined}>{title}</h1><p>{description}</p></div>
      <GuestFeatureArt kind={kind}/>
    </div>
  </header>;
}
