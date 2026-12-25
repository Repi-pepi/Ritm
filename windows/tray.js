'use strict';
const choices = [...document.querySelectorAll('button[data-action]')];
for (const choice of choices) choice.onclick = () => window.ritmTray.action(choice.dataset.action);

document.addEventListener('keydown', event => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  const active = choices.indexOf(document.activeElement);
  const next = active < 0 ? (event.key === 'ArrowDown' ? 0 : choices.length - 1)
    : (active + (event.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length;
  choices[next].focus();
});
