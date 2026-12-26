/* ───────── Theme ───────── */
const root = document.documentElement;
const themeBtn = document.getElementById('theme-toggle');
const syncThemeLabel = () => {
  const next = root.dataset.theme === 'light' ? 'dark' : 'light';
  themeBtn?.setAttribute('aria-label', `Switch to ${next} theme`);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', next === 'dark' ? '#fafafa' : '#0a0a0b');
};
syncThemeLabel();
themeBtn?.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  try {
    localStorage.setItem('shipyard-landing-theme', root.dataset.theme);
  } catch {
    // The theme still works for this page when storage is unavailable.
  }
  syncThemeLabel();
});

/* ───────── Nav: pill on scroll ───────── */
const nav = document.getElementById('nav');
const onScroll = () => nav?.classList.toggle('scrolled', window.scrollY > 12);
onScroll();
window.addEventListener('scroll', onScroll, { passive: true });
