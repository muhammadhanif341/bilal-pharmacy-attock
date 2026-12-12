'use strict';
/*
 * Customer reviews on the product page: the score, the reviews themselves, and the form to write one.
 * The reviews turn on a curve with the words rising in, after the free "Review Arc" Framer component;
 * the stars in the form glow like its "Glow Star Rating" one. Only buyers can write a review.
 */
(() => {
  const ANGLE = 18; // degrees between two reviewers on the curve
  const RADIUS = 340;
  const CENTER_X = -245;
  const READ_SECONDS = 6.5;
  const TINTS = ['#15803d', '#0369a1', '#be185d', '#b45309', '#6d28d9', '#0f766e', '#b91c1c', '#4338ca'];
  const WORDS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const STAR = 'M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9z';

  const starShape = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR}"/></svg>`;

  /** Five stars, filled to the nearest half. */
  function stars(rating, extra = '') {
    const width = (Math.round(Math.max(0, Math.min(5, rating)) * 2) / 10) * 100;
    const row = starShape.repeat(5);
    return `<span class="stars ${extra}" role="img" aria-label="${rating} out of 5 stars"><span>${row}</span><span class="stars-full" style="width:${width}%">${row}</span></span>`;
  }

  function initials(name) {
    const words = String(name).replace(/\./g, '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '?';
    return (words[0][0] + (words.length > 1 ? words.at(-1)[0] : '')).toUpperCase();
  }

  const day = (value) =>
    new Date(value.replace(' ', 'T') + 'Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  /**
   * How far a reviewer is from the active one, counted in places. With five or more the curve is a loop;
   * with fewer it is a straight run, so that nobody jumps from one end to the other in plain sight.
   */
  function offset(index, position, total) {
    const off = index - position;
    if (total < 5) return off;
    const wrapped = ((off % total) + total) % total;
    return wrapped > total / 2 ? wrapped - total : wrapped;
  }

  /** Where one reviewer sits on the curve. On narrow screens only the neighbours are shown. */
  function place(off, stacked) {
    const distance = Math.abs(off);
    const angle = (off * ANGLE * Math.PI) / 180;
    let opacity;
    if (stacked) opacity = distance <= 1 ? 1 - distance * 0.45 : 0.55 - (distance - 1) * 1.1;
    else if (distance <= 1) opacity = 1;
    else opacity = distance <= 2 ? 1 - (distance - 1) * 0.55 : 0.45 - (distance - 2) * 0.9;
    const near = 1 - Math.min(1, distance);
    return {
      x: CENTER_X + RADIUS * Math.cos(angle),
      y: RADIUS * Math.sin(angle),
      opacity: Math.max(0, Math.min(1, opacity)),
      scale: 0.61 + 0.39 * near,
      shift: 18 * near,
    };
  }

  /** Long reviews stay on screen longer. */
  const readingTime = (text) => Math.max(READ_SECONDS, String(text).split(/\s+/).length * 0.35);

  function scoreHtml({ count, average, stars: spread }) {
    return `
      <div class="score">
        <p class="score-big"><strong>${average.toFixed(1)}</strong><span>out of 5</span></p>
        <div>${stars(average, 'large')}<p>${count} ${count === 1 ? 'review' : 'reviews'} from buyers</p></div>
        <ul class="bars" aria-label="Reviews by number of stars">
          ${spread
            .map(
              (n, i) =>
                `<li><span>${5 - i} star</span><span class="bar"><i style="width:${count ? Math.round((n / count) * 100) : 0}%"></i></span><span>${n}</span></li>`
            )
            .join('')}
        </ul>
      </div>`;
  }

  function faceHtml(review, i) {
    const { esc } = window.BP;
    return `
      <li class="rarc-face" style="--tint:${TINTS[i % TINTS.length]}">
        <button type="button" data-face="${i}" aria-label="Show the review from ${esc(review.name)}">
          <span class="rarc-avatar"><span>${esc(initials(review.name))}</span>
            <svg class="rarc-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="17" pathLength="100"/></svg>
          </span>
          <span class="rarc-name"><strong>${esc(review.name)}</strong><small>★ ${review.rating.toFixed(1)}${review.area ? ` · ${esc(review.area)}` : ''}</small></span>
        </button>
      </li>`;
  }

  function quoteHtml(review) {
    const { esc } = window.BP;
    const { icon } = window.BPUI;
    const words = `“${review.text}”`.split(/\s+/).map((word) => `<span>${esc(word)}</span>`);
    return `
      ${stars(review.rating, 'large')}
      <blockquote>${words.join(' ')}</blockquote>
      <p class="rarc-by"><strong>${esc(review.name)}</strong><span>${esc(day(review.created_at))}</span><span class="verified">${icon('check')}Verified buyer</span></p>`;
  }

  function arcHtml(list) {
    const { icon } = window.BPUI;
    const many = list.length > 1;
    return `
      <div class="rarc" role="group" aria-label="Customer reviews">
        <div class="rarc-dial">
          <div class="rarc-line" aria-hidden="true"></div>
          <ul>${list.map(faceHtml).join('')}</ul>
        </div>
        <div class="rarc-read">
          <div class="rarc-quote" aria-live="off">${quoteHtml(list[0])}</div>
          ${
            many
              ? `<div class="rarc-controls">
                  <button type="button" class="rarc-round" data-step="-1" aria-label="Previous review">${icon('right')}</button>
                  <button type="button" class="rarc-round" data-step="1" aria-label="Next review">${icon('right')}</button>
                  <button type="button" class="rarc-pause" aria-pressed="false">${icon('pause')}Pause</button>
                </div>`
              : ''
          }
        </div>
      </div>`;
  }

  /** A review written out as a WhatsApp message, for a store that cannot keep it. */
  function reviewMessage(product, rating, text, code) {
    return [
      `My review of ${product.name}:`,
      `${'★'.repeat(rating)}${'☆'.repeat(5 - rating)} (${rating} out of 5)`,
      text,
      ...(code ? [`Order number: ${code}`] : []),
    ].join('\n');
  }

  function emptyHtml(whatsapp) {
    const how = whatsapp
      ? ['Give your stars', 'Write a few words', 'Send it to us on WhatsApp']
      : ['Enter your order number', 'Give your stars and a few words', 'It shows here after our staff check it'];
    const ghosts = [-2, -1, 0, 1, 2]
      .map((off, i) => {
        const at = place(off, false);
        return `<li class="rarc-face" style="--tint:${TINTS[i]};transform:translate(${at.x.toFixed(0)}px,${at.y.toFixed(0)}px);opacity:${Math.max(0.45, at.opacity)}"><span class="rarc-avatar" style="transform:scale(${at.scale.toFixed(2)})"><span>★</span></span></li>`;
      })
      .join('');
    return `
      <div class="rarc is-empty">
        <div class="rarc-dial" aria-hidden="true"><div class="rarc-line"></div><ul>${ghosts}</ul></div>
        <div class="rarc-read">
          ${stars(0, 'large')}
          <h3>No reviews yet</h3>
          <p>${whatsapp ? 'Bought this from us? Tell us how it was.' : 'Bought this from us? Tell the next customer how it was.'}</p>
          <ol class="rarc-how">
            ${how.map((step) => `<li>${step}</li>`).join('')}
          </ol>
          <button type="button" class="btn" data-write>Write the first review</button>
        </div>
      </div>`;
  }

  function formHtml(whatsapp) {
    const code = (label) =>
      `<div class="field"><label for="review-code">${label}</label><input id="review-code" name="code" placeholder="BP123456" autocomplete="off"></div>`;
    return `
      <form class="review-form" id="review-form" novalidate hidden>
        <fieldset class="review-rate">
          <legend>How was it?</legend>
          <div class="star-input">
            ${[1, 2, 3, 4, 5]
              .map((n) => `<label><input type="radio" name="rating" value="${n}" aria-label="${n} of 5 stars, ${WORDS[n]}">${starShape}</label>`)
              .join('')}
          </div>
          <p class="review-word" aria-live="polite">Tap a star</p>
        </fieldset>
        <div class="review-fields">
          ${
            whatsapp
              ? code('Order number (if you have it)')
              : `<div class="two">
            ${code('Order number')}
            <div class="field"><label for="review-phone">Mobile number used</label><input id="review-phone" name="phone" type="tel" placeholder="0315 1234567" autocomplete="tel"></div>
          </div>`
          }
          <div class="field">
            <label for="review-text">Your review</label>
            <textarea id="review-text" name="text" rows="4" maxlength="600" placeholder="What did you like, or not like?"></textarea>
          </div>
          <p class="hint">${whatsapp ? 'WhatsApp opens with your review written out. Press send there.' : 'Only your first name and delivery area are shown. Your phone number is never shown.'}</p>
          <div class="form-error" role="alert"></div>
          <button class="btn large" type="submit">${whatsapp ? 'Send review on WhatsApp' : 'Send review'}</button>
        </div>
      </form>
      <div class="review-sent" role="status" hidden>
        <strong>${whatsapp ? 'Thank you. Now press send in WhatsApp.' : 'Thank you, your review is in.'}</strong>
        <p>${whatsapp ? 'Your review reaches the shop once you send the message.' : 'It will show on this page after our staff check it.'}</p>
      </div>`;
  }

  function html(reviews) {
    if (!reviews) return ''; // a store server that has not been restarted yet does not send them
    const has = reviews.count > 0;
    return `
      <section class="reviews" id="reviews" aria-labelledby="reviews-title">
        <div class="reviews-head">
          <div><h2 id="reviews-title">Customer reviews</h2><p>${reviews.whatsapp ? 'Bought this from us? Send your review to the shop on WhatsApp.' : 'Only customers who received this product can review it.'}</p></div>
          ${has ? '<button type="button" class="btn" data-write>Write a review</button>' : ''}
        </div>
        ${has ? scoreHtml(reviews) + arcHtml(reviews.list) : emptyHtml(reviews.whatsapp)}
        ${formHtml(reviews.whatsapp)}
      </section>`;
  }

  /** Makes the curve turn. Returns a function that stops everything. */
  function startArc(arc, list) {
    const faces = [...arc.querySelectorAll('.rarc-face')];
    const quote = arc.querySelector('.rarc-quote');
    const pauseButton = arc.querySelector('.rarc-pause');
    const total = list.length;
    const { icon } = window.BPUI;
    let active = 0;
    let target = 0; // may run past the ends, so the loop turns the short way
    let position = 0;
    let elapsed = 0;
    let paused = false;
    let hovering = false;
    let focused = false;
    let visible = true;
    let stacked = false;
    let frame = 0;
    let last = 0;

    function draw() {
      faces.forEach((face, i) => {
        const at = place(offset(i, position, total), stacked);
        face.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
        face.style.opacity = at.opacity.toFixed(2);
        face.style.visibility = at.opacity < 0.05 ? 'hidden' : 'visible';
        face.style.setProperty('--scale', at.scale.toFixed(3));
        face.style.setProperty('--shift', `${at.shift.toFixed(1)}px`);
      });
    }

    /** The words of the new review rise in one after another. */
    function reveal() {
      const words = [...quote.querySelectorAll('blockquote span')];
      const gap = Math.min(28, 1000 / words.length);
      words.forEach((word, i) =>
        word.animate?.(
          [
            { opacity: 0, transform: 'translateY(18px)', filter: 'blur(6px)' },
            { opacity: 1, transform: 'none', filter: 'blur(0)' },
          ],
          { duration: 600, delay: 80 + i * gap, easing: EASE, fill: 'backwards' }
        )
      );
    }

    function select(index, turn) {
      active = ((index % total) + total) % total;
      target += turn;
      elapsed = 0;
      quote.innerHTML = quoteHtml(list[active]);
      faces.forEach((face, i) => {
        face.classList.toggle('is-active', i === active);
        const ring = face.querySelector('circle');
        ring.style.strokeDashoffset = '100';
      });
      reveal();
    }

    const step = (by) => select(active + by, total < 5 ? (((active + by) % total) + total) % total - active : by);

    function tick(now) {
      const seconds = last ? Math.min((now - last) / 1000, 0.25) : 0;
      last = now;
      if (total > 1 && !paused && !hovering && !focused && visible) {
        elapsed += seconds;
        const wait = readingTime(list[active].text);
        faces[active].querySelector('circle').style.strokeDashoffset = String(100 - Math.min(elapsed / wait, 1) * 100);
        if (elapsed >= wait) step(1);
      }
      if (Math.abs(target - position) > 0.001) {
        position += (target - position) * Math.min(1, seconds * 6);
        draw();
      } else if (position !== target) {
        position = target;
        draw();
      }
      frame = window.requestAnimationFrame(tick);
    }

    arc.addEventListener('click', (event) => {
      const face = event.target.closest('[data-face]');
      if (face) {
        const index = Number(face.dataset.face);
        const turn = Math.round(offset(index, active, total));
        if (turn) select(index, turn);
        return;
      }
      const arrow = event.target.closest('[data-step]');
      if (arrow) {
        step(Number(arrow.dataset.step));
        quote.setAttribute('aria-live', 'polite');
        return;
      }
      if (event.target.closest('.rarc-pause')) {
        paused = !paused;
        pauseButton.setAttribute('aria-pressed', String(paused));
        pauseButton.innerHTML = paused ? `${icon('play')}Play` : `${icon('pause')}Pause`;
      }
    });
    // Reading: hold still while the mouse or the keyboard is on the card
    arc.addEventListener('pointerenter', (event) => (hovering = event.pointerType === 'mouse'));
    arc.addEventListener('pointerleave', () => (hovering = false));
    arc.addEventListener('focusin', (event) => (focused = event.target.matches(':focus-visible')));
    arc.addEventListener('focusout', () => (focused = false));

    const sizes = new window.ResizeObserver(([entry]) => {
      stacked = entry.contentRect.width < 760;
      arc.classList.toggle('is-stacked', stacked);
      draw();
    });
    sizes.observe(arc);
    const seen = new window.IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    seen.observe(arc);

    faces[0].classList.add('is-active');
    draw();
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frame);
      sizes.disconnect();
      seen.disconnect();
    };
  }

  function startForm(section, product, whatsapp) {
    const form = section.querySelector('.review-form');
    const sent = section.querySelector('.review-sent');
    const error = form.querySelector('.form-error');
    const word = form.querySelector('.review-word');
    const labels = [...form.querySelectorAll('.star-input label')];
    let chosen = 0;
    const light = (n) => {
      labels.forEach((label, i) => label.classList.toggle('is-lit', i < n));
      word.textContent = n ? WORDS[n] : 'Tap a star';
    };
    labels.forEach((label, i) => {
      label.addEventListener('pointerenter', () => light(i + 1));
      label.querySelector('input').addEventListener('change', () => light((chosen = i + 1)));
    });
    form.querySelector('.star-input').addEventListener('pointerleave', () => light(chosen));

    const open = () => {
      if (!sent.hidden) return sent.scrollIntoView({ behavior: 'smooth', block: 'center' });
      form.hidden = false;
      // Saved by the order tracking page, so a buyer does not have to type it again
      try {
        const saved = JSON.parse(window.sessionStorage.getItem('bp_review'));
        if (saved) {
          form.elements.namedItem('code').value ||= saved.code;
          form.elements.namedItem('phone').value ||= saved.phone;
        }
        // (On the online copy there is no phone box, and nothing is ever saved for it)
      } catch {}
      form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    section.querySelectorAll('[data-write]').forEach((button) => button.addEventListener('click', open));

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.textContent = '';
      if (!chosen) {
        error.textContent = 'Choose a star rating from 1 to 5.';
        return;
      }
      if (whatsapp) {
        const comment = form.elements.namedItem('text').value.trim();
        if (comment.length < 10) {
          error.textContent = 'Enter your review (at least 10 characters).';
          return;
        }
        const code = form.elements.namedItem('code').value.trim();
        window.open(whatsapp(reviewMessage(product, chosen, comment, code)), '_blank', 'noopener');
        form.hidden = true;
        sent.hidden = false;
        return;
      }
      const button = form.querySelector('[type=submit]');
      button.disabled = true;
      try {
        await window.BP.api(`/api/products/${encodeURIComponent(product.slug)}/reviews`, {
          method: 'POST',
          body: {
            code: form.elements.namedItem('code').value,
            phone: form.elements.namedItem('phone').value,
            text: form.elements.namedItem('text').value,
            rating: chosen,
          },
        });
        form.hidden = true;
        sent.hidden = false;
      } catch (err) {
        error.textContent = err.message;
        button.disabled = false;
      }
    });
    return open;
  }

  /** Wires up the section. Returns a function that tidies up when the visitor leaves. */
  function start(section, product, reviews, whatsapp) {
    if (!section) return null;
    const open = startForm(section, product, reviews.whatsapp ? whatsapp : null);
    if (new URLSearchParams(window.location.search).has('review')) open();
    const arc = section.querySelector('.rarc:not(.is-empty)');
    return arc ? startArc(arc, reviews.list) : null;
  }

  window.BPReviews = { reviewMessage, stars, initials, offset, place, readingTime, html, start };
})();
