
!function(){try{var e="undefined"!=typeof window?window:"undefined"!=typeof global?global:"undefined"!=typeof globalThis?globalThis:"undefined"!=typeof self?self:{},n=(new e.Error).stack;n&&(e._sentryDebugIds=e._sentryDebugIds||{},e._sentryDebugIds[n]="7653cb79-7f1a-5214-acc9-d6775bf145a3")}catch(e){}}();
var e=/\[[^\]\n]+\]/g;function t(t){return[...new Set((t.match(e)??[]).map(e=>e.slice(1,-1)))]}var n=e=>/varsa|Gerekirse/.test(e);function r(e,t){return t.reduce((e,t)=>e.replaceAll(` [${t}]`,``).replaceAll(`[${t}]`,``),e)}function i(t,n){return t.replace(e,e=>n[e.slice(1,-1)]?.trim()||e)}function a(e){let t=e.split(`
`),n=[],r=[],i=()=>{r.length&&n.push({kind:`text`,text:r.join(`
`)}),r=[]};return t.forEach((e,t)=>{t===0&&e.trim()?n.push({kind:`title`,text:e.trim()}):/^\d+\.\s+\S/.test(e)&&e.length<90?(i(),n.push({kind:`heading`,text:e.trim()})):e.trim()?r.push(e):i()}),i(),n}export{a,r as i,n,t as r,i as t};
//# debugId=7653cb79-7f1a-5214-acc9-d6775bf145a3
