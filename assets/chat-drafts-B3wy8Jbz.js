
!function(){try{var e="undefined"!=typeof window?window:"undefined"!=typeof global?global:"undefined"!=typeof globalThis?globalThis:"undefined"!=typeof self?self:{},n=(new e.Error).stack;n&&(e._sentryDebugIds=e._sentryDebugIds||{},e._sentryDebugIds[n]="eb9c9f02-ee95-58a3-8cb7-2632c4c06a1a")}catch(e){}}();
import{o as e}from"./rolldown-runtime-DUjHZjTj.js";import{p as t}from"./index-CYV1oN5B.js";var n=e(t(),1),r=new Map,i=new Set,a=0,o=e=>r.get(e);function s(e,t){(r.get(e)??``)!==t&&(t?r.set(e,t):r.delete(e),a++,i.forEach(e=>e()))}function c(){return(0,n.useSyncExternalStore)(e=>(i.add(e),()=>i.delete(e)),()=>a),o}export{s as n,c as r,o as t};
//# debugId=eb9c9f02-ee95-58a3-8cb7-2632c4c06a1a
