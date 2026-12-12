'use strict';
(() => {
  const { esc, money, date, api, readImage, toast } = window.BP;
  const { icon, discount, freeDelivery, productCard } = window.BPUI;
  const main = document.getElementById('main');
  let store; // { settings, categories }

  const whatsapp = (message) => `https://wa.me/${encodeURIComponent(store.settings.whatsapp)}?text=${encodeURIComponent(message)}`;
  const telephone = () => `tel:${store.settings.phone.replace(/[^\d+]/g, '')}`;
  const lowestFee = () => Math.min(...store.settings.delivery_areas.map((a) => a.fee));
  const MAPS = 'https://www.google.com/maps/search/?api=1&query=Bilal+Pharmacy+Burq+Road+Attock';

  /* ---------- Cart: only ids and quantities are kept; prices always come from the server ---------- */
  const CART_KEY = 'bp_cart';
  const cart = {
    read() {
      try {
        const items = JSON.parse(localStorage.getItem(CART_KEY));
        return Array.isArray(items) ? items.filter((i) => Number.isInteger(i.id) && i.qty > 0) : [];
      } catch {
        return [];
      }
    },
    write(items) {
      localStorage.setItem(CART_KEY, JSON.stringify(items));
      showCount();
    },
    add(id, qty, max) {
      const items = this.read();
      const found = items.find((i) => i.id === id);
      const have = found ? found.qty : 0;
      const next = Math.min(have + qty, max, 50);
      if (next === have) return false;
      if (found) found.qty = next;
      else items.push({ id, qty: next });
      this.write(items);
      return true;
    },
    set(id, qty) {
      this.write(this.read().map((i) => (i.id === id ? { id, qty } : i)).filter((i) => i.qty > 0));
    },
  };

  function showCount() {
    const count = cart.read().reduce((sum, i) => sum + i.qty, 0);
    document.querySelectorAll('.cart-count').forEach((badge) => (badge.textContent = count));
  }

  /** The cart joined with current product details. Drops items that are no longer sold. */
  async function cartLines() {
    const items = cart.read();
    if (!items.length) return [];
    const products = await api(`/api/products?ids=${items.map((i) => i.id).join(',')}`);
    const byId = new Map(products.map((p) => [p.id, p]));
    const lines = items
      .filter((i) => byId.get(i.id)?.stock > 0)
      .map((i) => ({ ...byId.get(i.id), qty: Math.min(i.qty, byId.get(i.id).stock) }));
    cart.write(lines.map(({ id, qty }) => ({ id, qty })));
    return lines;
  }

  const total = (lines) => lines.reduce((sum, l) => sum + l.price * l.qty, 0);

  /* ---------- Shared pieces ---------- */
  const grid = (products) => `<div class="grid">${products.map(productCard).join('')}</div>`;

  const heartbeat = `
    <svg class="heartbeat" viewBox="0 0 1200 40" preserveAspectRatio="none" aria-hidden="true">
      <path pathLength="1" d="M0 22H470L486 22 496 10 508 34 522 2 536 38 548 22 566 22 576 15 586 22H1200"
        fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/>
    </svg>`;

  const sectionHead = (title, text, href, action) => `
    <div class="section-head">
      <div><h2>${title}</h2>${text ? `<p>${text}</p>` : ''}</div>
      ${href ? `<a class="more" href="${href}">${action}${icon('right')}</a>` : ''}
    </div>`;

  const crumbs = (items) => `
    <nav class="crumbs" aria-label="Breadcrumb"><ol>
      ${items
        .map(([label, href]) => `<li>${href ? `<a href="${esc(href)}">${esc(label)}</a>` : `<span aria-current="page">${esc(label)}</span>`}</li>`)
        .join('')}
    </ol></nav>`;

  const emptyBox = (title, text, href = '/shop', action = 'Browse products') => `
    <div class="empty"><span class="empty-icon">${icon('bag')}</span><h2>${title}</h2><p>${text}</p><a class="btn" href="${href}">${action}</a></div>`;

  function deliveryBar(subtotal) {
    const progress = freeDelivery(subtotal, store.settings.free_delivery_over);
    if (!progress) return '';
    return `
      <div class="delivery-bar">
        <p>${icon('truck')}<span>${progress.left ? `Add <strong>${money(progress.left)}</strong> more for free delivery` : '<strong>You get free delivery</strong>'}</span></p>
        <div class="meter" role="progressbar" aria-label="Progress to free delivery" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress.percent}"><span style="width:${progress.percent}%"></span></div>
      </div>`;
  }

  /* ---------- Cart drawer ---------- */
  const drawer = document.getElementById('drawer');

  async function openDrawer(added) {
    const lines = await cartLines();
    const subtotal = total(lines);
    drawer.innerHTML = `
      <div class="drawer-head">
        <h2 id="drawer-title">Your cart</h2>
        <button type="button" class="icon-btn" data-close aria-label="Close cart">${icon('close')}</button>
      </div>
      <p class="drawer-added" role="status">${icon('check')}<span>Added ${esc(added)}</span></p>
      <ul class="drawer-lines">
        ${lines
          .map(
            (l) => `<li>
              <img src="${esc(l.image)}" alt="">
              <span><strong>${esc(l.name)}</strong><small>${l.qty} × ${money(l.price)}</small></span>
              <b>${money(l.price * l.qty)}</b>
            </li>`
          )
          .join('')}
      </ul>
      <div class="drawer-foot">
        ${deliveryBar(subtotal)}
        <p class="drawer-total"><span>Subtotal</span><strong>${money(subtotal)}</strong></p>
        <a class="btn large block" href="/checkout">Checkout</a>
        <a class="btn secondary block" href="/cart">View cart</a>
      </div>`;
    if (!drawer.open) drawer.showModal();
  }

  // Clicking the dimmed background, the close button or any link closes the drawer.
  drawer.addEventListener('click', (event) => {
    if (event.target === drawer || event.target.closest('[data-close], a')) drawer.close();
  });

  /* ---------- Pages ---------- */
  async function homePage() {
    const [featured, perfumes] = await Promise.all([
      api('/api/products?featured=1'),
      api('/api/products?category=branded-perfumes&sort=newest'),
    ]);
    const s = store.settings;
    const showcase = window.BPShowcase.html(store.categories);
    const tabs = [['popular', 'Popular'], ['medicines', 'Medicines'], ['branded-perfumes', 'Perfumes'], ['cosmetics', 'Skin care'], ['medical-devices', 'Devices'], ['food', 'Food']]
      .filter(([id]) => id === 'popular' || store.categories.some((c) => c.slug === id && c.count))
      .map(([id, label]) => ({ id, label }));
    const points = ['Cash on delivery', 'Prescriptions checked by a pharmacist'];
    if (s.free_delivery_over) points.push(`Free delivery over ${money(s.free_delivery_over)}`);
    return {
      title: 'Bilal Pharmacy, Attock: medicines and more, delivered home',
      mount() {
        if (showcase) window.BPShowcase.start(main.querySelector('.showcase'));
        const stopArc = perfumes.length ? window.BPArc.start(main.querySelector('.arc'), perfumes) : null;
        window.BPReveal.frame(main.querySelector('.hero-media .reveal'));

        const list = main.querySelector('#popular-grid');
        const more = main.querySelector('#popular-more');
        let chosen = 'popular';
        window.BPPills.start(main.querySelector('.shelf .pills'), async (id) => {
          chosen = id;
          list.classList.add('is-loading');
          try {
            const products = id === 'popular' ? featured : await api(`/api/products?category=${id}`);
            if (chosen !== id) return; // another tab was picked while this one loaded
            list.innerHTML = products.slice(0, 10).map(productCard).join('');
            more.href = id === 'popular' ? '/shop' : `/shop?category=${id}`;
          } catch (err) {
            toast(err.message, true);
          }
          if (chosen === id) list.classList.remove('is-loading');
        });
        return stopArc; // the gallery is switched off when the page is left
      },
      html: `
        <section class="hero">
          <div class="wrap hero-grid">
            <div class="hero-copy">
              <p class="hero-pill"><span class="dot"></span>${esc(s.hours)}</p>
              <h1>Medicines and daily needs, delivered to your door in Attock</h1>
              <p class="hero-text">${esc(s.tagline)}. Order from our shop on Burq Road and pay cash when it arrives.</p>
              <div class="button-row">
                <a class="btn accent large" href="/shop">${icon('bag')}Shop now</a>
                <a class="btn ghost large" href="/prescription">${icon('rx')}Upload prescription</a>
              </div>
              <ul class="hero-points">${points.map((point) => `<li>${icon('check')}${esc(point)}</li>`).join('')}</ul>
            </div>
            <div class="hero-media">
              <div class="reveal">
                <img src="/images/brand/storefront.webp" alt="Bilal Pharmacy shop front lit up at night" fetchpriority="high">
                <img class="reveal-top" src="/images/brand/store-interior.webp" alt="Inside Bilal Pharmacy: glass counters and full shelves">
                <button type="button" class="reveal-button" data-reveal="See inside the shop" data-back="See the shop front" aria-pressed="false">See inside the shop</button>
              </div>
              <p class="float-card float-top">${icon('truck')}<span><strong>Home delivery</strong>from ${money(lowestFee())}</span></p>
              <a class="float-card float-bottom" target="_blank" rel="noopener" href="${esc(whatsapp('Assalam o Alaikum, I want to place an order.'))}">${icon('chat')}<span><strong>Order on WhatsApp</strong>${esc(s.phone)}</span></a>
            </div>
          </div>
          ${heartbeat}
        </section>

        <div class="wrap">
          <ul class="perks">
            <li>${icon('truck')}<span><strong>Same-day delivery</strong>Usually, for orders in Attock City</span></li>
            <li>${icon('cash')}<span><strong>Cash on delivery</strong>Check your parcel, then pay</span></li>
            <li>${icon('shield')}<span><strong>Pharmacist checked</strong>Every prescription is read first</span></li>
            <li>${icon('swap')}<span><strong>Wrong or damaged?</strong>Tell us within 24 hours</span></li>
          </ul>
        </div>

        <section class="wrap section">
          ${sectionHead('Shop by category', `${store.categories.length} departments under one roof`, '/shop', 'All products')}
          ${window.BPDepartments.html(store.categories)}
        </section>

        <section class="shelf">
          <div class="wrap section">
            <div class="section-head">
              <div><h2>Popular in our shop</h2><p>Picked from our shelves</p></div>
              <a class="more" id="popular-more" href="/shop">See all${icon('right')}</a>
            </div>
            ${window.BPPills.html(tabs, 'Choose a department')}
            <div class="grid" id="popular-grid">${featured.slice(0, 10).map(productCard).join('')}</div>
          </div>
        </section>

        <section class="wrap section">
          <div class="rx-banner">
            <div>
              <h2>Have a prescription? Just send us a photo.</h2>
              <p>No need to type medicine names or stand in a queue.</p>
              <a class="btn accent large" href="/prescription">${icon('rx')}Upload prescription</a>
            </div>
            <ol class="rx-steps">
              <li><strong>Upload a photo</strong><span>A clear picture from your phone is enough.</span></li>
              <li><strong>We call you</strong><span>Our pharmacist reads it and tells you the price.</span></li>
              <li><strong>We deliver</strong><span>Check your parcel at the door and pay cash.</span></li>
            </ol>
          </div>
        </section>

        ${showcase ? `<section class="wrap section">${sectionHead('Look around the shop', 'Real photos from our counters')}${showcase}</section>` : ''}

        <section class="perfume-band">
          <div class="wrap section">
            ${sectionHead('Perfumes on the counter', 'Lattafa, Afnan, Rasasi and more', '/shop?category=branded-perfumes', 'All perfumes')}
            ${window.BPArc.html(perfumes)}
          </div>
        </section>

        <section class="wrap section">
          <div class="visit">
            <img src="/images/brand/store-interior.webp" alt="Inside Bilal Pharmacy: long glass counters and full shelves" loading="lazy">
            <div class="visit-info">
              <h2>Come see us</h2>
              <ul class="info-list">
                <li>${icon('pin')}<span>${esc(s.address)}</span></li>
                <li>${icon('clock')}<span>${esc(s.hours)}</span></li>
                <li>${icon('phone')}<a href="${esc(telephone())}">${esc(s.phone)}</a></li>
              </ul>
              <div class="button-row">
                <a class="btn" target="_blank" rel="noopener" href="${MAPS}">${icon('pin')}Get directions</a>
                <a class="btn secondary" href="${esc(telephone())}">${icon('phone')}Call the shop</a>
              </div>
            </div>
          </div>
        </section>`,
    };
  }

  async function shopPage() {
    const params = new URLSearchParams(location.search);
    const category = params.get('category') || '';
    const q = params.get('q') || '';
    const sort = params.get('sort') || 'popular';
    const query = new URLSearchParams({ sort });
    if (category) query.set('category', category);
    if (q) query.set('q', q);
    const products = await api(`/api/products?${query}`);
    const current = store.categories.find((c) => c.slug === category);
    const heading = q ? `Results for “${q}”` : current ? current.name : 'All products';
    const options = [['popular', 'Popular first'], ['price_low', 'Price: low to high'], ['price_high', 'Price: high to low'], ['name', 'Name: A to Z'], ['newest', 'Newest first']];
    const everything = store.categories.reduce((sum, c) => sum + c.count, 0);
    const sideLink = (href, label, count, active) =>
      `<li><a href="${esc(href)}" ${active ? 'aria-current="page"' : ''}><span>${esc(label)}</span><small>${count}</small></a></li>`;
    return {
      title: `${heading} | Bilal Pharmacy`,
      html: `
        <div class="page-hero">
          <div class="wrap">
            ${crumbs(current || q ? [['Home', '/'], ['Shop', '/shop'], [current ? current.name : 'Search']] : [['Home', '/'], ['Shop']])}
            <h1>${esc(heading)}</h1>
            ${current ? `<p class="page-hero-urdu" lang="ur" dir="rtl">${esc(current.urdu)}</p>` : ''}
          </div>
        </div>
        <div class="wrap page shop">
          <aside class="shop-side">
            <h2>Categories</h2>
            <ul>
              ${sideLink('/shop', 'All products', everything, !category && !q)}
              ${store.categories.map((c) => sideLink(`/shop?category=${c.slug}`, c.name, c.count, c.slug === category)).join('')}
            </ul>
          </aside>
          <div>
            <div class="toolbar">
              <p><strong>${products.length}</strong> ${products.length === 1 ? 'product' : 'products'}</p>
              <select id="sort" aria-label="Sort products">
                ${options.map(([v, l]) => `<option value="${v}" ${v === sort ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </div>
            ${
              products.length
                ? grid(products)
                : emptyBox('Nothing found', 'We may still have it in the shop. Ask us on WhatsApp, or browse all products.')
            }
          </div>
        </div>`,
      mount() {
        document.getElementById('sort').addEventListener('change', (e) => {
          params.set('sort', e.target.value);
          go(`/shop?${params}`);
        });
      },
    };
  }

  async function productPage(slug) {
    const { product: p, related, reviews } = await api(`/api/products/${encodeURIComponent(slug)}`);
    const more = related.length
      ? `<section class="section">${sectionHead(`More in ${esc(p.category_name)}`, '', `/shop?category=${esc(p.category)}`, 'See all')}<div class="grid grid-four">${related.map(productCard).join('')}</div></section>`
      : '';
    return {
      title: `${p.name} | Bilal Pharmacy`,
      mount() {
        const stopProduct = window.BPProduct.start(main);
        const stopReviews = window.BPReviews.start(main.querySelector('#reviews'), p, reviews, whatsapp);
        return () => {
          stopProduct?.();
          stopReviews?.();
        };
      },
      html: `
        <div class="wrap page">
          ${crumbs([['Home', '/'], [p.category_name, `/shop?category=${p.category}`], [p.name]])}
          ${window.BPProduct.html(p, { settings: store.settings, whatsapp, reviews })}
          ${window.BPReviews.html(reviews)}
          ${more}
        </div>`,
    };
  }

  async function cartPage() {
    const lines = await cartLines();
    const subtotal = total(lines);
    return {
      title: 'Your cart | Bilal Pharmacy',
      html: `
        <div class="wrap page">
          ${crumbs([['Home', '/'], ['Cart']])}
          <h1>Your cart</h1>
          ${
            !lines.length
              ? emptyBox('Your cart is empty', 'Add items and they will show up here.')
              : `<div class="split">
                  <ul class="lines card">
                    ${lines
                      .map(
                        (l) => `<li class="line">
                          <img src="${esc(l.image)}" alt="">
                          <div>
                            <a href="/product/${esc(l.slug)}">${esc(l.name)}</a>
                            <small>${l.rx ? '<span class="rx">Prescription</span> ' : ''}${money(l.price)} each</small>
                            <button class="link-button" data-qty="${l.id}" data-to="0">Remove</button>
                          </div>
                          <div class="stepper">
                            <button data-qty="${l.id}" data-to="${l.qty - 1}" aria-label="One less ${esc(l.name)}">−</button>
                            <span>${l.qty}</span>
                            <button data-qty="${l.id}" data-to="${l.qty + 1}" aria-label="One more ${esc(l.name)}" ${l.qty >= Math.min(l.stock, 50) ? 'disabled' : ''}>+</button>
                          </div>
                          <div class="line-total">${money(l.price * l.qty)}</div>
                        </li>`
                      )
                      .join('')}
                  </ul>
                  <aside class="summary card">
                    <h2>Summary</h2>
                    ${deliveryBar(subtotal)}
                    <dl><dt>Items</dt><dd>${money(subtotal)}</dd><dt>Delivery</dt><dd>Chosen at checkout</dd></dl>
                    <a class="btn large block" href="/checkout">Go to checkout</a>
                    <p class="secure">${icon('cash')}Pay cash when your order arrives</p>
                  </aside>
                </div>`
          }
        </div>`,
      mount() {
        main.querySelectorAll('[data-qty]').forEach((button) =>
          button.addEventListener('click', () => {
            cart.set(Number(button.dataset.qty), Number(button.dataset.to));
            render();
          })
        );
      },
    };
  }

  /** A page that hands the visitor to WhatsApp, for a store that cannot keep what they send. */
  function whatsappPage(heading, lead, message, button, extra = '') {
    return {
      title: `${heading} | Bilal Pharmacy`,
      html: `
        <div class="wrap page narrow">
          ${crumbs([['Home', '/'], [heading]])}
          <h1>${heading}</h1>
          <p class="lead">${lead}</p>
          <div class="card">
            ${extra}
            <a class="btn large block" target="_blank" rel="noopener" href="${esc(whatsapp(message))}">${icon('chat')}${button}</a>
          </div>
        </div>`,
    };
  }

  async function checkoutPage() {
    const lines = await cartLines();
    if (!lines.length) {
      return { title: 'Checkout | Bilal Pharmacy', html: `<div class="wrap page">${emptyBox('Your cart is empty', 'Add items before checking out.')}</div>` };
    }
    if (store.online_orders === false) {
      return whatsappPage(
        'Order on WhatsApp',
        'Your list is ready. Send it to us, add your name and address, and we will confirm and deliver.',
        window.BPUI.orderMessage(lines),
        'Send my order on WhatsApp',
        `<ul>${lines.map((l) => `<li>${l.qty} × ${esc(l.name)}: ${money(l.price * l.qty)}</li>`).join('')}</ul>
         <p><strong>Items total: ${money(total(lines))}</strong>. The delivery charge depends on your area.</p>`
      );
    }
    const s = store.settings;
    const needsRx = lines.some((l) => l.rx);
    const subtotal = total(lines);
    let step = 0;
    const legend = (title) => `<legend><span class="step-no">${++step}</span>${title}</legend>`;
    return {
      title: 'Checkout | Bilal Pharmacy',
      html: `
        <div class="wrap page">
          ${crumbs([['Home', '/'], ['Cart', '/cart'], ['Checkout']])}
          <h1>Checkout</h1>
          <form class="split" id="checkout" novalidate>
            <div>
              <div class="form-error" id="error" role="alert"></div>
              <fieldset class="card">
                ${legend('Where should we deliver?')}
                <div class="two">
                  <div class="field"><label for="name">Your name</label><input id="name" name="name" autocomplete="name" required></div>
                  <div class="field"><label for="phone">Mobile number</label><input id="phone" name="phone" type="tel" autocomplete="tel" placeholder="0315 1234567" required></div>
                </div>
                <div class="field"><label for="area">Area</label>
                  <select id="area" name="area">${s.delivery_areas.map((a) => `<option value="${esc(a.name)}">${esc(a.name)} (${money(a.fee)})</option>`).join('')}</select>
                </div>
                <div class="field"><label for="address">Full address</label><textarea id="address" name="address" autocomplete="street-address" placeholder="House, street, mohalla and a nearby landmark" required></textarea></div>
                <div class="field"><label for="notes">Note (optional)</label><input id="notes" name="notes" placeholder="Colour, size, flavour or delivery time"></div>
              </fieldset>
              ${
                needsRx
                  ? `<fieldset class="card">
                      ${legend('Your prescription')}
                      <p>Your cart has prescription medicine: ${esc(lines.filter((l) => l.rx).map((l) => l.name).join(', '))}.</p>
                      <div class="field"><label for="rx">Photo of the prescription</label><input id="rx" type="file" accept="image/*"></div>
                      <label class="check"><input type="checkbox" name="rx_on_whatsapp"> I will send it on WhatsApp instead</label>
                    </fieldset>`
                  : ''
              }
              <fieldset class="card">
                ${legend('How will you pay?')}
                <label class="choice"><input type="radio" name="payment" value="cod" checked><span><strong>Cash on delivery</strong><small>Check your parcel, then pay the rider</small></span></label>
                <label class="choice"><input type="radio" name="payment" value="bank"><span><strong>Bank transfer or mobile wallet</strong><small>${s.bank_details ? 'Details are shown below' : 'We send the details when we call'}</small></span></label>
                ${s.bank_details ? `<p class="hint" style="white-space:pre-line">${esc(s.bank_details)}</p>` : ''}
              </fieldset>
              <label class="check"><input type="checkbox" name="agree"> <span>I agree to the <a href="/rules" target="_blank">rules and regulations</a></span></label>
            </div>
            <aside class="summary card">
              <h2>Your order</h2>
              <ul class="summary-items">
                ${lines.map((l) => `<li><img src="${esc(l.image)}" alt=""><span>${esc(l.name)} × ${l.qty}</span><b>${money(l.price * l.qty)}</b></li>`).join('')}
              </ul>
              <dl>
                <dt>Items</dt><dd>${money(subtotal)}</dd>
                <dt>Delivery</dt><dd id="fee"></dd>
                <dt class="total">Total</dt><dd class="total" id="total"></dd>
              </dl>
              <button class="btn large block" type="submit">Place order</button>
              <p class="secure">${icon('phone')}We call you to confirm before delivery</p>
            </aside>
          </form>
        </div>`,
      mount() {
        const form = document.getElementById('checkout');
        const errorBox = document.getElementById('error');
        const showTotals = () => {
          const area = s.delivery_areas.find((a) => a.name === form.area.value);
          const fee = s.free_delivery_over && subtotal >= s.free_delivery_over ? 0 : area.fee;
          document.getElementById('fee').textContent = fee ? money(fee) : 'Free';
          document.getElementById('total').textContent = money(subtotal + fee);
        };
        form.area.addEventListener('change', showTotals);
        showTotals();

        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          errorBox.textContent = '';
          const button = form.querySelector('[type=submit]');
          try {
            if (!form.agree.checked) throw new Error('Tick the box to agree to the rules and regulations.');
            button.disabled = true;
            button.textContent = 'Placing order…';
            const file = document.getElementById('rx')?.files[0];
            const order = await api('/api/orders', {
              method: 'POST',
              body: {
                name: form.elements.name.value,
                phone: form.phone.value,
                area: form.area.value,
                address: form.address.value,
                notes: form.notes.value,
                payment: form.payment.value,
                prescription: file ? await readImage(file) : null,
                rx_on_whatsapp: Boolean(form.rx_on_whatsapp?.checked),
                items: lines.map((l) => ({ id: l.id, qty: l.qty })),
              },
            });
            sessionStorage.setItem('bp_order', JSON.stringify(order));
            cart.write([]);
            go('/order-placed');
          } catch (err) {
            errorBox.textContent = err.message;
            errorBox.scrollIntoView({ block: 'center' });
            button.disabled = false;
            button.textContent = 'Place order';
          }
        });
      },
    };
  }

  function orderPlacedPage() {
    let order = null;
    try {
      order = JSON.parse(sessionStorage.getItem('bp_order'));
    } catch {}
    if (!order) {
      return { title: 'Orders | Bilal Pharmacy', html: `<div class="wrap page">${emptyBox('No recent order', 'Use your order number to see where it is.', '/track', 'Track an order')}</div>` };
    }
    const sendRx = order.needs_rx && !order.rx_received;
    return {
      title: 'Order placed | Bilal Pharmacy',
      html: `
        <div class="wrap page narrow">
          <div class="card success">
            <span class="success-icon">${icon('check')}</span>
            <h1>Order placed</h1>
            <p>Keep this order number to track your order: <strong class="order-code">${esc(order.code)}</strong></p>
            <p>Total to pay: <strong>${money(order.total)}</strong>. We will call you shortly to confirm.</p>
            ${sendRx ? '<p class="notice"><strong>One more step:</strong> send us a photo of your prescription on WhatsApp. We cannot deliver the medicine without it.</p>' : ''}
            <div class="button-row">
              <a class="btn" target="_blank" rel="noopener" href="${esc(whatsapp(`Assalam o Alaikum, my order number is ${order.code}.${sendRx ? ' I am sending my prescription.' : ''}`))}">${icon('chat')}${sendRx ? 'Send prescription on WhatsApp' : 'Message us on WhatsApp'}</a>
              <a class="btn secondary" href="/track">${icon('truck')}Track order</a>
            </div>
          </div>
        </div>`,
    };
  }

  function trackPage() {
    if (store.online_orders === false) {
      return whatsappPage('Track your order', 'Ask us about your order on WhatsApp.', 'Assalam o Alaikum, where is my order?', 'Ask about my order');
    }
    const STEPS = [['new', 'Order received'], ['confirmed', 'Confirmed by our staff'], ['packed', 'Packed'], ['out_for_delivery', 'Out for delivery'], ['delivered', 'Delivered']];
    return {
      title: 'Track your order | Bilal Pharmacy',
      html: `
        <div class="wrap page narrow">
          ${crumbs([['Home', '/'], ['Track order']])}
          <h1>Track your order</h1>
          <p class="lead">Enter your order number and the mobile number you ordered with.</p>
          <form id="track" class="card" novalidate>
            <div class="two">
              <div class="field"><label for="code">Order number</label><input id="code" name="code" placeholder="BP123456"></div>
              <div class="field"><label for="phone">Mobile number used</label><input id="phone" name="phone" type="tel" placeholder="0315 1234567"></div>
            </div>
            <div class="form-error" id="error" role="alert"></div>
            <button class="btn large block" type="submit">Show status</button>
          </form>
          <div id="result" aria-live="polite"></div>
        </div>`,
      mount() {
        const form = document.getElementById('track');
        const result = document.getElementById('result');
        const errorBox = document.getElementById('error');
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          errorBox.textContent = '';
          result.innerHTML = '';
          try {
            const o = await api('/api/track', { method: 'POST', body: { code: form.code.value, phone: form.phone.value } });
            const reached = STEPS.findIndex(([key]) => key === o.status);
            result.innerHTML = `
              <div class="card">
                <h2>Order ${esc(o.code)}</h2>
                <p class="hint">Placed ${esc(date(o.created_at))}. Total ${money(o.total)}.</p>
                ${
                  o.status === 'cancelled'
                    ? '<p class="notice">This order was cancelled. Call us if you did not expect this.</p>'
                    : `<ol class="status-track">${STEPS.map(([, label], i) => `<li class="${i <= reached ? 'done' : ''}">${label}</li>`).join('')}</ol>`
                }
                <ul class="track-items">${o.items
                  .map(
                    (i) =>
                      `<li>${esc(i.name)} × ${i.qty}${o.status === 'delivered' && i.slug ? ` <a href="/product/${esc(i.slug)}?review=1">Write a review</a>` : ''}</li>`
                  )
                  .join('')}</ul>
              </div>`;
            // So the review form can fill itself in. Kept only for this browser tab.
            if (o.status === 'delivered') sessionStorage.setItem('bp_review', JSON.stringify({ code: form.code.value.trim(), phone: form.phone.value.trim() }));
          } catch (err) {
            errorBox.textContent = err.message;
          }
        });
      },
    };
  }

  function prescriptionPage() {
    if (store.online_orders === false) {
      return whatsappPage(
        'Send your prescription',
        'Send us a clear photo on WhatsApp. Our pharmacist reads it, tells you the price, and we deliver.',
        'Assalam o Alaikum, I am sending my prescription.',
        'Send prescription on WhatsApp'
      );
    }
    return {
      title: 'Send your prescription | Bilal Pharmacy',
      html: `
        <div class="wrap page">
          ${crumbs([['Home', '/'], ['Prescription']])}
          <h1>Send your prescription</h1>
          <p class="lead">Upload a clear photo. Our pharmacist reads it, calls you with the price, and we deliver.</p>
          <div class="split">
            <form id="rx-form" class="card" novalidate>
              <div class="form-error" id="error" role="alert"></div>
              <div class="field upload"><label for="file">Photo of the prescription</label><input id="file" type="file" accept="image/*"></div>
              <div class="two">
                <div class="field"><label for="name">Your name</label><input id="name" name="name" autocomplete="name"></div>
                <div class="field"><label for="phone">Mobile number</label><input id="phone" name="phone" type="tel" autocomplete="tel" placeholder="0315 1234567"></div>
              </div>
              <div class="field"><label for="address">Delivery address (optional)</label><input id="address" name="address" autocomplete="street-address"></div>
              <div class="field"><label for="notes">Note (optional)</label><textarea id="notes" name="notes" placeholder="For example: only a 10-day supply"></textarea></div>
              <button class="btn large block" type="submit">Send prescription</button>
            </form>
            <aside class="card">
              <h2>What happens next</h2>
              <ol class="status-track">
                <li class="done">You send the photo</li>
                <li>Our pharmacist reads it</li>
                <li>We call you with the price</li>
                <li>We deliver to your door</li>
              </ol>
              <p class="secure">${icon('shield')}Your prescription is used only for your order</p>
            </aside>
          </div>
        </div>`,
      mount() {
        const form = document.getElementById('rx-form');
        const errorBox = document.getElementById('error');
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          errorBox.textContent = '';
          const button = form.querySelector('[type=submit]');
          try {
            const file = document.getElementById('file').files[0];
            if (!file) throw new Error('Add a photo of your prescription.');
            button.disabled = true;
            button.textContent = 'Sending…';
            await api('/api/prescriptions', {
              method: 'POST',
              body: { file: await readImage(file), name: form.elements.name.value, phone: form.phone.value, address: form.address.value, notes: form.notes.value },
            });
            form.outerHTML = `<div class="card success" role="status"><span class="success-icon">${icon('check')}</span><h2>Prescription sent</h2><p>We will call you with the price.</p></div>`;
          } catch (err) {
            errorBox.textContent = err.message;
            button.disabled = false;
            button.textContent = 'Send prescription';
          }
        });
      },
    };
  }

  /** Renders the small subset of Markdown used in RULES-AND-REGULATIONS.md. */
  function markdown(source) {
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
    let html = '';
    let inList = false;
    for (const line of source.split(/\r?\n/)) {
      const item = /^- (.*)/.exec(line);
      if (item) {
        if (!inList) html += '<ul>';
        inList = true;
        html += `<li>${inline(item[1])}</li>`;
        continue;
      }
      if (inList) html += '</ul>';
      inList = false;
      const heading = /^(#{1,3}) (.*)/.exec(line);
      if (heading) html += `<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`;
      else if (line.trim()) html += `<p>${inline(line)}</p>`;
    }
    return html + (inList ? '</ul>' : '');
  }

  async function rulesPage() {
    const { markdown: source } = await api('/api/rules');
    return { title: 'Rules and regulations | Bilal Pharmacy', html: `<div class="wrap page rules">${crumbs([['Home', '/'], ['Rules']])}<div class="card">${markdown(source)}</div></div>` };
  }

  function contactPage() {
    const s = store.settings;
    return {
      title: 'Contact us | Bilal Pharmacy',
      html: `
        <div class="wrap page">
          ${crumbs([['Home', '/'], ['Contact']])}
          <div class="visit">
            <img src="/images/brand/storefront.webp" alt="Bilal Pharmacy shop front">
            <div class="visit-info">
              <h1>Contact us</h1>
              <ul class="info-list">
                <li>${icon('phone')}<a href="${esc(telephone())}">${esc(s.phone)}</a></li>
                <li>${icon('pin')}<span>${esc(s.address)}</span></li>
                <li>${icon('clock')}<span>${esc(s.hours)}</span></li>
              </ul>
              <div class="button-row">
                <a class="btn" target="_blank" rel="noopener" href="${esc(whatsapp('Assalam o Alaikum'))}">${icon('chat')}Message on WhatsApp</a>
                <a class="btn secondary" target="_blank" rel="noopener" href="${MAPS}">${icon('pin')}Get directions</a>
                ${s.instagram ? `<a class="btn secondary" target="_blank" rel="noopener" href="${esc(s.instagram)}">${icon('instagram')}Instagram</a>` : ''}
              </div>
            </div>
          </div>
        </div>`,
    };
  }

  /* ---------- Router ---------- */
  const ROUTES = [
    [/^\/$/, homePage],
    [/^\/shop$/, shopPage],
    [/^\/product\/([\w-]+)$/, productPage],
    [/^\/cart$/, cartPage],
    [/^\/checkout$/, checkoutPage],
    [/^\/order-placed$/, orderPlacedPage],
    [/^\/track$/, trackPage],
    [/^\/prescription$/, prescriptionPage],
    [/^\/rules$/, rulesPage],
    [/^\/contact$/, contactPage],
  ];

  let latest = 0;
  let leave = null; // set by a page that has something to switch off
  async function render() {
    const ticket = ++latest;
    let view;
    try {
      const found = ROUTES.map(([regex, page]) => [regex.exec(location.pathname), page]).find(([match]) => match);
      view = found
        ? await found[1](found[0][1])
        : { title: 'Page not found | Bilal Pharmacy', html: `<div class="wrap page">${emptyBox('Page not found', 'The link may be old or mistyped.')}</div>` };
    } catch (err) {
      view = { title: 'Bilal Pharmacy', html: `<div class="wrap page">${emptyBox('This page could not load', esc(err.message))}</div>` };
    }
    if (ticket !== latest) return; // the visitor has already moved on
    document.title = view.title;
    leave?.();
    main.innerHTML = view.html;
    const tidy = view.mount?.();
    leave = typeof tidy === 'function' ? tidy : null;
    markCurrent();
  }

  function markCurrent() {
    const category = location.pathname === '/shop' ? new URLSearchParams(location.search).get('category') : null;
    const mark = (link, current) => (current ? link.setAttribute('aria-current', 'page') : link.removeAttribute('aria-current'));
    document.querySelectorAll('#placards a').forEach((a) => mark(a, a.dataset.slug === category));
    document.querySelectorAll('.tabbar a[href^="/"]').forEach((a) => mark(a, a.getAttribute('href') === location.pathname));
  }

  async function go(url) {
    const samePage = url.split('?')[0] === location.pathname;
    history.pushState({}, '', url);
    hideSuggestions();
    menu?.close();
    await render();
    if (!samePage || url.startsWith('/shop')) window.scrollTo(0, 0);
  }

  /* ---------- Search with suggestions as you type ---------- */
  const searchForm = document.getElementById('search');
  const searchBox = document.getElementById('search-box');
  const suggestions = document.getElementById('suggest');
  let typing;

  function hideSuggestions() {
    clearTimeout(typing);
    suggestions.hidden = true;
  }

  searchForm.elements.q.addEventListener('input', (event) => {
    clearTimeout(typing);
    const q = event.target.value.trim();
    if (q.length < 2 || !store) return hideSuggestions();
    typing = setTimeout(async () => {
      const found = await api(`/api/products?q=${encodeURIComponent(q)}`).catch(() => null);
      if (!found || searchForm.elements.q.value.trim() !== q) return;
      suggestions.innerHTML = found.length
        ? `<ul>${found
            .slice(0, 5)
            .map(
              (p) => `<li><a href="/product/${esc(p.slug)}">
                <img src="${esc(p.image)}" alt="">
                <span><strong>${esc(p.name)}</strong><small>${esc(p.category_name)}</small></span>
                <b>${money(p.price)}</b></a></li>`
            )
            .join('')}</ul>
           <a class="suggest-all" href="/shop?q=${encodeURIComponent(q)}">See all results (${found.length})</a>`
        : `<p>Nothing found. <a target="_blank" rel="noopener" href="${esc(whatsapp(`Assalam o Alaikum, do you have: ${q}`))}">Ask us on WhatsApp</a></p>`;
      suggestions.hidden = false;
    }, 200);
  });

  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const q = event.target.q.value.trim();
    go(q ? `/shop?q=${encodeURIComponent(q)}` : '/shop');
  });

  searchBox.addEventListener('focusout', (event) => {
    if (!searchBox.contains(event.relatedTarget)) setTimeout(() => !searchBox.contains(document.activeElement) && hideSuggestions(), 150);
  });

  /* ---------- Category menu (megamenu.js draws it once the categories are known) ---------- */
  let menu = null;

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideSuggestions();
  });

  /* ---------- Clicks and navigation ---------- */
  document.addEventListener('click', (event) => {
    if (!event.target.closest('#search-box')) hideSuggestions();

    const add = event.target.closest('[data-add]');
    if (add) {
      const added = cart.add(Number(add.dataset.add), Number(add.dataset.count || 1), Number(add.dataset.max));
      if (added) openDrawer(add.dataset.name).catch((err) => toast(err.message, true));
      else toast('You already have all we have in stock.', true);
      return;
    }
    const buy = event.target.closest('[data-buy]');
    if (buy) {
      cart.add(Number(buy.dataset.buy), Number(buy.dataset.count || 1), Number(buy.dataset.max));
      go('/checkout');
      return;
    }
    const link = event.target.closest('a[href^="/"]');
    if (!link || link.target || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const href = link.getAttribute('href');
    if (/^\/(admin|images|uploads)/.test(href)) return;
    event.preventDefault();
    go(href);
  });

  window.addEventListener('popstate', () => {
    drawer.close();
    render();
  });

  /* ---------- Header and footer ---------- */
  function drawShell() {
    const s = store.settings;
    const order = whatsapp('Assalam o Alaikum, I want to place an order.');
    document.getElementById('announce').textContent = s.announcement;
    document.getElementById('topbar-contact').innerHTML = `<a href="${esc(telephone())}">${icon('phone')}${esc(s.phone)}</a><span>${icon('clock')}${esc(s.hours)}</span>`;
    document.getElementById('placards').innerHTML = store.categories
      .slice(0, 7)
      .map((c) => `<a href="/shop?category=${esc(c.slug)}" data-slug="${esc(c.slug)}">${esc(c.name)}</a>`)
      .join('');
    menu = BPMenu.start({
      bar: document.getElementById('catbar'),
      button: document.getElementById('all-cats'),
      links: document.getElementById('placards'),
      panel: document.getElementById('mega'),
      categories: store.categories,
      loadProducts: (slug) => api(`/api/products?category=${encodeURIComponent(slug)}`),
      help: { whatsapp: whatsapp('Assalam o Alaikum, I have a question.'), phone: s.phone },
    });
    const wa = document.getElementById('wa-button');
    wa.href = order;
    wa.hidden = false;
    document.getElementById('tab-wa').href = order;
    document.getElementById('footer').innerHTML = `
      <div class="wrap footer-grid">
        <div>
          <p class="footer-brand"><img src="/images/brand/logo-b.jpg" alt="" width="44" height="44">${esc(s.store_name)}</p>
          <p>${esc(s.tagline)}</p>
          <ul class="info-list">
            <li>${icon('pin')}<span>${esc(s.address)}</span></li>
            <li>${icon('clock')}<span>${esc(s.hours)}</span></li>
            <li>${icon('phone')}<a href="${esc(telephone())}">${esc(s.phone)}</a></li>
          </ul>
        </div>
        <div>
          <h2>Shop</h2>
          <ul>
            ${store.categories.slice(0, 6).map((c) => `<li><a href="/shop?category=${esc(c.slug)}">${esc(c.name)}</a></li>`).join('')}
            <li><a href="/shop">All products</a></li>
          </ul>
        </div>
        <div>
          <h2>Your order</h2>
          <ul>
            <li><a href="/cart">Cart</a></li>
            <li><a href="/track">Track order</a></li>
            <li><a href="/prescription">Send prescription</a></li>
          </ul>
        </div>
        <div>
          <h2>Help</h2>
          <ul>
            <li><a href="/contact">Contact us</a></li>
            <li><a href="/rules">Rules and regulations</a></li>
            <li><a href="/images/stock/CREDITS.txt" target="_blank">Photo credits</a></li>
            <li><a href="/admin">Staff sign in</a></li>
          </ul>
          <div class="socials">
            <a target="_blank" rel="noopener" href="${esc(order)}" aria-label="WhatsApp">${icon('chat')}</a>
            ${s.instagram ? `<a target="_blank" rel="noopener" href="${esc(s.instagram)}" aria-label="Instagram">${icon('instagram')}</a>` : ''}
          </div>
        </div>
      </div>
      <div class="wrap footer-bottom">
        <p>© ${new Date().getFullYear()} ${esc(s.store_name)}, Attock</p>
        <p>Cash on delivery and bank transfer accepted</p>
      </div>`;
  }

  async function start() {
    document.querySelectorAll('[data-icon]').forEach((spot) => (spot.outerHTML = icon(spot.dataset.icon)));
    try {
      store = await api('/api/store');
    } catch (err) {
      main.innerHTML = `<p class="wrap page">${esc(err.message)}</p>`;
      return;
    }
    drawShell();
    showCount();
    window.BPReveal.cards(main, async (slug) => (await api(`/api/products/${slug}`)).product.photos?.[0]);
    render();
  }

  start();
})();
