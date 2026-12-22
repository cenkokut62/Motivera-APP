// Loaded from index.html before first paint. A file, not inline: the CSP in .htaccess allows no inline script.
try {
  var t = localStorage.getItem("motivera-theme");
  if (t !== "light" && t !== "dark")
    t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = t;
  document.documentElement.style.colorScheme = t;
} catch (e) {}
