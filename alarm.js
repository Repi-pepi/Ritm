'use strict';
const params = new URLSearchParams(location.search);
const audio = document.getElementById('melody');
const color = params.get('color');
if (/^#[0-9a-f]{6}$/i.test(color || '')) {
  const channels = color.slice(1).match(/../g).map(hex => parseInt(hex, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  document.body.style.setProperty('--base', color);
  document.body.style.setProperty('--ink', luminance > 0.179 ? '#101910' : '#ffffff');
}
document.getElementById('habitName').textContent = params.get('title') || 'Напоминание';
document.getElementById('habitTime').textContent = params.get('time') || '';
audio.volume = 0.65;
audio.play().catch(() => {});
function dismiss() {
  audio.pause();
  if (window.ritmAlarm) window.ritmAlarm.dismiss();
  else if (window.AndroidAlarm) window.AndroidAlarm.dismiss();
  else window.close();
}
document.getElementById('remember').onclick = dismiss;
document.addEventListener('keydown', event => { if (event.key === 'Escape') dismiss(); });
window.addEventListener('pagehide', () => audio.pause());
