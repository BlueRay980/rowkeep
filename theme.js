(function () {
  var pref = 'auto';
  try { pref = (JSON.parse(localStorage.getItem('rowkeep:v1')).settings || {}).theme || 'auto'; } catch (e) {}
  var dark = pref === 'dark' || (pref === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
