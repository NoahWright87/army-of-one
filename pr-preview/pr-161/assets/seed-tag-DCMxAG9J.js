import{t as e}from"./strings-BmBO17hJ.js";import{n as t,r as n}from"./mission-id-tZYW915U.js";import{n as r,t as i}from"./dom-BcI45D-U.js";function a(e,t=1e3){let n=null,r=!1,i=!1,a=()=>!i&&document.visibilityState===`visible`&&e(),o=async()=>{if(!r){if(!a()){let e=n;n=null,await e?.release().catch(()=>{})}else if(!(n&&!n.released||!(`wakeLock`in navigator))){r=!0;try{n=await navigator.wakeLock.request(`screen`)}catch{n=null}finally{r=!1}a()||o()}}},s=setInterval(()=>void o(),t);return o(),()=>{i=!0,clearInterval(s),o()}}var o=`debug.seedTag`;function s(t){return{id:o,group:`settings.group.debug`,label:e(`settings.seedTag`),type:`boolean`,default:t}}var c=`
.aoo-seed-tag { position: fixed; left: 10px; top: 60px; z-index: 30; max-width: 215px;
  box-sizing: border-box; pointer-events: none; font: 12px/1.3 ui-monospace, monospace; color: #fff;
  background: rgba(0,0,0,.7); padding: 2px 6px; border-radius: 3px; white-space: pre-line;
  overflow-wrap: anywhere; }
/* A narrow phone: below the objective. */
@media (max-width: 520px) { .aoo-seed-tag { top: 90px; } }
/* Under an open deploy card, not over its buttons. */
body.aoo-spawn-card .aoo-seed-tag { z-index: 22; }
/* The campaign map behind a battle: the battle shows its own. */
body:has(iframe) .aoo-seed-tag { display: none; }
`;function l(r){let i=n(r);if(i)return e(`seedTag.level`,{seed:i.seed,level:i.level+1,id:r});let a=t(r);return a?e(`seedTag.random`,{seed:a.seed,id:r}):null}function u(e){r(`aoo-seed-tag`,c);let t=document.querySelector(`.aoo-seed-tag`);e?(t||(t=i(`div`,`aoo-seed-tag`),document.body.append(t)),t.textContent=e):t?.remove()}export{a,u as i,s as n,l as r,o as t};