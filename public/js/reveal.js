'use strict';
/*
 * A second photo opens over the first in a growing circle, starting where the pointer is.
 *
 * A plain JavaScript rebuild of the "ImageSwapReveal" Framer component
 * (https://framer.com/m/ImageSwapReveal-UFhC8P.js), using its circle transition.
 * Used on the home page shop photo (front, then inside) and on product cards that have a second photo.
 */
(() => {
  /** Where the circle starts, in percent of the box. The middle when there is no pointer (keyboard). */
  function origin(box, point) {
    if (!point || point.clientX === undefined || !box.width || !box.height) return { x: 50, y: 50 };
    const percent = (value) => Math.max(0, Math.min(100, Math.round(value * 100)));
    return { x: percent((point.clientX - box.left) / box.width), y: percent((point.clientY - box.top) / box.height) };
  }

  function aim(element, box, point) {
    const { x, y } = origin(box, point);
    element.style.setProperty('--x', `${x}%`);
    element.style.setProperty('--y', `${y}%`);
  }

  /** One framed pair of photos: the mouse reveals while over it, the button keeps it that way. */
  function frame(root) {
    const button = root.querySelector('[data-reveal]');
    let kept = false;
    const show = (on, point) => {
      aim(root, root.getBoundingClientRect(), point);
      root.classList.toggle('is-revealed', on);
    };
    root.addEventListener('pointerenter', (event) => event.pointerType === 'mouse' && show(true, event));
    root.addEventListener('pointerleave', (event) => event.pointerType === 'mouse' && !kept && show(false, event));
    button.addEventListener('click', (event) => {
      kept = !kept;
      // A keyboard "click" has no pointer position
      show(kept, event.detail ? event : null);
      button.setAttribute('aria-pressed', kept);
      button.textContent = kept ? button.dataset.back : button.dataset.reveal;
    });
  }

  /** Product cards anywhere inside `root`. The second photo is fetched the first time the mouse arrives. */
  function cards(root, loadPhoto) {
    const asked = new Map(); // address of the product -> promise of its second photo, if it has one
    root.addEventListener('pointerover', async (event) => {
      if (event.pointerType !== 'mouse') return;
      const card = event.target.closest('.product');
      if (!card || card.contains(event.relatedTarget)) return;
      const holder = card.querySelector('.product-photo');
      aim(holder, holder.getBoundingClientRect(), event);
      const slug = holder.getAttribute('href').split('/').pop();
      if (!asked.has(slug)) asked.set(slug, loadPhoto(slug).catch(() => null));
      const src = await asked.get(slug);
      if (!src || holder.querySelector('.reveal-top')) return;
      const image = holder.ownerDocument.createElement('img');
      image.className = 'reveal-top';
      image.alt = '';
      image.addEventListener('load', () => window.requestAnimationFrame(() => image.classList.add('is-ready')));
      image.src = src;
      holder.append(image);
    });
  }

  window.BPReveal = { origin, frame, cards };
})();
