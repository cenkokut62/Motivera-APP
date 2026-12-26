
!function(){try{var e="undefined"!=typeof window?window:"undefined"!=typeof global?global:"undefined"!=typeof globalThis?globalThis:"undefined"!=typeof self?self:{},n=(new e.Error).stack;n&&(e._sentryDebugIds=e._sentryDebugIds||{},e._sentryDebugIds[n]="710f74ab-f6fb-5720-9adb-7ea78c158d8b")}catch(e){}}();
var e=/\[[^\]\n]+\]/g;function t(t){return[...new Set((t.match(e)??[]).map(e=>e.slice(1,-1)))]}function n(t,n){return t.replace(e,e=>n[e.slice(1,-1)]?.trim()||e)}function r(e){let t=e.split(`
`),n=[],r=[],i=()=>{r.length&&n.push({kind:`text`,text:r.join(`
`)}),r=[]};return t.forEach((e,t)=>{t===0&&e.trim()?n.push({kind:`title`,text:e.trim()}):/^\d+\.\s+\S/.test(e)&&e.length<90?(i(),n.push({kind:`heading`,text:e.trim()})):e.trim()?r.push(e):i()}),i(),n}export{t as n,r,n as t};
//# debugId=710f74ab-f6fb-5720-9adb-7ea78c158d8b
