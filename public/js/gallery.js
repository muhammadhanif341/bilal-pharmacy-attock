'use strict';
/*
 * Product photo gallery: thumbnails, a large photo, arrows, a counter, hover zoom,
 * swipe and arrow keys.
 *
 * A plain JavaScript rebuild of the "Etagere" Framer component
 * (https://framer.com/m/Etagere-x8IXs3.js), so the store does not need React or Framer.
 */
window.BPGallery = (() => {
  const ZOOM = 2;

  /** The photo `step` places away, going round from the last to the first. */
  const move = (index, step, total) => (((index + step) % total) + total) % total;

  /** 1 or -1 for a sideways swipe to the next or previous photo, 0 for anything else. */
  const swipeStep = (dx, dy) => (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.4 ? (dx < 0 ? 1 : -1) : 0);

  const arrow = (path) =>
    `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;

  /** With a single photo there is nothing to switch between, so only the photo is shown. */
  function html(photos, name) {
    const { esc } = window.BP;
    const many = photos.length > 1;
    const thumbs = photos
      .map(
        (src, n) =>
          `<button type="button" class="gallery-thumb" data-photo="${n}" aria-label="Show photo ${n + 1}" aria-current="${n === 0}"><img src="${esc(src)}" alt="" draggable="false"></button>`
      )
      .join('');
    const slides = photos
      .map(
        (src, n) =>
          `<div class="gallery-slide" aria-hidden="${n !== 0}" style="--photo: url('${esc(encodeURI(src).replace(/'/g, '%27'))}')"><img src="${esc(src)}" alt="${esc(many ? `${name}, photo ${n + 1}` : name)}" draggable="false"></div>`
      )
      .join('');
    return `
      <div class="gallery" role="group" aria-roledescription="carousel" aria-label="Photos of ${esc(name)}"${many ? ' tabindex="0"' : ''}>
        ${many ? `<div class="gallery-thumbs">${thumbs}</div>` : ''}
        <div class="gallery-stage">
          <div class="gallery-track">${slides}</div>
          ${
            many
              ? `<span class="gallery-count" aria-live="polite">1 / ${photos.length}</span>
                 <div class="gallery-arrows">
                   <button type="button" data-step="-1" aria-label="Previous photo">${arrow('M19 12H5.5M11 6l-6 6 6 6')}</button>
                   <button type="button" data-step="1" aria-label="Next photo">${arrow('M5 12h13.5M13 6l6 6-6 6')}</button>
                 </div>`
              : ''
          }
        </div>
      </div>`;
  }

  /** Makes a gallery already on the page respond to clicks, keys, swipes and the mouse. */
  function start(root) {
    const stage = root.querySelector('.gallery-stage');
    const track = root.querySelector('.gallery-track');
    const slides = [...track.children];
    const thumbs = [...root.querySelectorAll('.gallery-thumb')];
    const count = root.querySelector('.gallery-count');
    let index = 0;
    let press = null;

    const unzoom = () => (slides[index].firstElementChild.style.transform = '');

    function show(next) {
      if (next === index) return;
      unzoom();
      index = next;
      track.style.transform = `translateX(${-100 * index}%)`;
      slides.forEach((slide, n) => slide.setAttribute('aria-hidden', n !== index));
      thumbs.forEach((thumb, n) => thumb.setAttribute('aria-current', n === index));
      count.textContent = `${index + 1} / ${slides.length}`;
      // Keep the chosen thumbnail in view without scrolling the page.
      const thumb = thumbs[index];
      const list = thumb.parentElement;
      list.scrollTo({
        left: thumb.offsetLeft - (list.clientWidth - thumb.offsetWidth) / 2,
        top: thumb.offsetTop - (list.clientHeight - thumb.offsetHeight) / 2,
        behavior: 'smooth',
      });
    }

    root.addEventListener('click', (event) => {
      const thumb = event.target.closest('[data-photo]');
      const button = event.target.closest('[data-step]');
      if (thumb) show(Number(thumb.dataset.photo));
      else if (button) show(move(index, Number(button.dataset.step), slides.length));
    });

    root.addEventListener('keydown', (event) => {
      if (slides.length < 2) return;
      const target = {
        ArrowLeft: move(index, -1, slides.length),
        ArrowRight: move(index, 1, slides.length),
        Home: 0,
        End: slides.length - 1,
      }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      show(target);
    });

    stage.addEventListener('pointerdown', (event) => {
      unzoom();
      press = event.target.closest('button') ? null : { x: event.clientX, y: event.clientY };
    });
    stage.addEventListener('pointerup', (event) => {
      if (!press) return;
      const step = swipeStep(event.clientX - press.x, event.clientY - press.y);
      press = null;
      if (step && slides.length > 1) show(move(index, step, slides.length));
    });
    stage.addEventListener('pointercancel', () => (press = null));

    // Zoom follows the mouse. Touch screens swipe instead.
    stage.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' || event.target.closest('button')) return unzoom();
      const box = stage.getBoundingClientRect();
      const photo = slides[index].firstElementChild;
      photo.style.transformOrigin = `${((event.clientX - box.left) / box.width) * 100}% ${((event.clientY - box.top) / box.height) * 100}%`;
      photo.style.transform = `scale(${ZOOM})`;
    });
    stage.addEventListener('pointerleave', unzoom);
  }

  return { move, swipeStep, html, start };
})();
