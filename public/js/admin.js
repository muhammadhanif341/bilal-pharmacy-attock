'use strict';
(() => {
  const { esc, money, date, api, readImage, toast } = window.BP;
  const app = document.getElementById('app');

  const STATUS = { new: 'New', confirmed: 'Confirmed', packed: 'Packed', out_for_delivery: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled' };
  const ACTION = { confirmed: 'Confirm order', packed: 'Mark as packed', out_for_delivery: 'Send out for delivery', delivered: 'Mark as delivered', cancelled: 'Cancel order' };
  const badge = (status) => `<span class="badge ${esc(status)}">${esc(STATUS[status] || status)}</span>`;
  const waLink = (phone, message) => `https://wa.me/92${String(phone).slice(1)}?text=${encodeURIComponent(message)}`;

  /** API call that returns to the sign-in screen when the session has ended. */
  async function call(url, options) {
    try {
      return await api(url, options);
    } catch (err) {
      if (err.status === 401) showLogin();
      throw err;
    }
  }

  /** Runs an action and shows any error to the user. */
  async function attempt(button, action) {
    if (button) button.disabled = true;
    try {
      await action();
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  /** Asks for a second click before doing something that cannot be undone. */
  function confirmClick(button, label, action) {
    let armed = false;
    const original = button.textContent;
    button.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        button.textContent = label;
        setTimeout(() => {
          armed = false;
          button.textContent = original;
        }, 4000);
        return;
      }
      attempt(button, action);
    });
  }

  async function uploadImage(file) {
    const { url } = await call('/api/admin/images', { method: 'POST', body: { file: await readImage(file) } });
    return url;
  }

  /* ---------- Sign in ---------- */
  function showLogin() {
    app.innerHTML = `
      <form class="login" id="login">
        <img src="/images/brand/logo-b.jpg" alt="">
        <h1>Admin sign in</h1>
        <div class="form-error" id="error" role="alert"></div>
        <div class="field"><label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required></div>
        <button class="btn block" type="submit">Sign in</button>
        <p class="hint">First time? The password is in the file <strong>data/ADMIN-LOGIN.txt</strong> on the store computer.</p>
        <p><a href="/">Back to the store</a></p>
      </form>`;
    document.getElementById('login').addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        await api('/api/admin/login', { method: 'POST', body: { password: document.getElementById('password').value } });
        start();
      } catch (err) {
        document.getElementById('error').textContent = err.message;
      }
    });
  }

  function shell() {
    app.innerHTML = `
      <div class="layout">
        <nav class="side" aria-label="Admin">
          <div class="side-brand">Bilal Pharmacy<small>Admin panel</small></div>
          <a href="#/dashboard" data-page="dashboard">Dashboard</a>
          <a href="#/orders" data-page="orders">Orders <span class="count" id="order-count"></span></a>
          <a href="#/prescriptions" data-page="prescriptions">Prescriptions <span class="count" id="rx-count"></span></a>
          <a href="#/reviews" data-page="reviews">Reviews <span class="count" id="review-count"></span></a>
          <a href="#/products" data-page="products">Products</a>
          <a href="#/categories" data-page="categories">Categories</a>
          <a href="#/settings" data-page="settings">Settings</a>
          <span class="spacer"></span>
          <a href="/" target="_blank">Open store</a>
          <button id="logout">Sign out</button>
        </nav>
        <main class="content" id="content"></main>
      </div>`;
    document.getElementById('logout').addEventListener('click', async () => {
      await api('/api/admin/logout', { method: 'POST' }).catch(() => {});
      showLogin();
    });
  }

  function showCounts(summary) {
    document.getElementById('order-count').textContent = summary.new_orders || '';
    document.getElementById('rx-count').textContent = summary.new_prescriptions || '';
    document.getElementById('review-count').textContent = summary.new_reviews || '';
  }

  const ordersTable = (orders) =>
    !orders.length
      ? '<p>No orders here yet. New orders from the store will show up in this list.</p>'
      : `<div class="table-wrap"><table>
          <thead><tr><th>Order</th><th>Placed</th><th>Customer</th><th class="num">Total</th><th>Status</th></tr></thead>
          <tbody>${orders
            .map(
              (o) => `<tr>
                <td><a href="#/orders/${o.id}"><strong>${esc(o.code)}</strong></a>${o.needs_rx && !o.rx_checked ? ' <span class="badge low">Check Rx</span>' : ''}</td>
                <td>${esc(date(o.created_at))}</td>
                <td>${esc(o.name)}</td>
                <td class="num">${money(o.total)}</td>
                <td>${badge(o.status)}</td>
              </tr>`
            )
            .join('')}</tbody>
        </table></div>`;

  /* ---------- Pages. Each returns { html, mount } ---------- */
  async function dashboardPage() {
    const s = await call('/api/admin/summary');
    showCounts(s);
    return {
      html: `
        <div class="head"><h1>Dashboard</h1></div>
        <div class="stats">
          <a class="stat" href="#/orders?status=new"><strong>${s.new_orders}</strong><span>New orders to confirm</span></a>
          <a class="stat" href="#/orders"><strong>${s.today_orders}</strong><span>Orders today (${money(s.today_value)})</span></a>
          <a class="stat" href="#/orders?status=delivered"><strong>${money(s.month_sales)}</strong><span>Delivered in the last 30 days</span></a>
          <a class="stat" href="#/prescriptions"><strong>${s.new_prescriptions}</strong><span>New prescriptions</span></a>
        </div>
        ${
          s.sample_prices || s.sample_images
            ? `<div class="warning"><strong>Before you go live:</strong>
                <a href="#/products?show=sample-price">${s.sample_prices} products have a sample price</a> and
                <a href="#/products?show=sample-photo">${s.sample_images} need your own photo</a>.</div>`
            : ''
        }
        ${s.new_reviews ? `<div class="warning"><a href="#/reviews">${s.new_reviews} new customer ${s.new_reviews === 1 ? 'review is' : 'reviews are'} waiting for you to check.</a></div>` : ''}
        <div class="panel"><h2>Latest orders</h2>${ordersTable(s.recent)}</div>
        <div class="panel"><h2>Running low</h2>
          ${
            s.low_stock.length
              ? `<ul>${s.low_stock.map((p) => `<li><a href="#/products/${p.id}">${esc(p.name)}</a>: ${p.stock} left</li>`).join('')}</ul>`
              : '<p>Every product has more than 5 in stock.</p>'
          }
        </div>`,
    };
  }

  async function ordersPage(_, params) {
    const status = params.get('status') || '';
    const orders = await call(`/api/admin/orders${status ? `?status=${encodeURIComponent(status)}` : ''}`);
    return {
      html: `
        <div class="head"><h1>Orders</h1><button class="btn secondary small" id="refresh">Refresh</button></div>
        <nav class="tabs" aria-label="Filter orders">
          ${[['', 'All'], ...Object.entries(STATUS)]
            .map(([key, label]) => `<a href="#/orders${key ? `?status=${key}` : ''}" ${key === status ? 'aria-current="page"' : ''}>${label}</a>`)
            .join('')}
        </nav>
        <div class="panel">${ordersTable(orders)}</div>`,
      mount() {
        document.getElementById('refresh').addEventListener('click', render);
      },
    };
  }

  async function orderPage(id) {
    const o = await call(`/api/admin/orders/${id}`);
    const message = `Assalam o Alaikum ${o.name}, this is Bilal Pharmacy about your order ${o.code} (${money(o.total)}).`;
    return {
      html: `
        <div class="head"><h1>Order ${esc(o.code)} ${badge(o.status)}</h1><a href="#/orders">All orders</a></div>
        <div class="cols">
          <div class="panel">
            <h2>Customer</h2>
            <p><strong>${esc(o.name)}</strong><br>${esc(o.phone)}</p>
            <p>${esc(o.address)}<br>${esc(o.area)}</p>
            ${o.notes ? `<p><strong>Note:</strong> ${esc(o.notes)}</p>` : ''}
            <p>Payment: ${o.payment === 'bank' ? 'Bank transfer or mobile wallet' : 'Cash on delivery'}<br>Placed ${esc(date(o.created_at))}</p>
            <div class="actions">
              <a class="btn small" href="tel:${esc(o.phone)}">Call</a>
              <a class="btn secondary small" target="_blank" rel="noopener" href="${esc(waLink(o.phone, message))}">WhatsApp</a>
            </div>
          </div>
          <div class="panel">
            <h2>Items</h2>
            <table>
              <tbody>
                ${o.items.map((i) => `<tr><td>${esc(i.name)} × ${i.qty}</td><td class="num">${money(i.price * i.qty)}</td></tr>`).join('')}
                <tr><td>Delivery</td><td class="num">${money(o.delivery_fee)}</td></tr>
                <tr><td><strong>Total</strong></td><td class="num"><strong>${money(o.total)}</strong></td></tr>
              </tbody>
            </table>
          </div>
        </div>
        ${
          o.needs_rx
            ? `<div class="panel">
                <h2>Prescription</h2>
                ${
                  o.rx_file
                    ? `<a href="/api/admin/files/${esc(o.rx_file)}" target="_blank"><img class="rx-image" src="/api/admin/files/${esc(o.rx_file)}" alt="Prescription sent by the customer"></a>`
                    : '<p>The customer chose to send it on WhatsApp. Ask for it before confirming.</p>'
                }
                ${
                  o.rx_checked
                    ? '<p><strong>Checked by pharmacist.</strong></p>'
                    : o.status === 'new'
                      ? '<label class="check"><input type="checkbox" id="rx-checked"> A pharmacist has checked the prescription</label>'
                      : ''
                }
              </div>`
            : ''
        }
        ${
          o.next.length
            ? `<div class="panel actions">
                ${o.next.map((n) => `<button class="btn ${n === 'cancelled' ? 'danger' : ''}" data-status="${n}">${ACTION[n]}</button>`).join('')}
              </div>`
            : ''
        }`,
      mount() {
        document.querySelectorAll('[data-status]').forEach((button) => {
          const status = button.dataset.status;
          const move = async () => {
            await call(`/api/admin/orders/${id}`, {
              method: 'PATCH',
              body: { status, rx_checked: Boolean(document.getElementById('rx-checked')?.checked) },
            });
            toast(`Order is now: ${STATUS[status]}`);
            await render();
          };
          if (status === 'cancelled') confirmClick(button, 'Click again to cancel', move);
          else button.addEventListener('click', () => attempt(button, move));
        });
      },
    };
  }

  async function productsPage(_, params) {
    const products = await call('/api/admin/products');
    const FILTERS = {
      '': ['All products', () => true],
      'sample-price': ['Sample price', (p) => p.sample_price],
      'sample-photo': ['Needs own photo', (p) => p.sample_image],
      low: ['Running low', (p) => p.stock <= 5],
      hidden: ['Hidden from store', (p) => !p.active],
    };
    const show = Object.hasOwn(FILTERS, params.get('show') || '') ? params.get('show') || '' : '';
    const rows = (term) => {
      const list = products.filter((p) => FILTERS[show][1](p) && `${p.name} ${p.brand} ${p.category_name}`.toLowerCase().includes(term));
      if (!list.length) return '<tr><td colspan="5">No products match.</td></tr>';
      return list
        .map(
          (p) => `<tr>
            <td><img class="thumb" src="${esc(p.image)}" alt="" loading="lazy"></td>
            <td><a href="#/products/${p.id}"><strong>${esc(p.name)}</strong></a><br><span class="hint">${esc(p.category_name)}</span></td>
            <td class="num">${money(p.price)}</td>
            <td class="num">${p.stock <= 5 ? `<span class="badge low">${p.stock}</span>` : p.stock}</td>
            <td>${p.active ? '' : '<span class="badge">Hidden</span>'} ${p.sample_price ? '<span class="badge sample">Sample price</span>' : ''} ${p.sample_image ? '<span class="badge sample">Needs photo</span>' : ''}</td>
          </tr>`
        )
        .join('');
    };
    return {
      html: `
        <div class="head"><h1>Products (${products.length})</h1><a class="btn" href="#/products/new">Add product</a></div>
        <div class="filters">
          <input type="search" id="term" placeholder="Search by name, brand or category" aria-label="Search products">
          <select id="show" aria-label="Filter">${Object.entries(FILTERS).map(([k, [label]]) => `<option value="${k}" ${k === show ? 'selected' : ''}>${label}</option>`).join('')}</select>
        </div>
        <div class="panel table-wrap"><table>
          <thead><tr><th>Photo</th><th>Product</th><th class="num">Price</th><th class="num">Stock</th><th></th></tr></thead>
          <tbody id="rows">${rows('')}</tbody>
        </table></div>`,
      mount() {
        document.getElementById('term').addEventListener('input', (e) => {
          document.getElementById('rows').innerHTML = rows(e.target.value.trim().toLowerCase());
        });
        document.getElementById('show').addEventListener('change', (e) => {
          location.hash = e.target.value ? `#/products?show=${e.target.value}` : '#/products';
        });
      },
    };
  }

  async function productFormPage(id) {
    const isNew = id === 'new';
    const [categories, products] = await Promise.all([call('/api/admin/categories'), isNew ? [] : call('/api/admin/products')]);
    const p = isNew ? { active: 1, stock: 10, category_id: categories[0]?.id, image: '' } : products.find((x) => x.id === Number(id));
    if (!p) return { html: '<p>That product no longer exists. <a href="#/products">Back to products</a></p>' };
    const input = (name, label, value, attrs = '') =>
      `<div class="field"><label for="${name}">${label}</label><input id="${name}" name="${name}" value="${esc(value ?? '')}" ${attrs}></div>`;
    const check = (name, label, on) => `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}> ${label}</label>`;
    return {
      html: `
        <div class="head"><h1>${isNew ? 'Add product' : 'Edit product'}</h1><a href="#/products">All products</a></div>
        <form id="product" class="panel" novalidate>
          ${input('name', 'Product name', p.name)}
          <div class="three">
            <div class="field"><label for="category_id">Category</label><select id="category_id" name="category_id">
              ${categories.map((c) => `<option value="${c.id}" ${c.id === p.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select></div>
            ${input('brand', 'Brand', p.brand)}
            ${input('unit', 'Pack size', p.unit, 'placeholder="100 ml, 10 tablets…"')}
          </div>
          <div class="three">
            ${input('price', 'Price (Rs)', p.price, 'type="number" min="1"')}
            ${input('old_price', 'Old price, if on sale (Rs)', p.old_price || '', 'type="number" min="0"')}
            ${input('stock', 'In stock', p.stock, 'type="number" min="0"')}
          </div>
          <div class="field"><label for="description">Description</label><textarea id="description" name="description">${esc(p.description || '')}</textarea></div>
          <div class="field">
            <label for="photo">Photo</label>
            <img class="preview" id="preview" src="${esc(p.image)}" alt="Current product photo" ${p.image ? '' : 'hidden'}>
            <input id="photo" type="file" accept="image/*">
          </div>
          <div class="field">
            <label for="more-photos">More photos (back, box, other colours)</label>
            <div class="photo-list" id="photo-list"></div>
            <input id="more-photos" type="file" accept="image/*" multiple>
            <p class="hint">Up to 7. Customers can flip through them on the product page.</p>
          </div>
          ${check('active', 'Show in the store', p.active)}
          ${check('featured', 'Show under “Popular” on the home page', p.featured)}
          ${check('rx', 'Needs a prescription', p.rx)}
          ${check('sample_price', 'This price is only a sample (untick once you set the real price)', p.sample_price)}
          ${check('sample_image', 'This photo is a placeholder (untick once you upload your own)', p.sample_image)}
          <div class="actions">
            <button class="btn" type="submit">${isNew ? 'Add product' : 'Save changes'}</button>
            ${isNew ? '' : '<button class="btn danger" type="button" id="delete">Delete product</button>'}
          </div>
        </form>`,
      mount() {
        const form = document.getElementById('product');
        const field = (name) => form.elements.namedItem(name);
        let image = p.image;
        field('price').addEventListener('input', () => (field('sample_price').checked = false));
        document.getElementById('photo').addEventListener('change', (event) => {
          const file = event.target.files[0];
          if (!file) return;
          attempt(form.querySelector('[type=submit]'), async () => {
            image = await uploadImage(file);
            const preview = document.getElementById('preview');
            preview.src = image;
            preview.hidden = false;
            field('sample_image').checked = false;
            toast('Photo uploaded. Save to keep it.');
          });
        });
        const photos = [...(p.photos || [])];
        const list = document.getElementById('photo-list');
        const drawPhotos = () => {
          list.innerHTML = photos
            .map(
              (src, n) =>
                `<figure><img class="thumb" src="${esc(src)}" alt="Extra photo ${n + 1}"><button type="button" data-remove="${n}">Remove</button></figure>`
            )
            .join('');
        };
        drawPhotos();
        list.addEventListener('click', (event) => {
          const button = event.target.closest('[data-remove]');
          if (!button) return;
          photos.splice(Number(button.dataset.remove), 1);
          drawPhotos();
          toast('Photo removed. Save to keep the change.');
        });
        document.getElementById('more-photos').addEventListener('change', (event) => {
          const files = [...event.target.files];
          event.target.value = '';
          if (!files.length) return;
          if (photos.length + files.length > 7) return toast('A product can have up to 7 extra photos.', true);
          attempt(form.querySelector('[type=submit]'), async () => {
            for (const file of files) {
              photos.push(await uploadImage(file));
              drawPhotos();
            }
            toast('Photos uploaded. Save to keep them.');
          });
        });
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const body = { image, photos };
          for (const name of ['name', 'brand', 'unit', 'description', 'category_id', 'price', 'old_price', 'stock']) body[name] = field(name).value;
          for (const name of ['active', 'featured', 'rx', 'sample_price', 'sample_image']) body[name] = field(name).checked;
          attempt(form.querySelector('[type=submit]'), async () => {
            await call(isNew ? '/api/admin/products' : `/api/admin/products/${p.id}`, { method: isNew ? 'POST' : 'PUT', body });
            toast(isNew ? 'Product added' : 'Changes saved');
            location.hash = '#/products';
          });
        });
        const remove = document.getElementById('delete');
        if (remove) {
          confirmClick(remove, 'Click again to delete', async () => {
            await call(`/api/admin/products/${p.id}`, { method: 'DELETE' });
            toast('Product deleted');
            location.hash = '#/products';
          });
        }
      },
    };
  }

  async function categoriesPage() {
    const categories = await call('/api/admin/categories');
    const row = (c) => `
      <form class="category-row" data-id="${c.id || ''}" data-image="${esc(c.image || '')}">
        <label title="Change photo">
          <img class="thumb" src="${esc(c.image || '/images/brand/logo-b.jpg')}" alt="Change photo">
          <input type="file" accept="image/*" class="sr-only">
        </label>
        <input name="title" value="${esc(c.name || '')}" placeholder="Category name" aria-label="Category name">
        <input name="urdu" value="${esc(c.urdu || '')}" placeholder="Urdu name" aria-label="Urdu name" dir="auto">
        <input name="sort" type="number" min="0" value="${c.sort ?? categories.length + 1}" aria-label="Position">
        <span class="actions">
          <button class="btn small" type="submit">${c.id ? 'Save' : 'Add category'}</button>
          ${c.id && !c.count ? '<button class="btn danger small" type="button" data-delete>Delete</button>' : ''}
          ${c.id ? `<span class="hint">${c.count} products</span>` : ''}
        </span>
      </form>`;
    return {
      html: `
        <div class="head"><h1>Categories</h1></div>
        <p class="hint">Click a picture to change it. The number sets the order in the store.</p>
        <div class="panel">${categories.map(row).join('')}</div>
        <div class="panel"><h2>New category</h2>${row({})}</div>`,
      mount() {
        document.querySelectorAll('.category-row').forEach((form) => {
          const id = form.dataset.id;
          let image = form.dataset.image;
          form.querySelector('[type=file]').addEventListener('change', (event) => {
            const file = event.target.files[0];
            if (!file) return;
            attempt(null, async () => {
              image = await uploadImage(file);
              form.querySelector('img').src = image;
              toast('Photo uploaded. Save to keep it.');
            });
          });
          form.addEventListener('submit', (event) => {
            event.preventDefault();
            attempt(form.querySelector('[type=submit]'), async () => {
              await call(`/api/admin/categories${id ? `/${id}` : ''}`, {
                method: id ? 'PUT' : 'POST',
                body: { name: form.elements.title.value, urdu: form.elements.urdu.value, sort: form.elements.sort.value, image },
              });
              toast(id ? 'Category saved' : 'Category added');
              await render();
            });
          });
          const remove = form.querySelector('[data-delete]');
          if (remove) {
            confirmClick(remove, 'Click again', async () => {
              await call(`/api/admin/categories/${id}`, { method: 'DELETE' });
              toast('Category deleted');
              await render();
            });
          }
        });
      },
    };
  }

  async function prescriptionsPage() {
    const list = await call('/api/admin/prescriptions');
    return {
      html: `
        <div class="head"><h1>Prescriptions</h1></div>
        ${
          !list.length
            ? '<div class="panel"><p>No prescriptions yet. Photos that customers upload will show up here.</p></div>'
            : `<div class="cards">${list
                .map(
                  (r) => `<div class="panel">
                    <a href="/api/admin/files/${esc(r.file)}" target="_blank"><img class="rx-image" src="/api/admin/files/${esc(r.file)}" alt="Prescription from ${esc(r.name)}"></a>
                    <p><strong>${esc(r.name)}</strong> <span class="badge ${r.status === 'new' ? 'new' : 'delivered'}">${r.status === 'new' ? 'New' : 'Handled'}</span><br>
                      ${esc(r.phone)}<br><span class="hint">${esc(date(r.created_at))}</span></p>
                    ${r.address ? `<p>${esc(r.address)}</p>` : ''}
                    ${r.notes ? `<p><strong>Note:</strong> ${esc(r.notes)}</p>` : ''}
                    <div class="actions">
                      <a class="btn secondary small" target="_blank" rel="noopener" href="${esc(waLink(r.phone, `Assalam o Alaikum ${r.name}, this is Bilal Pharmacy about your prescription.`))}">WhatsApp</a>
                      <button class="btn small" data-id="${r.id}" data-status="${r.status === 'new' ? 'handled' : 'new'}">${r.status === 'new' ? 'Mark as handled' : 'Mark as new'}</button>
                    </div>
                  </div>`
                )
                .join('')}</div>`
        }`,
      mount() {
        document.querySelectorAll('[data-status]').forEach((button) =>
          button.addEventListener('click', () =>
            attempt(button, async () => {
              await call(`/api/admin/prescriptions/${button.dataset.id}`, { method: 'PATCH', body: { status: button.dataset.status } });
              await render();
            })
          )
        );
      },
    };
  }

  const REVIEW_BADGE = { new: ['new', 'Waiting'], published: ['delivered', 'Showing'], hidden: ['cancelled', 'Hidden'] };

  async function reviewsPage() {
    const list = await call('/api/admin/reviews');
    return {
      html: `
        <div class="head"><h1>Reviews</h1></div>
        <p class="hint">A review appears on the product page only after you show it. Show honest reviews, good or bad. Hide the ones with abuse, private details or medical claims.</p>
        ${
          !list.length
            ? '<div class="panel"><p>No reviews yet. Customers can write one after their order is marked as delivered.</p></div>'
            : `<div class="cards">${list
                .map(
                  (r) => `<div class="panel">
                    <p><strong>${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</strong> <span class="badge ${REVIEW_BADGE[r.status][0]}">${REVIEW_BADGE[r.status][1]}</span></p>
                    <p><a href="/product/${esc(r.slug)}" target="_blank">${esc(r.product)}</a></p>
                    <p>“${esc(r.text)}”</p>
                    <p class="hint">${esc(r.name)}, ${esc(r.area)} · order <a href="#/orders/${r.order_id}">${esc(r.code)}</a> · ${esc(date(r.created_at))}</p>
                    <div class="actions">
                      ${r.status !== 'published' ? `<button class="btn small" data-id="${r.id}" data-review="published">Show on store</button>` : ''}
                      ${r.status !== 'hidden' ? `<button class="btn secondary small" data-id="${r.id}" data-review="hidden">Hide</button>` : ''}
                    </div>
                  </div>`
                )
                .join('')}</div>`
        }`,
      mount() {
        document.querySelectorAll('[data-review]').forEach((button) =>
          button.addEventListener('click', () =>
            attempt(button, async () => {
              await call(`/api/admin/reviews/${button.dataset.id}`, { method: 'PATCH', body: { status: button.dataset.review } });
              showCounts(await call('/api/admin/summary'));
              await render();
            })
          )
        );
      },
    };
  }

  async function settingsPage() {
    const s = await call('/api/admin/settings');
    const input = (name, label, hint = '', attrs = '') =>
      `<div class="field"><label for="${name}">${label}</label><input id="${name}" name="${name}" value="${esc(s[name])}" ${attrs}>${hint ? `<p class="hint">${hint}</p>` : ''}</div>`;
    return {
      html: `
        <div class="head"><h1>Settings</h1></div>
        <form id="settings" class="panel" novalidate>
          <h2>Shop details</h2>
          <div class="two">${input('store_name', 'Shop name')}${input('tagline', 'Tagline')}</div>
          <div class="two">${input('phone', 'Phone number')}${input('whatsapp', 'WhatsApp number', 'With country code and no spaces, like 923153333040')}</div>
          ${input('address', 'Address')}
          <div class="two">${input('hours', 'Opening hours')}${input('instagram', 'Instagram link')}</div>
          ${input('announcement', 'Message at the top of the store', 'Leave empty to hide it')}
          <h2>Delivery and payment</h2>
          <div class="field"><label for="areas">Delivery areas and fees</label>
            <textarea id="areas" rows="5">${esc(s.delivery_areas.map((a) => `${a.name} = ${a.fee}`).join('\n'))}</textarea>
            <p class="hint">One per line: area name = fee in rupees</p>
          </div>
          ${input('free_delivery_over', 'Free delivery on orders of (Rs)', 'Write 0 to turn free delivery off', 'type="number" min="0"')}
          <div class="field"><label for="bank_details">Bank or wallet details shown at checkout</label>
            <textarea id="bank_details" name="bank_details">${esc(s.bank_details)}</textarea>
          </div>
          <button class="btn" type="submit">Save settings</button>
        </form>
        <form id="password" class="panel" novalidate>
          <h2>Change admin password</h2>
          <div class="three">
            <div class="field"><label for="current">Current password</label><input id="current" type="password" autocomplete="current-password"></div>
            <div class="field"><label for="next">New password (8 or more characters)</label><input id="next" type="password" autocomplete="new-password"></div>
            <div class="field"><label for="again">New password again</label><input id="again" type="password" autocomplete="new-password"></div>
          </div>
          <button class="btn" type="submit">Change password</button>
        </form>`,
      mount() {
        const form = document.getElementById('settings');
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const body = {};
          for (const name of ['store_name', 'tagline', 'phone', 'whatsapp', 'address', 'hours', 'instagram', 'announcement', 'free_delivery_over', 'bank_details']) {
            body[name] = form.elements.namedItem(name).value;
          }
          body.delivery_areas = document
            .getElementById('areas')
            .value.split('\n')
            .filter((line) => line.trim())
            .map((line) => {
              const [name, fee] = line.split('=');
              return { name: name.trim(), fee: fee === undefined ? '' : fee.trim() };
            });
          attempt(form.querySelector('[type=submit]'), async () => {
            await call('/api/admin/settings', { method: 'PUT', body });
            toast('Settings saved');
          });
        });
        const passwordForm = document.getElementById('password');
        passwordForm.addEventListener('submit', (event) => {
          event.preventDefault();
          const value = (id) => document.getElementById(id).value;
          if (value('next') !== value('again')) return toast('The two new passwords do not match.', true);
          attempt(passwordForm.querySelector('[type=submit]'), async () => {
            await call('/api/admin/password', { method: 'POST', body: { current: value('current'), next: value('next') } });
            passwordForm.reset();
            toast('Password changed');
          });
        });
      },
    };
  }

  /* ---------- Router ---------- */
  const PAGES = {
    dashboard: dashboardPage,
    orders: (id, params) => (id ? orderPage(id) : ordersPage(id, params)),
    prescriptions: prescriptionsPage,
    reviews: reviewsPage,
    products: (id, params) => (id ? productFormPage(id) : productsPage(id, params)),
    categories: categoriesPage,
    settings: settingsPage,
  };

  let latest = 0;
  async function render() {
    const content = document.getElementById('content');
    if (!content) return;
    const ticket = ++latest;
    const [path, query] = location.hash.replace(/^#\/?/, '').split('?');
    const [name, id] = path.split('/');
    const page = Object.hasOwn(PAGES, name) ? name : 'dashboard';
    document.querySelectorAll('[data-page]').forEach((a) => {
      if (a.dataset.page === page) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    try {
      const view = await PAGES[page](id, new URLSearchParams(query));
      if (ticket !== latest || !content.isConnected) return;
      content.innerHTML = view.html;
      view.mount?.();
    } catch (err) {
      if (err.status !== 401 && content.isConnected) content.innerHTML = `<div class="panel"><p>${esc(err.message)}</p></div>`;
    }
  }

  async function start() {
    shell();
    try {
      showCounts(await call('/api/admin/summary'));
    } catch (err) {
      if (err.status === 401) return;
    }
    render();
  }

  window.addEventListener('hashchange', render);
  start();
})();
