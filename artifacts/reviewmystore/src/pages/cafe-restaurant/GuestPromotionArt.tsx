import { useId, type CSSProperties, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, Tag } from "lucide-react";

export function GoogleMark() {
  return <svg viewBox="0 0 48 48" className="gp-google-mark" aria-hidden="true" focusable="false"><path fill="#4285F4" d="M43.6 24.5c0-1.5-.1-2.9-.4-4.3H24v8.2h11a9.5 9.5 0 0 1-4.1 6.1v5.3h6.7c3.9-3.6 6-8.9 6-15.3Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.6-4.9l-6.7-5.3c-1.8 1.2-4.2 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.7v5.5A20 20 0 0 0 24 44Z"/><path fill="#FBBC05" d="M12.6 27.4a12 12 0 0 1 0-7v-5.5H5.7a20 20 0 0 0 0 18Z"/><path fill="#EA4335" d="M24 12c3 0 5.6 1 7.7 3l5.8-5.8A19.2 19.2 0 0 0 24 4 20 20 0 0 0 5.7 14.9l6.9 5.5C14.2 15.6 18.7 12 24 12Z"/></svg>;
}

// Original vector illustration. No offer-specific food or price is depicted.
export function GiftArt({variant=0,card=false}:{variant?:number;card?:boolean}) {
  const uid=useId().replace(/:/g,""), id=(n:string)=>uid+"-"+n, url=(n:string)=>"url(#"+id(n)+")";
  const hue=variant===1?"#4e8266":variant===2?"#8e5dba":"#ce8b21";
  const light=variant===1?"#d1ead1":variant===2?"#e8d4f5":"#fff0bd";
  // Abstract promotional motifs, not representations of any actual dish, discount or entitlement.
  if(card&&variant!==0)return <svg viewBox="0 0 230 190" className="gp-gift-art" aria-hidden="true" focusable="false">
    <defs><linearGradient id={id("ticket")} x1="0" y1="0" x2="1" y2="1"><stop stopColor={light}/><stop offset="1" stopColor={hue}/></linearGradient><filter id={id("ticket-shadow")} x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="6" stdDeviation="5" floodColor="#302c24" floodOpacity=".22"/></filter></defs>
    <path d="M230 18Q155 4 113 65T8 174H230Z" fill="var(--gv-secondary)" opacity=".42"/><ellipse cx="120" cy="163" rx="78" ry="12" fill="#302c24" opacity=".13"/>
    <g fill="none" stroke={hue} strokeWidth="4" strokeLinecap="round"><path d="m35 48-12-7m28-4-3-14m-18 44-14 1"/></g>
    {variant===1?<g transform="rotate(-14 120 100)" filter={url("ticket-shadow")}><path d="M50 51H191V76Q175 76 175 92T191 108V135H50V108Q66 108 66 92T50 76Z" fill={url("ticket")} stroke={hue} strokeWidth="2"/><path d="M83 56V130" stroke="#fff" strokeWidth="2" strokeDasharray="5 5"/><rect x="99" y="69" width="59" height="8" rx="4" fill="#fff" opacity=".95"/><rect x="99" y="86" width="44" height="6" rx="3" fill="#fff" opacity=".85"/><rect x="99" y="100" width="51" height="6" rx="3" fill="#fff" opacity=".85"/></g>:<g transform="rotate(12 126 95)" filter={url("ticket-shadow")}><path d="M73 45H157L196 84V146H73Q61 146 61 134V57Q61 45 73 45Z" fill={url("ticket")} stroke={hue} strokeWidth="2"/><circle cx="161" cy="76" r="8" fill="#fff"/><path d="M161 68Q196 24 206 52Q214 75 174 83" fill="none" stroke={hue} strokeWidth="6" strokeLinecap="round"/><path d="M88 106H154M88 122H140" stroke="#fff" strokeWidth="7" strokeLinecap="round"/><path d="M91 82l8-13 8 13 15 3-11 10 3 15-15-8-14 8 3-15-11-10Z" fill="#fff" opacity=".85"/></g>}
  </svg>;
  return <svg viewBox="0 0 230 190" className="gp-gift-art" aria-hidden="true" focusable="false">
    <defs><linearGradient id={id("box")} x1="0" y1="0" x2=".8" y2="1"><stop stopColor="#fffef4"/><stop offset=".6" stopColor="#f7e5c4"/><stop offset="1" stopColor="#d9bd92"/></linearGradient><linearGradient id={id("side")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#e3cba5"/><stop offset="1" stopColor="#b79a6d"/></linearGradient><linearGradient id={id("ribbon")} x1="0" y1="0" x2="1" y2=".4"><stop stopColor={light}/><stop offset=".32" stopColor={hue}/><stop offset=".57" stopColor={light}/><stop offset="1" stopColor={hue}/></linearGradient><filter id={id("shadow")} x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="1" dy="6" stdDeviation="5" floodColor="#4f3520" floodOpacity=".22"/></filter></defs>
    <path d="M230 17Q164 2 123 51T19 174H230Z" fill="var(--gv-secondary)" opacity=".42"/>
    <ellipse cx="124" cy="170" rx="83" ry="12" fill="#563d20" opacity=".13"/>
    <g fill="none" stroke={hue} strokeWidth="5" strokeLinecap="round"><path d="m31 49-12-8m25-4-3-14m-16 42-14 1"/></g>
    <g transform="rotate(-8 123 105)" filter={url("shadow")}>
      <path d="M49 76L131 56L198 80L198 144Q197 151 189 153L122 174L49 148Z" fill={url("box")} stroke="#d8c39e"/>
      <path d="M122 104L198 80V144Q197 151 189 153L122 174Z" fill={url("side")}/>
      <path d="M49 76L131 56L198 80L122 105Z" fill="#fff5dc"/>
      <path d="M42 69L131 46L205 71L205 92L122 117L42 91Z" fill={url("box")} stroke="#e2cfad"/>
      <path d="M122 96L205 71V92L122 117Z" fill={url("side")}/>
      <path d="M42 69L131 46L205 71L122 96Z" fill="#fff5dc"/>
      <path d="M91 57L112 51L181 78L160 85Z" fill={url("ribbon")}/><path d="M160 85L181 78V156L160 162Z" fill={url("ribbon")}/>
      <path d="M74 80L162 56L183 63L96 87Z" fill={url("ribbon")}/><path d="M74 80L96 87V165L74 157Z" fill={url("ribbon")}/>
      <path d="M124 69C89 70 64 54 67 34C70 9 99 15 119 55L124 69Z" fill={url("ribbon")} stroke={hue} strokeWidth="1.5"/><path d="M125 69C152 66 180 42 177 25C171 5 143 20 125 59Z" fill={url("ribbon")} stroke={hue} strokeWidth="1.5"/>
      <path d="M119 60C103 42 87 27 79 34C73 43 96 56 119 60M132 60C145 43 161 23 167 29C175 36 152 56 132 60" fill="#694515" opacity=".36"/>
      <path d="M117 63Q125 54 137 62L137 74Q126 82 117 73Z" fill={url("ribbon")}/>
      <path d="M120 72Q103 86 102 110L91 99L79 104Q87 76 118 66M135 73Q158 82 169 101L155 99L149 111Q141 89 130 74" fill={url("ribbon")}/>
    </g>
  </svg>;
}

function ReviewArt(){
  const id=useId().replace(/:/g,"");
  return <svg viewBox="0 0 230 190" className="gp-review-art" aria-hidden="true" focusable="false">
    <defs><filter id={id} x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="6" stdDeviation="5" floodColor="#25372d" floodOpacity=".18"/></filter></defs>
    <path d="M230 12Q152 0 111 58T5 179H230Z" fill="var(--gv-secondary)" opacity=".45"/>
    <g stroke="#d69320" strokeWidth="5" strokeLinecap="round"><path d="m37 45-14-11m28-3-4-16m-20 47-17 0" fill="none"/></g>
    <g transform="rotate(9 134 98)" filter={"url(#"+id+")"}><rect x="51" y="30" width="168" height="139" rx="15" fill="#fff" stroke="#dedfd8" strokeWidth="1.5"/>
      <rect x="64" y="45" width="33" height="33" rx="16" fill="#f1f5f0"/><path d="M75 59h12m-9 6h6" stroke="#536e60" strokeWidth="3" strokeLinecap="round"/>
      <rect x="105" y="50" width="85" height="7" rx="3.5" fill="#465049"/><rect x="105" y="65" width="60" height="5" rx="2.5" fill="#9ca59e"/>
      {[0,1,2,3,4].map(i=><path key={i} d="M0-9L2.7-3L9-2.8L4 1.8L5.4 8L0 4.6L-5.4 8L-4 1.8L-9-2.8L-2.7-3Z" transform={`translate(${76+i*27} 99)`} fill="#f4bc42" stroke="#94640a" strokeWidth="1.6"/>)}
      <path d="M71 125H196M71 137H187M71 149H158" stroke="#d2d8d2" strokeWidth="5" strokeLinecap="round"/>
    </g>
  </svg>;
}

export function PromotionFrame({slug,kind,style,cafeName,children}:{slug:string;kind:"offer"|"review";style:CSSProperties;cafeName?:string;children:ReactNode}){
  return <main className={`cafe-page gu-page gp-page gp-kind-${kind}`} style={style}><div className="gu-shell">
    <header className="gp-header"><Link href={`/cafe/${slug}`} className="gu-back" data-testid="link-back-cafe"><ArrowLeft size={20} aria-hidden="true"/> Cafe home</Link>
      <div className="gp-hero"><div className="gp-hero-copy">{kind==="offer"?<Tag size={35} strokeWidth={2.1} aria-hidden="true"/>:<span className="gp-hero-google" aria-hidden="true"><GoogleMark/></span>}
        <h1 data-testid="text-cafe-utility-name">{kind==="offer"?"Offers & Discounts":"Share Your Experience"}</h1>{cafeName&&<p className="gp-cafe-name">{cafeName}</p>}
        <p>{kind==="offer"?"Discover offers available during your visit.":"Tell others about your visit, in your own words."}</p></div>{kind==="offer"?<GiftArt/>:<ReviewArt/>}</div>
    </header>{children}<div className="gu-waves" aria-hidden="true"/></div></main>;
}
