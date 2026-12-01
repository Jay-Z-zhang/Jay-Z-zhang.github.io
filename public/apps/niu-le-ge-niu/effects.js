const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const colors = ['#ffd376', '#ffe9a8', '#f7aa45', '#a2cc61', '#f38e66'];
const rectCenter = (rect) => [rect.left + rect.width / 2, rect.top + rect.height / 2];

export function createEffects(layer, canvas) {
  const context = canvas.getContext('2d');
  const active = new Set();
  const particles = [];
  let frame = 0;
  let audio;
  let volume;
  let muted = false;

  function motion(element, frames, options) {
    if (reduced.matches || !element?.animate) return Promise.resolve();
    const animation = element.animate(frames, options);
    active.add(animation);
    return animation.finished.catch(() => {}).finally(() => active.delete(animation));
  }

  function draw(now) {
    frame = 0;
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (let index = particles.length - 1; index >= 0; index--) {
      const particle = particles[index];
      const life = (now - particle.start) / particle.life;
      if (life >= 1) { particles.splice(index, 1); continue; }
      const time = (now - particle.start) / 1000;
      context.save();
      context.globalAlpha = Math.pow(1 - life, 1.35);
      context.fillStyle = context.strokeStyle = particle.color;
      context.translate(particle.x + time * particle.vx, particle.y + time * particle.vy + (particle.ring ? 0 : 160 * time * time));
      if (particle.ring) {
        context.lineWidth = Math.max(1, 4 * (1 - life));
        context.beginPath();
        context.arc(0, 0, 8 + life * particle.size, 0, Math.PI * 2);
        context.stroke();
      } else {
        context.rotate(particle.spin * time);
        context.fillRect(-particle.size, -1, particle.size * 2, particle.size * .65);
      }
      context.restore();
    }
    if (particles.length) frame = requestAnimationFrame(draw);
  }

  function burst(rect, strength = 1, palette = colors, ring = true) {
    if (reduced.matches || !context || !rect?.width) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    const [x, y] = rectCenter(rect);
    const start = performance.now();
    if (ring) particles.push({x, y, start, vx: 0, vy: 0, life: 380, size: 42 * strength, color: palette[0], ring});
    for (let index = 0; index < 15 * strength; index++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 35 + Math.random() * 110 * strength;
      particles.push({x, y, start, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 35,
        life: 290 + Math.random() * 400, spin: (Math.random() - .5) * 13, size: 2 + Math.random() * 4,
        color: palette[index % palette.length]});
    }
    if (particles.length > 190) particles.splice(0, particles.length - 190);
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function ghost(content, rect) {
    const wrapper = document.createElement('div');
    wrapper.className = 'flight';
    Object.assign(wrapper.style, {left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`});
    wrapper.append(content);
    layer.append(wrapper);
    return wrapper;
  }

  async function fly(content, origin, destination, reverse = false) {
    if (reduced.matches || !origin?.width || !destination?.width) return;
    const pilot = ghost(content, origin);
    const [fromX, fromY] = rectCenter(origin);
    const [toX, toY] = rectCenter(destination);
    const dx = toX - fromX, dy = toY - fromY, scale = destination.width / origin.width;
    await motion(pilot, [
      { transform: 'translate3d(0,0,0) scale(1)', offset: 0 },
      { transform: `translate3d(${dx * .32}px,${dy * .3 - 28}px,0) rotate(${reverse ? -15 : 15}deg) scale(1.17)`, offset: .39 },
      { transform: `translate3d(${dx}px,${dy}px,0) rotate(0deg) scale(${scale})`, offset: 1 },
    ], { duration: 230, easing: 'cubic-bezier(.24,.67,.32,1)' });
    if (pilot.isConnected) burst(destination, .5, colors, false);
    pilot.remove();
  }

  function pop(content, rect) {
    if (reduced.matches || !rect?.width) return;
    const wrapper = ghost(content, rect);
    motion(wrapper, [
      { transform: 'scale(.94)' }, { transform: 'translateY(-9px) scale(1.16)', offset: .34 },
      { transform: 'translateY(-26px) rotate(-13deg) scale(.24)', opacity: 0 },
    ], {duration: 285, easing: 'ease-out'}).finally(() => wrapper.remove());
  }

  function shout(rect, text) {
    if (reduced.matches || !rect?.width) return;
    const label = document.createElement('span');
    label.className = 'burst-word';
    label.textContent = text;
    label.style.left = `${rect.left + rect.width / 2}px`;
    label.style.top = `${rect.top}px`;
    layer.append(label);
    motion(label, [
      {transform: 'translate(-50%,10px) scale(.6)', opacity: 0},
      {transform: 'translate(-50%,-25px) scale(1.12) rotate(-5deg)', opacity: 1, offset: .24},
      {transform: 'translate(-50%,-57px) scale(1)', opacity: 0},
    ], {duration: 670, easing: 'ease-out'}).finally(() => label.remove());
  }

  function celebrate(container) {
    if (reduced.matches) return;
    for (let index = 0; index < 36; index++) {
      const flake = document.createElement('i');
      const angle = Math.random() * Math.PI * 2;
      const reach = 95 + Math.random() * 170;
      flake.style.backgroundColor = colors[index % colors.length];
      container.append(flake);
      motion(flake, [
        {transform: 'translate(0,0) scale(.3)', opacity: 0},
        {opacity: 1, offset: .14},
        {transform: `translate(${Math.cos(angle) * reach}px,${Math.sin(angle) * reach * .7 + 64}px) rotate(${350 + index * 17}deg)`, opacity: 0},
      ], {duration: 650 + Math.random() * 500, easing: 'cubic-bezier(.16,.8,.32,1)'}).finally(() => flake.remove());
    }
  }

  const notes = {
    pick: [[245, 0, .1, 'triangle'], [620, .025, .07]],
    match: [[524, 0, .18], [659, .05, .2], [784, .10, .24], [1047, .16, .26]],
    undo: [[540, 0, .12], [355, .065, .14]], move: [[294, 0, .1, 'triangle'], [440, .07, .1]],
    shuffle: [[250, 0, .07, 'triangle'], [375, .06, .08], [680, .12, .17]],
    broke: [[155, 0, .13, 'triangle'], [310, .12, .11]],
    sun: [[659, 0, .17], [880, .07, .24], [1175, .14, .23]], peek: [[780, 0, .12], [950, .08, .16]],
    won: [[523, 0, .2], [659, .08, .2], [784, .16, .22], [1047, .24, .45]],
    lost: [[369, 0, .16, 'triangle'], [277, .12, .22, 'triangle'], [185, .28, .33, 'triangle']],
  };

  function sound(name) {
    if (muted || !notes[name]) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!audio) {
        audio = new Audio();
        volume = audio.createGain();
        volume.gain.value = .54;
        volume.connect(audio.destination);
      }
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      const now = audio.currentTime;
      for (const [pitch, offset, length, type = 'sine'] of notes[name]) {
        const start = now + offset;
        const tone = audio.createOscillator();
        const envelope = audio.createGain();
        tone.type = type;
        tone.frequency.value = pitch;
        envelope.gain.setValueAtTime(.001, start);
        envelope.gain.exponentialRampToValueAtTime(.13, start + .009);
        envelope.gain.exponentialRampToValueAtTime(.001, start + length);
        tone.connect(envelope).connect(volume);
        tone.start(start);
        tone.stop(start + length + .01);
        tone.onended = () => { tone.disconnect(); envelope.disconnect(); };
      }
    } catch {}
  }

  return {
    motion, fly, pop, burst, shout, celebrate, sound,
    setMuted(value) { muted = value; if (volume) volume.gain.value = muted ? 0 : .54; },
    reset() {
      for (const animation of active) animation.cancel();
      layer.querySelectorAll('.flight, .burst-word').forEach((item) => item.remove());
      particles.length = 0;
      cancelAnimationFrame(frame);
      frame = 0;
      context?.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}
