import{t as e}from"./strings-tkc_-YoZ.js";import{n as t,r as n}from"./mission-id-tZYW915U.js";import{n as r,t as i}from"./dom-BcI45D-U.js";var a=`debug.seedTag`;function o(t){return{id:a,group:`settings.group.debug`,label:e(`settings.seedTag`),type:`boolean`,default:t}}var s=`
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
`;function c(r){let i=n(r);if(i)return e(`seedTag.level`,{seed:i.seed,level:i.level+1,id:r});let a=t(r);return a?e(`seedTag.random`,{seed:a.seed,id:r}):null}function l(e){r(`aoo-seed-tag`,s);let t=document.querySelector(`.aoo-seed-tag`);e?(t||(t=i(`div`,`aoo-seed-tag`),document.body.append(t)),t.textContent=e):t?.remove()}export{l as i,o as n,c as r,a as t};