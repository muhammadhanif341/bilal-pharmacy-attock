'use strict';
// The category menu in the shop header. One white card sits under the bar. It glides and
// resizes from one category to the next, and each category shows its own products.
// On phones the same card becomes a simple list under the bar.
(() => {
  const SHOWN = 4; // products shown for each category
  const EDGE = 28; // the little arrow never gets closer than this to a corner of the card

  /**
   * Puts the card under its button without letting it leave the page content.
   * Every number is in pixels, counted from the left edge of the bar.
   */
  function place(trigger, size, bounds) {
    const middle = trigger.left + trigger.width / 2;
    const left = Math.round(Math.max(bounds.left, Math.min(middle - size.width / 2, bounds.right - size.width)));
    const caret = Math.round(Math.max(EDGE, Math.min(middle - left, size.width - EDGE)));
    return { left, caret };
  }

  const countLabel = (n) => `${n} ${n === 1 ? 'product' : 'products'}`;

  function categoryHead(category) {
    const { esc } = window.BP;
    const { icon } = window.BPUI;
    return `
      <div class="menu-head">
        <p><strong>${esc(category.name)}</strong>${category.urdu ? `<span class="menu-urdu" lang="ur" dir="rtl">${esc(category.urdu)}</span>` : ''}</p>
        <a class="more" href="/shop?category=${esc(category.slug)}">See all ${esc(countLabel(category.count))}${icon('right')}</a>
      </div>`;
  }

  /** What sits under the heading. Pass null for products while they are still loading. */
  function categoryBody(category, products, failed = false) {
    const { esc, money } = window.BP;
    if (products === null) {
      const card = '<li><span class="menu-photo"></span><i></i><i></i></li>';
      return `<ul class="menu-products menu-skel" aria-hidden="true">${card.repeat(SHOWN)}</ul>`;
    }
    if (failed) return '<p class="menu-note">We could not load these products. Use “See all” to open the department.</p>';
    if (!products.length) return '<p class="menu-note">No products are listed here yet.</p>';

    const cards = products
      .slice(0, SHOWN)
      .map(
        (p) => `
        <li><a href="/product/${esc(p.slug)}">
          <span class="menu-photo"><img src="${esc(p.image)}" alt="" width="160" height="160"></span>
          <span class="menu-brand">${esc(p.brand || category.name)}</span>
          <strong>${esc(p.name)}</strong>
          ${
            p.stock > 0
              ? `<span class="menu-price">${money(p.price)}${p.old_price > p.price ? `<s>${money(p.old_price)}</s>` : ''}</span>`
              : '<span class="menu-price out">Out of stock</span>'
          }
        </a></li>`
      )
      .join('');
    return `<ul class="menu-products">${cards}</ul>`;
  }

  /** The panel for one category. The heading stays put while the products load under it. */
  function categoryPane(category, products, failed = false) {
    return `${categoryHead(category)}<div class="menu-body">${categoryBody(category, products, failed)}</div>`;
  }

  /** The panel behind "All categories": every department, and the ways to get help. */
  function allPane(categories, help) {
    const { esc } = window.BP;
    const { icon } = window.BPUI;
    const tiles = categories
      .map(
        (c) => `
        <li><a href="/shop?category=${esc(c.slug)}">
          <img src="${esc(c.image)}" alt="" width="52" height="52">
          <span><strong>${esc(c.name)}</strong><small>${esc(countLabel(c.count))}</small></span>${icon('right')}
        </a></li>`
      )
      .join('');
    return `
      <ul class="menu-cats">${tiles}</ul>
      <div class="menu-help">
        <a href="/prescription">${icon('rx')}<span><strong>Send your prescription</strong><small>We read it and call you with the price</small></span></a>
        <a href="/track">${icon('truck')}<span><strong>Track your order</strong><small>Use your order number</small></span></a>
        <a href="${esc(help.whatsapp)}" target="_blank" rel="noopener">${icon('chat')}<span><strong>Ask on WhatsApp</strong><small>${esc(help.phone)}</small></span></a>
      </div>`;
  }

  /**
   * Wires the menu to the page.
   *   bar      the whole category bar          button  the "All categories" button
   *   links    holds one <a data-slug> per category in the bar
   *   panel    the empty element the card is drawn in
   *   loadProducts(slug) gives a promise of that category's products
   */
  function start({ bar, button, links, panel, categories, loadProducts, help }) {
    const phone = window.matchMedia('(max-width: 900px)');
    const mouse = window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 901px)');
    const triggers = [...links.querySelectorAll('a[data-slug]')];
    const bySlug = new Map(categories.map((c) => [c.slug, c]));
    const panes = new Map();
    let current = null; // { key, trigger } while the menu is open
    let openTimer;
    let closeTimer;
    let hideTimer;

    panel.innerHTML = '<div class="menu-card"><div class="menu-clip"></div></div>';
    const card = panel.firstElementChild;
    const clip = card.firstElementChild;

    function paneFor(key) {
      if (panes.has(key)) return panes.get(key);
      const el = document.createElement('section');
      el.className = 'menu-pane';
      el.dataset.pane = key;
      el.inert = true;
      el.setAttribute('aria-label', key === 'all' ? 'All categories' : bySlug.get(key).name);
      el.innerHTML = key === 'all' ? allPane(categories, help) : categoryPane(bySlug.get(key), null);
      clip.append(el);
      panes.set(key, el);
      return el;
    }

    async function fill(key) {
      const el = paneFor(key);
      if (key === 'all' || el.dataset.state) return;
      const category = bySlug.get(key);
      const body = el.querySelector('.menu-body'); // only this is replaced, so keyboard focus on the heading link is not lost
      el.dataset.state = 'loading';
      body.innerHTML = categoryBody(category, null);
      try {
        body.innerHTML = categoryBody(category, await loadProducts(key));
        el.dataset.state = 'ready';
      } catch {
        body.innerHTML = categoryBody(category, [], true);
        delete el.dataset.state; // the next visit tries again
      }
      if (current?.key === key) layout(true);
    }

    /** Sizes the card to the open panel and puts it under its button. */
    function layout(glide) {
      if (!current) return;
      const el = paneFor(current.key);
      if (phone.matches) {
        card.removeAttribute('style');
        el.style.removeProperty('width');
        return;
      }
      const barBox = bar.getBoundingClientRect();
      const pageBox = bar.querySelector('.wrap').getBoundingClientRect();
      const bounds = { left: pageBox.left - barBox.left, right: pageBox.right - barBox.left };
      if (current.key === 'all') el.style.width = `${bounds.right - bounds.left}px`;
      const buttonBox = current.trigger.getBoundingClientRect();
      const room = Math.max(240, window.innerHeight - barBox.bottom - 28);
      const size = { width: el.offsetWidth, height: Math.min(el.offsetHeight, room) };
      const at = place({ left: buttonBox.left - barBox.left, width: buttonBox.width }, size, bounds);
      panel.classList.toggle('is-gliding', glide);
      card.style.left = `${at.left}px`;
      card.style.width = `${size.width}px`;
      card.style.height = `${size.height}px`;
      card.style.setProperty('--caret', `${at.caret}px`);
    }

    function open(key, trigger) {
      if (key !== 'all' && !bySlug.has(key)) return;
      if (phone.matches && key !== 'all') return; // on phones a category link goes straight to the category
      clearTimeout(hideTimer);
      const wasOpen = Boolean(current);
      current = { key, trigger };
      panel.hidden = false;
      paneFor(key);
      for (const [name, el] of panes) {
        el.classList.toggle('is-active', name === key);
        el.inert = name !== key;
      }
      for (const link of triggers) link.classList.toggle('is-open', link === trigger);
      button.setAttribute('aria-expanded', String(key === 'all'));
      fill(key);
      layout(wasOpen);
      void card.offsetWidth; // settle the position before fading in, so the card does not fly in from the side
      panel.classList.add('is-open');
    }

    function close() {
      clearTimeout(openTimer);
      clearTimeout(closeTimer);
      if (!current) return;
      current = null;
      panel.classList.remove('is-open');
      for (const link of triggers) link.classList.remove('is-open');
      button.setAttribute('aria-expanded', 'false');
      hideTimer = setTimeout(() => {
        if (!current) panel.hidden = true;
      }, 180);
    }

    const focusFirst = () => current && paneFor(current.key).querySelector('a')?.focus();

    /* The mouse: a short pause before opening, so sweeping past the bar does not flash the menu. */
    const hoverIn = (key, trigger) => (event) => {
      if (event.pointerType !== 'mouse' || !mouse.matches) return;
      clearTimeout(closeTimer);
      clearTimeout(openTimer);
      if (current?.key === key) return;
      openTimer = setTimeout(() => open(key, trigger), current ? 40 : 120);
    };
    button.addEventListener('pointerenter', hoverIn('all', button));
    for (const link of triggers) link.addEventListener('pointerenter', hoverIn(link.dataset.slug, link));
    bar.addEventListener('pointerenter', () => clearTimeout(closeTimer));
    bar.addEventListener('pointerleave', (event) => {
      clearTimeout(openTimer);
      if (event.pointerType === 'mouse' && mouse.matches) closeTimer = setTimeout(close, 220);
    });
    card.addEventListener('pointerenter', () => {
      clearTimeout(openTimer);
      clearTimeout(closeTimer);
    });

    /* Touch and keyboard */
    button.addEventListener('click', (event) => {
      if (current?.key !== 'all') {
        open('all', button);
        if (event.detail === 0) focusFirst(); // opened from the keyboard: move into the menu
      } else if (!mouse.matches || event.detail === 0) {
        close(); // with a mouse the pointer has already opened it, so a click leaves it open
      }
    });
    button.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown') return;
      event.preventDefault();
      open('all', button);
      focusFirst();
    });
    for (const link of triggers) {
      link.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowDown' || phone.matches) return;
        event.preventDefault();
        open(link.dataset.slug, link);
        focusFirst();
      });
    }

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !current) return;
      const back = current.trigger;
      const wasInside = bar.contains(document.activeElement);
      close();
      if (wasInside) back.focus();
    });
    document.addEventListener('click', (event) => {
      if (current && !bar.contains(event.target)) close();
    });
    bar.addEventListener('focusout', (event) => {
      if (current && event.relatedTarget && !bar.contains(event.relatedTarget)) close();
    });
    window.addEventListener('resize', () => {
      if (!current) return;
      if (phone.matches && current.key !== 'all') close();
      else layout(false);
    });

    return { open, close, isOpen: () => Boolean(current) };
  }

  window.BPMenu = { SHOWN, place, categoryPane, allPane, start };
})();
