// The celebration for a browser without WebGL: a few paper squares animated by
// the browser itself.
import { prefersReducedMotion } from './webgl';

const COLOURS = ['#ed334f', '#ffb814', '#21ab70', '#2480f2', '#9e45e6', '#ff6b21'];

export function popFlatConfetti(x: number, y: number) {
  const still = prefersReducedMotion();
  for (let i = 0; i < 60; i++) {
    const piece = document.createElement('div');
    piece.setAttribute('aria-hidden', 'true');
    piece.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:10px;height:14px;border-radius:2px;pointer-events:none;z-index:9999;background:${COLOURS[i % COLOURS.length]}`;
    document.body.append(piece);
    const across = (Math.random() - 0.5) * 900, up = -Math.random() * 380, turn = Math.random() * 900;
    const rest = `translate(${across}px,${up}px) rotate(${turn}deg)`;
    const flight = still
      ? piece.animate([{ transform: rest, opacity: 0 }, { transform: rest, opacity: 1 }, { transform: rest, opacity: 0 }], 1000)
      : piece.animate([
        { transform: 'none', easing: 'cubic-bezier(0,.8,.4,1)' },
        { transform: rest, offset: 0.25, easing: 'ease-in' },
        { transform: `translate(${across * 1.2}px,${up + 700}px) rotate(${turn * 2}deg)`, opacity: 0 }
      ], 2600 + Math.random() * 1000);
    flight.onfinish = () => piece.remove();
  }
}
