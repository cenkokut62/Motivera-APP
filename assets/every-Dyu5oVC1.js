
!function(){try{var e="undefined"!=typeof window?window:"undefined"!=typeof global?global:"undefined"!=typeof globalThis?globalThis:"undefined"!=typeof self?self:{},n=(new e.Error).stack;n&&(e._sentryDebugIds=e._sentryDebugIds||{},e._sentryDebugIds[n]="e5d13fa9-475a-574e-a605-e33d4886a4f2")}catch(e){}}();
async function e(e){let t=[];for(let n=0;;n+=1e3){let{data:r,error:i}=await e(n,n+999);if(i)throw i;if(t.push(...r??[]),(r?.length??0)<1e3)return t}}export{e as t};
//# debugId=e5d13fa9-475a-574e-a605-e33d4886a4f2
