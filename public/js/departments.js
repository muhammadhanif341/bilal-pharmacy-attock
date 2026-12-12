'use strict';
/*
 * "Shop by category": the main departments as colour cards (photo above a panel matched to it),
 * and every other department in a row of small pills underneath, so none is hidden.
 *
 * A plain JavaScript rebuild of the free "Color Match Category" Framer component
 * (https://framer.com/m/ColorMatchCategoryCards-bV0gh0.js).
 */
(() => {
  // The large cards, in order: a photo chosen for this spot and the colour that goes with it.
  const FEATURED = [
    { slug: 'medicines', image: '/images/stock/capsules.jpg', tint: '#ffdf8a' },
    { slug: 'cosmetics', image: '/images/stock/lipstick.jpg', tint: '#ffc4cf' },
    { slug: 'medical-devices', image: '/images/stock/thermometer.jpg', tint: '#bfe9e0' },
    { slug: 'surgical', image: '/images/stock/firstaid.jpg', tint: '#ffc6ae' },
    { slug: 'health-care', image: '/images/products/gaysu-shampoo.webp', tint: '#cbeaa4' },
    { slug: 'branded-perfumes', image: '/images/products/alba-black.jpg', tint: '#c8d7ff' },
    { slug: 'watches', image: '/images/products/skmei-watch-rose.jpg', tint: '#eccfb6' },
    { slug: 'food', image: '/images/products/choco-bliss.webp', tint: '#dccbff' },
  ];
  // Used in turn for the small pills
  const PILL_TINTS = ['#e3f4ea', '#fde8ec', '#fff1cc', '#e6eefc'];

  const count = (n) => `${n} ${n === 1 ? 'product' : 'products'}`;

  function html(categories) {
    const { esc } = window.BP;
    const { icon } = window.BPUI;
    const main = FEATURED.map((pick) => ({ pick, category: categories.find((c) => c.slug === pick.slug) })).filter((m) => m.category);
    const rest = categories.filter((c) => !main.some((m) => m.category === c));

    const card = ({ pick, category: c }) => {
      // A photo the shop uploaded in the admin panel wins over the one chosen here
      const image = c.image.startsWith('/uploads/') ? c.image : pick.image;
      return `
        <li><a class="dept" href="/shop?category=${esc(c.slug)}" style="--tint: ${pick.tint}">
          <span class="dept-photo"><img src="${esc(image)}" alt="" loading="lazy"></span>
          <span class="dept-text">
            <strong>${esc(c.name)}</strong>
            <span class="dept-urdu" lang="ur" dir="rtl">${esc(c.urdu)}</span>
            <span class="dept-foot"><small>${count(c.count)}</small><span class="dept-go">${icon('go')}</span></span>
          </span>
        </a></li>`;
    };
    const pill = (c, i) => `
      <li><a class="dept-pill" href="/shop?category=${esc(c.slug)}" style="--tint: ${PILL_TINTS[i % PILL_TINTS.length]}">
        <img src="${esc(c.image)}" alt="" loading="lazy">
        <span><strong>${esc(c.name)}</strong><small>${count(c.count)}</small></span>
        ${icon('right')}
      </a></li>`;

    return `
      ${main.length ? `<ul class="depts">${main.map(card).join('')}</ul>` : ''}
      ${rest.length ? `<ul class="dept-pills">${rest.map(pill).join('')}</ul>` : ''}`;
  }

  window.BPDepartments = { FEATURED, html };
})();
