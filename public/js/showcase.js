'use strict';
/*
 * "Look around the shop": tall photo panels. The one under the mouse, or with keyboard focus,
 * opens wide and shows what is sold there. Touch screens get every panel already open.
 *
 * A plain JavaScript rebuild of the free "Expand Image Cards" Framer component
 * (https://framer.com/m/AudienceExpandCards-5sHAya.js).
 */
(() => {
  // Photos taken in the shop. Titles come from the categories.
  const PANELS = [
    { slug: 'medicines', image: '/images/brand/store-interior.webp', text: 'Everyday medicines from our counter, or send us your prescription.' },
    { slug: 'branded-perfumes', image: '/images/products/alba-blue.jpg', text: 'Lattafa, Afnan, Rasasi and more.' },
    { slug: 'watches', image: '/images/products/clocks-fitness-shelf.webp', focus: '50% 22%', text: 'Wrist watches and wall clocks.' },
    { slug: 'health-care', image: '/images/products/gaysu-shampoo.webp', text: 'Shampoo and daily personal care.' },
    { slug: 'food', image: '/images/products/chocolate-gift-box.webp', text: 'Chocolates, coffee and sweeteners.' },
  ];

  /** Empty when fewer than three of the departments exist, so the row never looks broken. */
  function html(categories) {
    const { esc } = window.BP;
    const panels = PANELS.map((panel) => ({ ...panel, category: categories.find((c) => c.slug === panel.slug) })).filter((p) => p.category);
    if (panels.length < 3) return '';
    return `<ul class="showcase">${panels
      .map(
        (p, i) => `
        <li class="show-panel${i === 0 ? ' is-active' : ''}">
          <a href="/shop?category=${esc(p.slug)}">
            <img src="${p.image}" alt="" loading="lazy"${p.focus ? ` style="object-position:${p.focus}"` : ''}>
            <span class="show-text">
              <strong>${esc(p.category.name)}</strong>
              <span class="show-more"><span>
                <span class="show-line">${p.text}</span>
                <span class="show-button">View products${window.BPUI.icon('right')}</span>
              </span></span>
            </span>
          </a>
        </li>`
      )
      .join('')}</ul>`;
  }

  function start(root) {
    const panels = [...root.querySelectorAll('.show-panel')];
    const open = (chosen) => panels.forEach((panel) => panel.classList.toggle('is-active', panel === chosen));
    panels.forEach((panel) => {
      panel.addEventListener('pointerenter', (event) => event.pointerType === 'mouse' && open(panel));
      panel.addEventListener('focusin', () => open(panel));
    });
  }

  window.BPShowcase = { PANELS, html, start };
})();
