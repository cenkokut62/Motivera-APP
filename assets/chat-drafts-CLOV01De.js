
!function(){try{var e="undefined"!=typeof window?window:"undefined"!=typeof global?global:"undefined"!=typeof globalThis?globalThis:"undefined"!=typeof self?self:{},n=(new e.Error).stack;n&&(e._sentryDebugIds=e._sentryDebugIds||{},e._sentryDebugIds[n]="a4f0104e-21b3-5911-8f4e-1cdc1f33ad0e")}catch(e){}}();
import{o as e}from"./rolldown-runtime-DUjHZjTj.js";import{p as t}from"./index-B4n4q6uT.js";var n=e(t(),1),r=new Map,i=new Set,a=0,o=e=>r.get(e);function s(e,t){(r.get(e)??``)!==t&&(t?r.set(e,t):r.delete(e),a++,i.forEach(e=>e()))}function c(){return(0,n.useSyncExternalStore)(e=>(i.add(e),()=>i.delete(e)),()=>a),o}export{s as n,c as r,o as t};
//# debugId=a4f0104e-21b3-5911-8f4e-1cdc1f33ad0e
