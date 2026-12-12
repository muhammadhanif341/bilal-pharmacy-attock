'use strict';
/*
 * The product page: photos, price and buying, how the order reaches you, then tabs with the facts.
 * The three-step order line follows the free "Modern Timeline" Framer component.
 */
(() => {
  // From RULES-AND-REGULATIONS.md, section 6. Keep the two in step.
  const EXCHANGE = ['cosmetics', 'branded-perfumes', 'herbal-perfumes', 'ladies-bags', 'wallets', 'watches', 'glasses', 'fitness', 'office-furniture'];
  const NO_RETURN = {
    medicines: 'Medicines and food supplements cannot be returned once delivered correctly.',
    food: 'Food, chocolates and candies cannot be returned once delivered correctly.',
    undergarments: 'Undergarments cannot be returned, for hygiene.',
    surgical: 'Used surgical items and personal medical supplies cannot be returned.',
    'health-care': 'Opened personal-care items cannot be returned.',
    jewellery: 'Earrings and other pierced jewellery cannot be returned.',
  };
  const WARRANTY = ['watches', 'medical-devices', 'fitness'];

  /** What the shop's rules say about sending this kind of product back. */
  function returnRules(category) {
    const rules = ['Wrong, damaged, expired or missing item: tell us within 24 hours of delivery and we replace or refund it.'];
    if (EXCHANGE.includes(category)) rules.push('Unused, in its sealed packing and with the bill: you can exchange it within 3 days.');
    if (NO_RETURN[category]) rules.push(NO_RETURN[category]);
    if (WARRANTY.includes(category)) rules.push('Only the maker’s or brand’s warranty applies, where one is offered. Keep your bill.');
    return rules;
  }

  const stockLine = (stock) =>
    stock === 0
      ? '<p class="stock out">Out of stock. Ask us on WhatsApp when it is back.</p>'
      : stock <= 5
        ? `<p class="stock low">Only ${stock} left</p>`
        : '<p class="stock in">In stock</p>';

  function html(p, { settings, whatsapp, reviews }) {
    const { esc, money } = window.BP;
    const { icon, discount } = window.BPUI;
    const photos = [p.image, ...(p.photos || [])].filter(Boolean);
    const off = discount(p);
    const fee = Math.min(...settings.delivery_areas.map((a) => a.fee));
    const buying = p.stock > 0;
    const add = `data-add="${p.id}" data-count="1" data-max="${p.stock}" data-name="${esc(p.name)}"`;
    const steps = [
      ['bag', 'You order', 'Online or on WhatsApp'],
      p.rx ? ['shield', 'Pharmacist checks', 'Your prescription is read first'] : ['phone', 'We call you', 'To confirm before delivery'],
      ['truck', 'We deliver', 'Usually the same day in Attock City'],
    ];
    const facts = [
      ['Brand', p.brand],
      ['Pack or size', p.unit],
      ['Department', p.category_name],
      ['Prescription', p.rx ? 'Needed' : 'Not needed'],
    ].filter(([, value]) => value); // leave out what the shop has not filled in
    const rows = (pairs) => `<dl class="spec">${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;

    return `
      <div class="detail">
        <div class="detail-media">${window.BPGallery.html(photos.length ? photos : ['/images/brand/logo-b.jpg'], p.name)}</div>
        <div class="detail-info">
          <p class="detail-brand"><a href="/shop?category=${esc(p.category)}">${esc(p.brand || p.category_name)}</a></p>
          <h1>${esc(p.name)}</h1>
          ${
            reviews?.count
              ? `<button type="button" class="detail-rating">${window.BPReviews.stars(reviews.average)}<strong>${reviews.average.toFixed(1)}</strong><span>${reviews.count} ${reviews.count === 1 ? 'review' : 'reviews'}</span></button>`
              : ''
          }
          <ul class="chips">
            ${p.unit ? `<li>${esc(p.unit)}</li>` : ''}
            <li>${esc(p.category_name)}</li>
            ${p.rx ? '<li class="rx">Prescription</li>' : ''}
          </ul>
          <p class="detail-price"><strong>${money(p.price)}</strong>${off ? `<s>${money(p.old_price)}</s><span class="sticker">${off}% off</span>` : ''}</p>
          ${off ? `<p class="save">You save ${money(p.old_price - p.price)}</p>` : ''}
          ${stockLine(p.stock)}
          <p class="detail-text">${esc(p.description)}</p>
          ${p.rx ? '<p class="notice"><strong>Prescription required.</strong> You can upload a photo of it at checkout. A pharmacist checks it before we deliver.</p>' : ''}
          ${
            buying
              ? `<div class="buy-row">
                  <div class="stepper">
                    <button type="button" data-change="-1" aria-label="One less">−</button>
                    <span id="qty" aria-live="polite">1</span>
                    <button type="button" data-change="1" aria-label="One more">+</button>
                  </div>
                  <button class="btn large" type="button" id="buy" ${add}>${icon('bag')}Add to cart</button>
                </div>`
              : ''
          }
          <div class="buy-more">
            ${buying ? `<button class="btn large buy-now" type="button" data-buy="${p.id}" data-count="1" data-max="${p.stock}">Buy now</button>` : ''}
            <a class="btn secondary large" target="_blank" rel="noopener"
              href="${esc(whatsapp(`Assalam o Alaikum, I want to order: ${p.name} (${money(p.price)})`))}">${icon('chat')}Ask on WhatsApp</a>
          </div>
          <ol class="journey" aria-label="How your order reaches you">
            ${steps.map(([name, title, text]) => `<li><span class="journey-icon">${icon(name)}</span><strong>${title}</strong><small>${text}</small></li>`).join('')}
          </ol>
          <ul class="assurances">
            <li>${icon('truck')}<span><strong>Home delivery</strong> from ${money(fee)}${settings.free_delivery_over ? `, free over ${money(settings.free_delivery_over)}` : ''}</span></li>
            <li>${icon('cash')}<span><strong>Cash on delivery</strong> or bank transfer</span></li>
          </ul>
        </div>
      </div>

      <div class="detail-tabs">
        ${window.BPPills.html(
          [
            { id: 'details', label: 'Details' },
            { id: 'delivery', label: 'Delivery and payment' },
            { id: 'returns', label: 'Returns' },
          ],
          'About this product'
        )}
        <section class="tab-panel" data-panel="details" aria-label="Details">
          ${rows(facts)}
        </section>
        <section class="tab-panel" data-panel="delivery" aria-label="Delivery and payment" hidden>
          ${rows(settings.delivery_areas.map((a) => [a.name, money(a.fee)]))}
          <p>${settings.free_delivery_over ? `Delivery is free on orders of ${money(settings.free_delivery_over)} or more. ` : ''}Orders in Attock City are usually delivered the same day. Orders placed late at night are delivered the next day.</p>
          <p>Pay cash when your parcel arrives, or by bank transfer or mobile wallet after we confirm your order.</p>
        </section>
        <section class="tab-panel" data-panel="returns" aria-label="Returns" hidden>
          <ul>${returnRules(p.category).map((rule) => `<li>${rule}</li>`).join('')}</ul>
          <p><a href="/rules">Read all the rules</a></p>
        </section>
      </div>

      ${
        buying
          ? `<div class="buybar">
              <img src="${esc(p.image)}" alt="">
              <p><strong>${esc(p.name)}</strong><span>${money(p.price)}</span></p>
              <button class="btn" type="button" ${add}>${icon('bag')}Add to cart</button>
            </div>`
          : ''
      }`;
  }

  /** Wires up the page. Returns a function that tidies up when the visitor leaves. */
  function start(root) {
    window.BPGallery.start(root.querySelector('.gallery'));

    const panels = [...root.querySelectorAll('.tab-panel')];
    window.BPPills.start(root.querySelector('.pills'), (id) => panels.forEach((panel) => (panel.hidden = panel.dataset.panel !== id)));

    // The score under the name jumps down to the reviews
    root.querySelector('.detail-rating')?.addEventListener('click', () => root.querySelector('#reviews').scrollIntoView({ behavior: 'smooth' }));

    const row = root.querySelector('.buy-row');
    if (!row) return null;
    const shown = root.querySelector('#qty');
    const buyers = [...root.querySelectorAll('[data-count]')];
    root.querySelectorAll('[data-change]').forEach((button) =>
      button.addEventListener('click', () => {
        const max = Math.min(Number(buyers[0].dataset.max), 50);
        const next = Math.max(1, Math.min(Number(shown.textContent) + Number(button.dataset.change), max));
        shown.textContent = next;
        buyers.forEach((buyer) => (buyer.dataset.count = next));
      })
    );

    // A small bar follows the visitor once they have scrolled past the main buttons
    const bar = root.querySelector('.buybar');
    const header = document.querySelector('.header');
    const follow = () => {
      // On wide screens the header stays on top, so the buttons are gone once they slide under it
      const covered = window.getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0;
      bar.classList.toggle('is-shown', row.getBoundingClientRect().bottom < covered);
    };
    window.addEventListener('scroll', follow, { passive: true });
    follow();
    return () => window.removeEventListener('scroll', follow);
  }

  window.BPProduct = { returnRules, html, start };
})();
