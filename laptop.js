{
  // The laptop opens into its parts, shows each repair in turn, then closes again
  const help = {
    screen: 'Black screen? I connect another monitor first, to see if the problem is the screen or the laptop.',
    keyboard: 'Keys not working? I test them one by one, then clean or replace the keyboard.',
    fan: 'Hot and noisy? I clean out the dust and check that the fan is turning.',
    memory: 'Freezing all day? I test the memory, and add more if it needs it.',
    ssd: 'Slow to start? I change the old disk for an SSD.',
    battery: 'Dies after an hour? I check the battery’s health and replace it.',
  };
  const lap = document.getElementById('lap'), msg = document.getElementById('msg'), names = Object.keys(help);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let timer, n = 0;
  const show = (name) => {
    lap.classList.remove('shut');
    // Fade whatever lies above the chosen part, so it can be seen
    const layers = [...lap.querySelectorAll('.L')], at = layers.findIndex((l) => name && l.querySelector(`[data-p="${name}"]`));
    layers.forEach((l, i) => l.classList.toggle('ghost', at >= 0 && i > at));
    lap.querySelectorAll('.part').forEach((p) => p.classList.toggle('on', p.dataset.p === name));
    document.querySelectorAll('[data-b]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.b === name));
    msg.textContent = name ? help[name] : 'Press a part to see how I fix it.';
  };
  const tour = () => {
    if (n < names.length) { show(names[n++]); timer = setTimeout(tour, 3800); return; }
    n = 0; show(); lap.classList.add('shut'); msg.textContent = 'Back together, tested and working.';
    timer = setTimeout(() => { show(); timer = setTimeout(tour, 2600); }, 3000);
  };
  const choose = (name) => { clearTimeout(timer); show(name); if (!calm) { n = 0; timer = setTimeout(tour, 15000); } };
  document.querySelectorAll('[data-b]').forEach((b) => b.addEventListener('click', () => choose(b.dataset.b)));
  lap.querySelectorAll('.part').forEach((p) => p.addEventListener('click', () => choose(p.dataset.p)));
  if (!calm) timer = setTimeout(tour, 2600);
}
