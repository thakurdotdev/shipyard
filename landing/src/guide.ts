import './navigation';
import './style.css';
import './guide.css';

for (const block of document.querySelectorAll('article pre')) {
  const code = block.querySelector('code');
  if (!code) continue;
  const bar = document.createElement('div');
  bar.className = 'snippet-bar';
  const language = code.className.replace('language-', '');
  bar.textContent = language.toUpperCase();
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy';
  copy.setAttribute('aria-live', 'polite');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent.trimEnd());
      copy.textContent = 'Copied';
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(code);
      selection?.removeAllRanges();
      selection?.addRange(range);
      copy.textContent = 'Selected';
    }
    setTimeout(() => (copy.textContent = 'Copy'), 1800);
  });
  bar.append(copy);
  block.before(bar);
}

const links = document.querySelectorAll<HTMLAnchorElement>('.guide aside a');
function updateSection() {
  let current = links[0];
  for (const link of links) {
    const heading = document.getElementById(link.hash.slice(1));
    if (heading && heading.getBoundingClientRect().top <= 110) current = link;
  }
  for (const link of links) {
    if (link === current) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
updateSection();
window.addEventListener('scroll', updateSection, { passive: true });
