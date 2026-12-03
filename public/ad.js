const el = document.querySelector('.ad');
let n = Number(el.dataset.seconds);
const t = setInterval(() => {
  if (--n > 0) { document.getElementById('count').textContent = n; return; }
  clearInterval(t);
  document.getElementById('count').textContent = '';
  if (el.dataset.url) { document.getElementById('msg').textContent = 'Mengalihkan…'; location.replace(el.dataset.url); }
  else document.getElementById('msg').textContent = 'Pratinjau selesai.';
}, 1000);
