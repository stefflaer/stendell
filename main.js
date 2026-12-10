// Einstiegspunkt: Titelbild, Einstellungen, Start
import { Game } from './game.js';
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);

function unsupported(msg) { $('unsupported-msg').textContent = msg; $('unsupported').classList.remove('hidden'); $('title').classList.add('hidden'); }

(function boot() {
  const touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
  if (touch || innerWidth < 600) return unsupported('Dieses Spiel braucht Tastatur und Maus. Öffne die Seite am PC.');
  let game;
  try { game = new Game($('view'), { nolock: params.has('nolock') }); }
  catch (e) { console.error(e); return unsupported('WebGL wird von deinem Browser nicht unterstützt.'); }
  window.__game = game;
  game.loadLevel(0, { title: true });
  const loop = t => { requestAnimationFrame(loop); game.frame(t); };
  requestAnimationFrame(loop);

  $('btn-start').onclick = () => game.start();
  $('btn-resume').onclick = () => game.resume();
  $('btn-retry').onclick = () => game.retry();
  $('s-vol').oninput = e => game.audio.setVolume(e.target.value / 100);
  $('s-sens').oninput = e => { game.input.sens = e.target.value / 100; };
  $('s-gfx').onchange = e => game.setQuality(e.target.value);
  $('s-fps').onchange = e => { game.showFps = e.target.checked; $('fps').classList.toggle('hidden', !e.target.checked); };
  if (params.has('nolock')) game.start();
})();
