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

const links = document.querySelectorAll<HTMLAnchorElement>('.guide aside nav a');
function updateSection() {
  let current = links[0];
  for (const link of links) {
    const heading = document.getElementById(link.hash.slice(1));
    if (heading && heading.getBoundingClientRect().top <= 110) current = link;
  }
  if (
    window.scrollY > 0 &&
    window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2
  )
    current = links[links.length - 1];
  for (const link of links) {
    if (link === current) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}
updateSection();
window.addEventListener('scroll', updateSection, { passive: true });

const drawer = document.querySelector<HTMLDialogElement>('#drawer')!;
const catalog = document.querySelector('#catalog')!;
const rail = document.querySelector('#rail')!;
document.querySelector('#browse')!.addEventListener('click', () => {
  drawer.append(catalog);
  drawer.showModal();
});
drawer.addEventListener('close', () => rail.append(catalog));
matchMedia('(max-width:820px)').addEventListener('change', () => drawer.close());

const aside = document.querySelector('aside')!;
const compact = matchMedia('(max-width:1100px)');
const contents = document.createElement('details');
contents.className = 'contents';
contents.innerHTML = '<summary>On this page</summary>';
document.querySelector('.crumb')!.after(contents);
const toc = aside.querySelector('nav')!;
const resources = aside.querySelector('.resources')!;
function positionContents() {
  if (compact.matches) contents.append(toc, resources);
  else aside.querySelector('strong')!.after(toc, resources);
  contents.hidden = !compact.matches;
}
positionContents();
compact.addEventListener('change', positionContents);
toc.addEventListener('click', (event) => {
  if (event.target instanceof HTMLAnchorElement) contents.open = false;
});

const copyPage = document.querySelector<HTMLButtonElement>('#copy-page')!;
copyPage.addEventListener('click', async () => {
  const label = copyPage.querySelector('span')!;
  const raw = document.querySelector<HTMLLinkElement>('link[type="text/markdown"]')!.href;
  try {
    const response = await fetch(raw);
    if (!response.ok) throw new Error();
    await navigator.clipboard.writeText(await response.text());
    label.textContent = 'Copied Markdown';
  } catch {
    location.assign(raw);
  }
  setTimeout(() => (label.textContent = 'Copy page'), 1800);
});

const finder = document.querySelector<HTMLDialogElement>('#finder')!;
const input = finder.querySelector('input')!;
const results = document.querySelector('#results')!;
const trigger = document.querySelector('#search')!;
if (/Mac|iPhone|iPad/.test(navigator.platform)) trigger.querySelector('kbd')!.textContent = '⌘ K';
type Guide = { path: string; label: string; title: string; body: string };
let guides: Guide[] = [];
function showResults() {
  const query = input.value.trim().toLowerCase();
  const terms = query.split(/\s+/);
  results.replaceChildren();
  const matches = guides.filter((g) =>
    terms.every((term) => (g.title + ' ' + g.label + ' ' + g.body).toLowerCase().includes(term)),
  );
  const score = (g: Guide) => Number((g.label + ' ' + g.title).toLowerCase().includes(query));
  for (const guide of matches.sort((a, b) => score(b) - score(a))) {
    const link = document.createElement('a');
    link.href = guide.path;
    const title = document.createElement('strong');
    title.textContent = guide.label;
    const snippet = document.createElement('span');
    const body = guide.body
      .replace(/^# .*\n/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[#*`|]/g, '')
      .trim();
    const start = Math.max(0, body.toLowerCase().indexOf(terms[0]) - 30);
    snippet.textContent = (start ? '…' : '') + body.slice(start, start + 150);
    link.append(title, snippet);
    results.append(link);
  }
  if (!matches.length) results.textContent = 'No guides found. Try a different keyword.';
  results.scrollTop = 0;
}
async function search() {
  drawer.close();
  finder.showModal();
  input.value = '';
  input.focus();
  if (!guides.length) {
    results.textContent = 'Loading guides…';
    try {
      const response = await fetch('/docs/search.json');
      if (!response.ok) throw new Error();
      guides = await response.json();
    } catch {
      results.textContent = 'Search unavailable. Reopen search to try again.';
      return;
    }
  }
  showResults();
}
trigger.addEventListener('click', search);
input.addEventListener('input', showResults);
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (!finder.open) void search();
  }
});
finder.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target === input) {
    event.preventDefault();
    results.querySelector('a')?.click();
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const items = [input, ...results.querySelectorAll('a')];
    const index = items.findIndex((el) => el === document.activeElement);
    items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  }
});
for (const dialog of [drawer, finder])
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
      dialog.close();
  });
