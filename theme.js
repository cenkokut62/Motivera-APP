// Loaded from index.html before first paint. A file, not inline: the CSP in .htaccess allows no inline script.
try {
  var t = localStorage.getItem("motivera-theme");
  if (t !== "light" && t !== "dark")
    t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = t;
  document.documentElement.style.colorScheme = t;
} catch (e) {}
!function(){try{var e="undefined"!=typeof window?window:"undefined"!=typeof global?global:"undefined"!=typeof globalThis?globalThis:"undefined"!=typeof self?self:{},n=(new e.Error).stack;n&&(e._sentryDebugIds=e._sentryDebugIds||{},e._sentryDebugIds[n]="0f29103a-4ee8-5dba-b8a2-ae90e38a4d55")}catch(e){}}();
//# debugId=0f29103a-4ee8-5dba-b8a2-ae90e38a4d55
