'use strict';
/*
 * Perfumes standing on a curve that turns slowly by itself and can be dragged.
 * The one at the front is named underneath, with Add to cart.
 *
 * The shop asked for it to keep turning, so it does even where the computer has animation
 * effects switched off. The Pause button is there for anyone who wants it still.
 *
 * A plain JavaScript rebuild of the free "CurvedGalleryArc" Framer component
 * (https://framer.com/m/CurvedGalleryArc-qwHMD7.js).
 */
(() => {
  const CURVE = 40; // the component's own setting: 0 is flat, 300 wraps into a ring
  const AUTO_SPEED = 0.22; // cards passing each second

  /** How tightly the cards curve, for a stage `width` wide with `span` px from one card to the next. */
  function geometry(width, span, curve = CURVE) {
    const strength = Math.min(1, Math.abs(curve) / 300);
    const sign = curve < 0 ? -1 : 1;
    const count = Math.max(10, Math.min(40, Math.ceil(width / span) + 10));
    const half = Math.floor(count / 2);
    let angleStep = strength === 0 ? 0 : 0.04 + strength * 0.2;
    if (sign === 1 && strength > 0) {
      const wrap = strength ** 2.2;
      angleStep = (half * angleStep * (1 - wrap) + Math.PI * 2 * 0.98 * wrap) / half;
    }
    const radius = angleStep === 0 ? 0 : span / angleStep;
    return { sign, count, half, angleStep, radius, edgeCos: Math.cos(half * angleStep) };
  }

  /** Where the card `relative` steps away from the front one stands. */
  function place(relative, shape, span) {
    const fade = Math.min(1, Math.abs(relative) / Math.max(1, shape.half));
    const opacity = 1 - fade * 0.15;
    const order = 1000 - Math.round(Math.abs(relative) * 10);
    if (!shape.angleStep) return { x: relative * span, z: 0, turn: 0, opacity, order };
    const theta = relative * shape.angleStep;
    return {
      x: Math.sin(theta) * shape.radius,
      z: (Math.cos(theta) - (1 + shape.edgeCos) / 2) * shape.radius * shape.sign,
      turn: (theta * 180 * shape.sign) / Math.PI,
      opacity,
      order,
    };
  }

  /** How many cards go round: every product the same number of times, and enough to fill the curve. */
  const ringSize = (products, count) => (products ? products * Math.ceil(count / products) : 0);

  /** Signed steps from the front to card `index`, going round the ring the short way. */
  const stepsFromFront = (index, offset, size) => ((((index - offset + size / 2) % size) + size) % size) - size / 2;

  function html(products) {
    const { esc } = window.BP;
    const { icon } = window.BPUI;
    if (!products.length) return '';
    // The second and later copies of a product are decoration: not read out, not tabbed to
    const cards = Array.from({ length: ringSize(products.length, 20) }, (_, i) => {
      const p = products[i % products.length];
      const copy = i >= products.length;
      return `<a class="arc-card" href="/product/${esc(p.slug)}" draggable="false" data-index="${i}" ${copy ? 'aria-hidden="true" tabindex="-1"' : `aria-label="${esc(p.name)}"`}><img src="${esc(p.image)}" alt="" draggable="false"></a>`;
    }).join('');
    return `
      <div class="arc">
        <div class="arc-stage" role="region" aria-label="Perfume gallery. It turns by itself; drag to turn it."><div class="arc-ring">${cards}</div></div>
        <div class="arc-bar">
          <button type="button" class="arc-arrow" data-turn="-1" aria-label="Previous perfume">${icon('right')}</button>
          <div class="arc-info"></div>
          <button type="button" class="arc-arrow" data-turn="1" aria-label="Next perfume">${icon('right')}</button>
        </div>
        <button type="button" class="arc-pause" aria-pressed="false">${icon('pause')}<span>Pause</span></button>
      </div>`;
  }

  /** The name, price and buttons for the perfume at the front. */
  function info(p) {
    const { esc, money } = window.BP;
    return `
      <p class="arc-brand">${esc(p.brand || p.category_name || '')}</p>
      <h3>${esc(p.name)}</h3>
      <p class="arc-price">${money(p.price)}</p>
      <div class="arc-actions">
        ${p.stock > 0 ? `<button type="button" class="btn accent" data-add="${p.id}" data-max="${p.stock}" data-name="${esc(p.name)}">Add to cart</button>` : '<span class="sold-out">Out of stock</span>'}
        <a class="btn arc-view" href="/product/${esc(p.slug)}">View details</a>
      </div>`;
  }

  /** Turns the gallery. Returns a function that stops it. */
  function start(root, products) {
    const stage = root.querySelector('.arc-stage');
    const cards = [...root.querySelectorAll('.arc-card')];
    const panel = root.querySelector('.arc-info');
    const bar = root.querySelector('.arc-bar');
    const size = cards.length;
    let offset = 0;
    let velocity = AUTO_SPEED;
    let paused = false; // by the Pause button
    let target = null; // where an arrow or the keyboard is turning to
    let front = -1;
    let drag = null;
    let dragged = false;
    let choosing = false; // the mouse is over the name and buttons
    let visible = true;
    let frame = 0;
    let last = 0;
    let span = 1;
    let shape = null;

    function measure() {
      span = cards[0].offsetWidth + 22;
      shape = geometry(stage.offsetWidth, span);
    }

    function draw() {
      cards.forEach((card, i) => {
        const relative = stepsFromFront(i, offset, size);
        const shown = Math.abs(relative) <= shape.half;
        card.style.visibility = shown ? 'visible' : 'hidden';
        if (!shown) return;
        const spot = place(relative, shape, span);
        card.style.transform = `translate(-50%, -50%) translateX(${spot.x}px) translateZ(${spot.z}px) rotateY(${spot.turn}deg)`;
        card.style.opacity = spot.opacity;
        card.style.zIndex = spot.order;
      });
      const nearest = ((Math.round(offset) % products.length) + products.length) % products.length;
      if (nearest !== front) {
        front = nearest;
        // Leave the buttons alone while the keyboard is on them
        const held = document.activeElement;
        if (!(panel.contains(held) && held.matches(':focus-visible'))) panel.innerHTML = info(products[front]);
      }
    }

    function tick(time) {
      if (!root.isConnected) return;
      const dt = last ? Math.min(0.25, (time - last) / 1000) : 0;
      last = time;
      if (!drag) {
        if (target !== null) {
          offset += (target - offset) * Math.min(1, dt * 9);
          if (Math.abs(target - offset) < 0.002) {
            offset = target;
            target = null;
          }
        } else {
          // Ease back to the slow turn. Rest while a perfume is being chosen, so it cannot
          // change under the pointer or the keyboard just as Add to cart is pressed
          const held = document.activeElement;
          const keyboard = root.contains(held) && held.matches(':focus-visible');
          const rest = paused || choosing || keyboard ? 0 : AUTO_SPEED;
          velocity += (rest - velocity) * (1 - Math.exp(-3 * dt));
          offset += velocity * dt;
        }
      }
      draw();
      if (visible) frame = window.requestAnimationFrame(tick);
    }

    const run = () => {
      window.cancelAnimationFrame(frame);
      last = 0;
      frame = window.requestAnimationFrame(tick);
    };

    stage.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, start: event.clientX, time: performance.now() };
      dragged = false;
      target = null;
      velocity = 0;
    });
    stage.addEventListener('pointermove', (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      // Only a real movement counts as a drag, so that a tap still opens the product
      if (!dragged && Math.abs(event.clientX - drag.start) < 6) return;
      if (!dragged) {
        dragged = true;
        stage.setPointerCapture(event.pointerId);
      }
      const now = performance.now();
      const moved = (event.clientX - drag.x) / span;
      offset -= moved;
      velocity = Math.max(-6, Math.min(6, -moved / Math.max(0.008, (now - drag.time) / 1000)));
      drag.x = event.clientX;
      drag.time = now;
    });
    const release = () => (drag = null);
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    window.addEventListener('pointerup', release);
    stage.addEventListener('click', (event) => {
      if (!dragged) return;
      event.preventDefault();
      event.stopPropagation();
    }, true);
    bar.addEventListener('pointerenter', (event) => {
      choosing = event.pointerType === 'mouse';
      if (choosing) velocity = 0;
    });
    bar.addEventListener('pointerleave', () => (choosing = false));
    stage.addEventListener('focusin', (event) => {
      const card = event.target.closest('.arc-card');
      // Keyboard only: a mouse press also focuses the card, and must not pull the gallery back after a drag
      if (card && card.matches(':focus-visible')) target = offset + stepsFromFront(Number(card.dataset.index), offset, size);
    });
    root.addEventListener('click', (event) => {
      const pause = event.target.closest('.arc-pause');
      if (pause) {
        paused = !paused;
        velocity = 0;
        pause.setAttribute('aria-pressed', paused);
        pause.innerHTML = `${window.BPUI.icon(paused ? 'play' : 'pause')}<span>${paused ? 'Play' : 'Pause'}</span>`;
        return;
      }
      const arrow = event.target.closest('[data-turn]');
      if (!arrow) return;
      target = Math.round(target ?? offset) + Number(arrow.dataset.turn);
      velocity = 0;
    });

    const resize = window.ResizeObserver ? new window.ResizeObserver(() => { measure(); draw(); }) : null;
    resize?.observe(stage);
    const watch = window.IntersectionObserver
      ? new window.IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting;
          if (visible) run();
        })
      : null;
    watch?.observe(root);

    measure();
    draw();
    run();

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('pointerup', release);
      resize?.disconnect();
      watch?.disconnect();
    };
  }

  window.BPArc = { geometry, place, ringSize, stepsFromFront, html, info, start };
})();
