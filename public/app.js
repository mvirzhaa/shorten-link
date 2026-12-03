document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.copy) {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Tersalin ✓'; }
    catch { window.prompt('Salin link ini:', b.dataset.copy); }
  }
  if (b.dataset.page) load(b.dataset.page);
});
const box = document.querySelector('[data-search]');
let timer, seq = 0;
async function load(page = 1) {
  const mine = ++seq;
  const r = await fetch(`${box.dataset.search}?${new URLSearchParams({ q: box.value, page })}`);
  if (r.redirected) return location.reload();
  const html = await r.text();
  if (r.ok && mine === seq) document.getElementById('list').innerHTML = html;
}
box?.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 300); });
