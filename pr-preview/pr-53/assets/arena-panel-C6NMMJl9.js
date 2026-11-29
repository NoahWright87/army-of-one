import{l as e}from"./index-Bi8M39eA.js";import{n as t}from"./roles-BU6xXFfn.js";import{i as n}from"./role-icons-B7bWqzqK.js";import{n as r,t as i}from"./dom-BcI45D-U.js";import{a,l as o,s}from"./main-BFpL_Qn1.js";var c=[{kind:`sandbags`,icon:`🟫`,key:`arena.tool.sandbags`},{kind:`crate`,icon:`📦`,key:`arena.tool.crate`},{kind:`fence`,icon:`🚧`,key:`arena.tool.fence`},{kind:`halfWall`,icon:`🧱`,key:`arena.tool.halfWall`},{kind:`rock`,icon:`🪨`,key:`arena.tool.rock`}],l={none:`·`,left:`◀`,right:`▶`,both:`◀▶`},u=`
.aoo-arena { position: fixed; top: 0; right: 0; bottom: 0; width: 320px; overflow-y: auto;
  background: #161a1f; color: #e7e9ec; font: 13px/1.35 system-ui, sans-serif; padding: 10px;
  border-left: 1px solid #262c33; box-sizing: border-box; z-index: 20; }
@media (max-width: 719px) { .aoo-arena { top: auto; left: 0; width: auto; height: 45%;
  border-left: 0; border-top: 1px solid #262c33; } }
.aoo-arena nav { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-bottom: 8px; font-size: 12px; }
.aoo-arena nav a { color: #9cc7ff; text-decoration: none; }
.aoo-arena nav b { color: #ffd34d; }
.aoo-arena .side { border: 1px solid #2c333b; border-radius: 8px; padding: 6px; margin-bottom: 8px; }
.aoo-arena .side.left { border-color: #3b6fb6; }
.aoo-arena .side.right { border-color: #b64a3b; }
.aoo-arena .side header { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; }
.aoo-arena select { background: #20262d; color: inherit; border: 1px solid #39414a; border-radius: 6px;
  padding: 3px 6px; font: inherit; }
.aoo-arena .roles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
.aoo-arena .role { display: flex; align-items: center; gap: 2px; background: #1d2228; border-radius: 6px;
  padding: 2px 3px; }
.aoo-arena .role .n { min-width: 16px; text-align: center; font-weight: 700; }
.aoo-arena .role.zero { opacity: .45; }
.aoo-arena button { background: #20262d; color: inherit; border: 1px solid #39414a; border-radius: 6px;
  cursor: pointer; font: inherit; padding: 2px 6px; }
.aoo-arena .role button { padding: 0 5px; }
.aoo-arena .tools { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 8px; }
.aoo-arena .tools button { font-size: 18px; padding: 2px 6px; min-width: 52px; }
.aoo-arena .tools small { font-size: 11px; margin-left: 2px; }
.aoo-arena .tools button.on { border-color: #ffd34d; background: #2b2a1d; }
.aoo-arena .row { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; align-items: center; }
.aoo-arena .row button.on { border-color: #ffd34d; background: #2b2a1d; }
.aoo-arena .go { background: #2f6b34; border-color: #4fa356; font-weight: 700; font-size: 15px; padding: 4px 14px; }
.aoo-arena .score { font-size: 18px; font-weight: 700; margin: 4px 0 8px; }
.aoo-arena .score .w { color: #ffd34d; }
.aoo-arena .batch { font-size: 13px; color: #c9d1d9; }
`,d=class{actions;links;root=i(`div`,`aoo-arena`);cfg;scoreEl=i(`div`,`score`);tallyEl=i(`div`,`batch`);autoOn=!1;batchEl=i(`div`,`batch`);constructor(e,t,n,i){this.actions=n,this.links=i,r(`aoo-arena`,u),this.cfg=structuredClone(t),e.append(this.root),this.render()}get config(){return this.cfg}showTally(t){this.tallyEl.textContent=t?e(`arena.tally`,{left:t.left,right:t.right,draws:t.draws}):``}showState(e){let t=(e.tick/60).toFixed(1),n=e.winner===`left`?` <span class="w">🟦🏆</span>`:e.winner===`right`?` <span class="w">🟥🏆</span>`:e.winner===`draw`?` <span class="w">🤝</span>`:``;this.scoreEl.innerHTML=`🟦 ${e.left} : ${e.right} 🟥 · ${t}s${n}`}render(){let t=this.root;t.replaceChildren();let n=i(`nav`);for(let e of this.links)if(e.here)n.append(i(`b`,``,e.label));else{let t=i(`a`,``,e.label);t.href=e.href,n.append(t)}t.append(n,this.side(`left`),this.side(`right`));let r=i(`div`,`tools`),a=(t,n,a,s)=>{let c=i(`button`,a===`none`?``:`on`);c.innerHTML=`${t}<small>${l[a]}</small>`,c.title=`${n}: ${e(`arena.sides.${a}`)}`,c.setAttribute(`aria-label`,c.title),c.onclick=()=>{let e=o[(o.indexOf(a)+1)%o.length];s(e),this.actions.change(this.cfg),this.render()},r.append(c)};for(let t of c)a(t.icon,e(t.key),this.cfg.barriers[t.kind]??`none`,e=>{e===`none`?delete this.cfg.barriers[t.kind]:this.cfg.barriers[t.kind]=e});a(`🏠`,e(`arena.weather.roof`),this.cfg.roof??`none`,e=>{this.cfg.roof=e});let u=i(`select`);for(let t of s){let n=i(`option`,``,e(`arena.weather.${t}`));n.value=t,u.append(n)}u.value=this.cfg.weather??`clear`,u.onchange=()=>{this.cfg.weather=s.find(e=>e===u.value),this.actions.change(this.cfg)};let d=i(`label`,`row`,e(`arena.weather`));d.append(u),t.append(r,d);let f=i(`div`,`row`),p=i(`select`);for(let t of[`none`,`liquid`,`frozen`]){let n=i(`option`,``,e(`arena.water.${t}`));n.value=t,p.append(n)}p.value=this.cfg.water??`none`,p.onchange=()=>{this.cfg.water=p.value===`liquid`||p.value===`frozen`?p.value:void 0,this.actions.change(this.cfg)};let m=i(`label`);m.append(e(`arena.water`),` `,p),f.append(m),t.append(f);let h=i(`div`,`row`),g=i(`button`,`go`,`▶ GO`);g.onclick=()=>this.actions.go();let _=i(`button`,``,`↺`);_.title=e(`arena.reset`),_.onclick=()=>this.actions.reset();let v=i(`button`,this.autoOn?`on`:``,`🔁`);v.title=e(`arena.auto`),v.onclick=()=>{this.autoOn=!this.autoOn,this.actions.auto(this.autoOn),this.render()},h.append(g,_,v);for(let e of[1,2,4]){let t=i(`button`,``,`×${e}`);t.onclick=()=>this.actions.speed(e),h.append(t)}t.append(h,this.scoreEl,this.tallyEl);let y=i(`div`,`row`),b=i(`button`,``,`🎲 ×20`);b.title=e(`arena.batch`),b.onclick=async()=>{this.batchEl.textContent=`…`;let t=await this.actions.batch(20);this.batchEl.textContent=e(`arena.batchResult`,{left:t.left,right:t.right,draws:t.draws,secs:t.meanSeconds.toFixed(1),left2:t.meanSurvivors.toFixed(1)})},y.append(b,this.batchEl),t.append(y)}side(r){let o=this.cfg[r],s=i(`div`,`side ${r}`),c=i(`header`);c.append(i(`span`,``,r===`left`?`🟦`:`🟥`));let l=i(`select`);for(let t of a){let n=i(`option`,``,e(`arena.preset.${t}`));n.value=t,t===o.preset&&(n.selected=!0),l.append(n)}l.onchange=()=>{o.preset=l.value,this.actions.change(this.cfg)},c.append(l),s.append(c);let u=i(`div`,`roles`),d=()=>t.reduce((e,t)=>e+(o.units[t.id]??0),0);for(let r of t){let t=o.units[r.id]??0,a=i(`div`,`role${t?``:` zero`}`);a.title=e(r.nameKey);let s=i(`span`);s.innerHTML=n(r.id,20);let c=i(`button`,``,`−`),l=i(`button`,``,`+`),f=e=>{let n=r.id,i=Math.max(0,Math.min(e,t+40-d()));i===0?delete o.units[n]:o.units[n]=i,this.actions.change(this.cfg),this.render()};c.onclick=()=>f(t-1),l.onclick=()=>f(t+1),a.append(s,c,i(`span`,`n`,String(t)),l),u.append(a)}return s.append(u),s}destroy(){this.root.remove()}};export{d as ArenaPanel};