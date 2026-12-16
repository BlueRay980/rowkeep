(function () {
  // Never show inside another site's frame, where a page could trick taps (clickjacking). GitHub Pages
  // can't send the frame-ancestors header and a <meta> policy can't set it, so the page hides itself.
  // app.js sees ROWKEEP_FRAMED and does not start.
  if (window.top !== window.self) {
    window.ROWKEEP_FRAMED = true;
    document.documentElement.style.display = 'none';
    return;
  }
  var pref = 'auto';
  try { pref = (JSON.parse(localStorage.getItem('rowkeep:v1')).settings || {}).theme || 'auto'; } catch (e) {}
  var dark = pref === 'dark' || (pref === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
