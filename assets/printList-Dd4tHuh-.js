var e=e=>String(e??``).replace(/[&<>"]/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`})[e]);function t(e,t,n){let r=e=>{let t=String(e??``);return/[",\r\n]/.test(t)?`"${t.replace(/"/g,`""`)}"`:t},i=[t,...n].map(e=>e.map(r).join(`,`)),a=new Blob([`﻿`+i.join(`\r
`)],{type:`text/csv;charset=utf-8`}),o=URL.createObjectURL(a),s=document.createElement(`a`);s.href=o,s.download=e,document.body.appendChild(s),s.click(),s.remove(),URL.revokeObjectURL(o)}function n(t,n){return`<table class="list"><thead><tr>${t.map(t=>`<th>${e(t)}</th>`).join(``)}</tr></thead><tbody>${n.map(t=>`<tr>${t.map(t=>`<td>${e(t)}</td>`).join(``)}</tr>`).join(``)}</tbody></table>`}function r(t,n){return`<h1>${e(t)}</h1>${n.filter(Boolean).map((t,n)=>`<p class="${n===0?`sub`:`meta`}">${e(t)}</p>`).join(``)}`}var i=`
  body { font-family: Poppins, Arial, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
  h1 { font-size: 18px; margin: 0; } .sub { margin: 2px 0 0; color: #334155; }
  .meta { margin: 2px 0 0; color: #475569; }
  h2 { font-size: 13px; margin: 20px 0 6px; padding-bottom: 3px; border-bottom: 1px solid #0f172a; }
  .summary { width: 60%; border-collapse: collapse; font-size: 12px; }
  .summary td { padding: 3px 0; } .summary td + td { text-align: right; width: 35%; }
  .summary .due td { font-weight: bold; border-top: 1px solid #0f172a; border-bottom: 3px double #0f172a; padding: 4px 0; }
  .list { width: 100%; border-collapse: collapse; font-size: 11px; }
  .list th, .list td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
  .list th { background: #f1f5f9; } tr { break-inside: avoid; }`;function a(t,n){let r=`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${e(t)}</title>
<style>${i}</style></head><body>${n}</body></html>`,a=document.createElement(`iframe`);a.setAttribute(`aria-hidden`,`true`),a.style.cssText=`position:fixed;right:0;bottom:0;width:0;height:0;border:0`,document.body.appendChild(a);let o=a.contentDocument;o.open(),o.write(r),o.close();let s=a.contentWindow;s.focus(),s.print(),setTimeout(()=>a.remove(),1e3)}export{a,n as i,e as n,r,t};