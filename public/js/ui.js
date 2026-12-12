'use strict';
// Small building blocks used all over the store: icons, product cards, free delivery progress.
(() => {
  const PATHS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
    truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.6a1 1 0 0 0-.2-.6l-3.5-4.4a1 1 0 0 0-.8-.4H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
    rx: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/><path d="M12 12v6"/>',
    cash: '<rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.500 20.500 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.500-1.200 6.200-2.700a1.200 1.200 0 0 1 1.600 0C14.500 3.800 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    swap: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.700L3 16"/><path d="M3 21v-5h5"/>',
    chat: '<path d="M7.900 20A9 9 0 1 0 4 16.100L2 22Z"/>',
    phone: '<path d="M22 16.900v3a2 2 0 0 1-2.200 2 19.800 19.800 0 0 1-8.600-3.100 19.500 19.500 0 0 1-6-6 19.800 19.800 0 0 1-3.100-8.700A2 2 0 0 1 4.100 2h3a2 2 0 0 1 2 1.700c.1 1 .4 1.900.7 2.800a2 2 0 0 1-.5 2.100L8.100 9.900a16 16 0 0 0 6 6l1.300-1.300a2 2 0 0 1 2.100-.4c.9.3 1.800.6 2.800.7a2 2 0 0 1 1.700 2z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    grid: '<rect width="7" height="7" x="3" y="3" rx="1.500"/><rect width="7" height="7" x="14" y="3" rx="1.500"/><rect width="7" height="7" x="14" y="14" rx="1.500"/><rect width="7" height="7" x="3" y="14" rx="1.500"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    go: '<path d="M7 17 17 7M8 7h9v9"/>',
    pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
    play: '<path d="m6 3 14 9-14 9V3z"/>',
    home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    instagram: '<rect width="20" height="20" x="2" y="2" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.500 6.500h.01"/>',
  };

  const icon = (name) =>
    `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || ''}</svg>`;

  /** Whole percent taken off, or 0 when the product is not on sale. */
  const discount = (p) => (p.old_price > p.price ? Math.round((1 - p.price / p.old_price) * 100) : 0);

  /** How close an order is to free delivery. Null when the shop does not offer it. */
  function freeDelivery(subtotal, threshold) {
    if (!threshold) return null;
    return {
      left: Math.max(0, threshold - subtotal),
      percent: Math.min(100, Math.floor((subtotal / threshold) * 100)),
    };
  }

  function productCard(p) {
    const { esc, money } = window.BP;
    const off = discount(p);
    const href = `/product/${esc(p.slug)}`;
    return `
      <article class="product">
        <a class="product-photo" href="${href}" tabindex="-1" aria-hidden="true">
          <img src="${esc(p.image)}" alt="" loading="lazy">
        </a>
        <div class="product-badges">
          ${off ? `<span class="sticker">${off}% off</span>` : ''}
          ${p.rx ? '<span class="rx">Prescription</span>' : ''}
        </div>
        <div class="product-body">
          <p class="product-brand">${esc(p.brand || p.category_name)}</p>
          <h3><a href="${href}">${esc(p.name)}</a></h3>
          <p class="product-unit">${esc(p.unit)}</p>
          <div class="product-foot">
            <p class="price"><strong>${money(p.price)}</strong>${off ? ` <s>${money(p.old_price)}</s>` : ''}</p>
            ${
              p.stock > 0
                ? `<button class="add-btn" type="button" data-add="${p.id}" data-max="${p.stock}" data-name="${esc(p.name)}" aria-label="Add ${esc(p.name)} to cart">${icon('plus')}<span>Add</span></button>`
                : '<span class="sold-out">Out of stock</span>'
            }
          </div>
        </div>
      </article>`;
  }

  /** The cart written out as a WhatsApp message, for when the store cannot take orders itself. */
  function orderMessage(lines) {
    const { money } = window.BP;
    const items = lines.map((l) => `${l.qty} x ${l.name} (${money(l.price * l.qty)})`);
    const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
    return [
      'Assalam o Alaikum, I want to order:',
      ...items,
      `Items total: ${money(total)}`,
      ...(lines.some((l) => l.rx) ? ['I will send a photo of my prescription.'] : []),
      '',
      'My name:',
      'My address:',
    ].join('\n');
  }

  window.BPUI = { icon, discount, freeDelivery, productCard, orderMessage };
})();
