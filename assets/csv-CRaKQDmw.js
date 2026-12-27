
!function(){try{var e="undefined"!=typeof window?window:"undefined"!=typeof global?global:"undefined"!=typeof globalThis?globalThis:"undefined"!=typeof self?self:{},n=(new e.Error).stack;n&&(e._sentryDebugIds=e._sentryDebugIds||{},e._sentryDebugIds[n]="bb600478-bf36-53dc-80e2-715eb3762ec3")}catch(e){}}();
function e(e){let t=e==null?``:String(e);return/^[=+\-@\t\r]/.test(t)&&!/^-\d+([.,]\d+)?$/.test(t)&&(t=`'${t}`),/[;"\n\r]/.test(t)?`"${t.replace(/"/g,`""`)}"`:t}function t(t,n){return`\uFEFF${[t,...n].map(t=>t.map(e).join(`;`)).join(`\r
`)}\r\n`}function n(e,n,r){let i=URL.createObjectURL(new Blob([t(n,r)],{type:`text/csv;charset=utf-8`})),a=document.createElement(`a`);a.href=i,a.download=e,a.click(),URL.revokeObjectURL(i)}export{t as n,n as t};
//# debugId=bb600478-bf36-53dc-80e2-715eb3762ec3
