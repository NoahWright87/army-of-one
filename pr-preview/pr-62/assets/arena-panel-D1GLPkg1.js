import{a as e,n as t,t as n}from"./dom-DzN4FIN7.js";import{o as r}from"./storage-RWBYUl_k.js";import{l as i}from"./index-ZGAUPgdZ.js";import{a,l as o,s}from"./main-BolTQ6qj.js";var c=[{kind:`sandbags`,icon:`🟫`,key:`arena.tool.sandbags`},{kind:`crate`,icon:`📦`,key:`arena.tool.crate`},{kind:`fence`,icon:`🚧`,key:`arena.tool.fence`},{kind:`halfWall`,icon:`🧱`,key:`arena.tool.halfWall`},{kind:`rock`,icon:`🪨`,key:`arena.tool.rock`}],l={none:`·`,left:`◀`,right:`▶`,both:`◀▶`},u=`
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
`,d=class{actions;links;root=n(`div`,`aoo-arena`);cfg;scoreEl=n(`div`,`score`);tallyEl=n(`div`,`batch`);autoOn=!1;batchEl=n(`div`,`batch`);constructor(e,n,r,i){this.actions=r,this.links=i,t(`aoo-arena`,u),this.cfg=structuredClone(n),e.append(this.root),this.render()}get config(){return this.cfg}showTally(e){this.tallyEl.textContent=e?i(`arena.tally`,{left:e.left,right:e.right,draws:e.draws}):``}showState(e){let t=(e.tick/60).toFixed(1),n=e.winner===`left`?` <span class="w">🟦🏆</span>`:e.winner===`right`?` <span class="w">🟥🏆</span>`:e.winner===`draw`?` <span class="w">🤝</span>`:``;this.scoreEl.innerHTML=`🟦 ${e.left} : ${e.right} 🟥 · ${t}s${n}`}render(){let e=this.root;e.replaceChildren();let t=n(`nav`);for(let e of this.links)if(e.here)t.append(n(`b`,``,e.label));else{let r=n(`a`,``,e.label);r.href=e.href,t.append(r)}e.append(t,this.side(`left`),this.side(`right`));let r=n(`div`,`tools`),a=(e,t,a,s)=>{let c=n(`button`,a===`none`?``:`on`);c.innerHTML=`${e}<small>${l[a]}</small>`,c.title=`${t}: ${i(`arena.sides.${a}`)}`,c.setAttribute(`aria-label`,c.title),c.onclick=()=>{s(o[(o.indexOf(a)+1)%o.length]),this.actions.change(this.cfg),this.render()},r.append(c)};for(let e of c)a(e.icon,i(e.key),this.cfg.barriers[e.kind]??`none`,t=>{t===`none`?delete this.cfg.barriers[e.kind]:this.cfg.barriers[e.kind]=t});a(`🏠`,i(`arena.weather.roof`),this.cfg.roof??`none`,e=>{this.cfg.roof=e});let u=n(`select`);for(let e of s){let t=n(`option`,``,i(`arena.weather.${e}`));t.value=e,u.append(t)}u.value=this.cfg.weather??`clear`,u.onchange=()=>{this.cfg.weather=s.find(e=>e===u.value),this.actions.change(this.cfg)};let d=n(`label`,`row`,i(`arena.weather`));d.append(u),e.append(r,d);let f=n(`div`,`row`),p=n(`select`);for(let e of[`none`,`liquid`,`frozen`]){let t=n(`option`,``,i(`arena.water.${e}`));t.value=e,p.append(t)}p.value=this.cfg.water??`none`,p.onchange=()=>{this.cfg.water=p.value===`liquid`||p.value===`frozen`?p.value:void 0,this.actions.change(this.cfg)};let m=n(`label`);m.append(i(`arena.water`),` `,p),f.append(m),e.append(f);let h=n(`div`,`row`),g=n(`button`,`go`,`▶ GO`);g.onclick=()=>this.actions.go();let _=n(`button`,``,`↺`);_.title=i(`arena.reset`),_.onclick=()=>this.actions.reset();let v=n(`button`,this.autoOn?`on`:``,`🔁`);v.title=i(`arena.auto`),v.onclick=()=>{this.autoOn=!this.autoOn,this.actions.auto(this.autoOn),this.render()},h.append(g,_,v);for(let e of[1,2,4]){let t=n(`button`,``,`×${e}`);t.onclick=()=>this.actions.speed(e),h.append(t)}e.append(h,this.scoreEl,this.tallyEl);let y=n(`div`,`row`),b=n(`button`,``,`🎲 ×20`);b.title=i(`arena.batch`),b.onclick=async()=>{this.batchEl.textContent=`…`;let e=await this.actions.batch(20);this.batchEl.textContent=i(`arena.batchResult`,{left:e.left,right:e.right,draws:e.draws,secs:e.meanSeconds.toFixed(1),left2:e.meanSurvivors.toFixed(1)})},y.append(b,this.batchEl),e.append(y)}side(t){let o=this.cfg[t],s=n(`div`,`side ${t}`),c=n(`header`);c.append(n(`span`,``,t===`left`?`🟦`:`🟥`));let l=n(`select`);for(let e of a){let t=n(`option`,``,i(`arena.preset.${e}`));t.value=e,e===o.preset&&(t.selected=!0),l.append(t)}l.onchange=()=>{o.preset=l.value,this.actions.change(this.cfg)},c.append(l),s.append(c);let u=n(`div`,`roles`),d=()=>e.reduce((e,t)=>e+(o.units[t.id]??0),0);for(let t of e){let e=o.units[t.id]??0,a=n(`div`,`role${e?``:` zero`}`);a.title=i(t.nameKey);let s=n(`span`);s.innerHTML=r(t.id,20);let c=n(`button`,``,`−`),l=n(`button`,``,`+`),f=n=>{let r=t.id,i=Math.max(0,Math.min(n,e+40-d()));i===0?delete o.units[r]:o.units[r]=i,this.actions.change(this.cfg),this.render()};c.onclick=()=>f(e-1),l.onclick=()=>f(e+1),a.append(s,c,n(`span`,`n`,String(e)),l),u.append(a)}return s.append(u),s}destroy(){this.root.remove()}};export{d as ArenaPanel};