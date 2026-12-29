import{t as e}from"./strings-DX9D5r2a.js";import{n as t,t as n}from"./dom-BcI45D-U.js";import{n as r,r as i}from"./mission-id-tZYW915U.js";function a(e,t=1e3){let n=null,r=!1,i=!1,a=()=>!i&&document.visibilityState===`visible`&&e(),o=async()=>{if(!r){if(!a()){let e=n;n=null,await e?.release().catch(()=>{})}else if(!(n&&!n.released||!(`wakeLock`in navigator))){r=!0;try{n=await navigator.wakeLock.request(`screen`)}catch{n=null}finally{r=!1}a()||o()}}},s=setInterval(()=>void o(),t);return o(),()=>{i=!0,clearInterval(s),o()}}var o=`debug.seedTag`;function s(t){return{id:o,group:`settings.group.debug`,label:e(`settings.seedTag`),type:`boolean`,default:t}}var c=`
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
`;function l(t){let n=i(t);if(n)return e(`seedTag.level`,{seed:n.seed,level:n.level+1,id:t});let a=r(t);return a?e(`seedTag.random`,{seed:a.seed,id:t}):null}function u(e){t(`aoo-seed-tag`,c);let r=document.querySelector(`.aoo-seed-tag`);e?(r||(r=n(`div`,`aoo-seed-tag`),document.body.append(r)),r.textContent=e):r?.remove()}export{a,u as i,s as n,l as r,o as t};