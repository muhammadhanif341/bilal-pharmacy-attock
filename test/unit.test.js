'use strict';
// Unit tests: each function on its own, using a throwaway data folder.
const { describe, test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { PassThrough } = require('node:stream');
const consumers = require('node:stream/consumers');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-unit-'));
process.env.DATA_DIR = dataDir;
delete process.env.ADMIN_PASSWORD;

const { HttpError, readJson, serveFile, saveImage, text, integer, mobile } = require('../lib/http');
const { db, getSetting, setSetting, getStoreSettings, transaction, uniqueSlug } = require('../lib/db');
const auth = require('../lib/auth');

after(() => {
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const refused = (status) => (err) => err instanceof HttpError && err.status === status;
const dataUrl = (bytes) => 'data:image/jpeg;base64,' + Buffer.from(bytes).toString('base64');

describe('mobile numbers', () => {
  test('every common way of writing a number gives 03XXXXXXXXX', () => {
    for (const input of ['03153333040', '0315-3333040', '0315 333 3040', '+923153333040', '00923153333040', '923153333040']) {
      assert.equal(mobile(input), '03153333040', input);
    }
  });

  test('wrong numbers are refused', () => {
    for (const input of ['', null, '123', '0315333304', '031533330401', '05726123456', 'abcdefghijk']) {
      assert.throws(() => mobile(input), refused(400), String(input));
    }
  });
});

describe('text fields', () => {
  test('spaces around the text are removed', () => {
    assert.equal(text('  Ali  ', 'your name'), 'Ali');
  });

  test('too short and too long text is refused', () => {
    assert.throws(() => text('   ', 'your name', { min: 1 }), refused(400));
    assert.throws(() => text('ab', 'your address', { min: 10 }), refused(400));
    assert.throws(() => text('x'.repeat(11), 'a note', { max: 10 }), refused(400));
  });

  test('a value that is not text counts as empty', () => {
    assert.equal(text(undefined, 'a note'), '');
    assert.equal(text({ a: 1 }, 'a note'), '');
  });
});

describe('whole numbers', () => {
  test('numbers and number strings are accepted', () => {
    assert.equal(integer(5, 'stock'), 5);
    assert.equal(integer('250', 'price'), 250);
    assert.equal(integer(0, 'stock'), 0);
  });

  test('empty, decimal, negative and huge values are refused', () => {
    for (const value of ['', null, undefined, 'abc', 1.5, -1, 20_000_000]) {
      assert.throws(() => integer(value, 'price'), refused(400), String(value));
    }
  });
});

describe('photo upload', () => {
  test('JPG, PNG and WebP are saved with the right ending', () => {
    const photos = {
      jpg: [0xff, 0xd8, 0xff, 0xe0, 0, 0],
      png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0],
      webp: Buffer.from('RIFF0000WEBPVP8 '),
    };
    for (const [ending, bytes] of Object.entries(photos)) {
      const name = saveImage(dataUrl(bytes), dataDir);
      assert.ok(name.endsWith('.' + ending), name);
      assert.deepEqual(fs.readFileSync(path.join(dataDir, name)), Buffer.from(bytes));
    }
  });

  test('files that only pretend to be photos are refused', () => {
    assert.throws(() => saveImage(dataUrl(Buffer.from('<script>alert(1)</script>')), dataDir), refused(400));
    assert.throws(() => saveImage('not a photo', dataDir), refused(400));
    assert.throws(() => saveImage(undefined, dataDir), refused(400));
  });

  test('photos over 5 MB are refused', () => {
    const big = Buffer.alloc(5 * 1024 * 1024 + 1);
    big.set([0xff, 0xd8, 0xff]);
    assert.throws(() => saveImage(dataUrl(big), dataDir), refused(413));
  });
});

describe('reading a request', () => {
  const requestWith = (body) => {
    const req = new PassThrough();
    const result = readJson(req);
    req.end(body);
    return result;
  };

  test('JSON is read, and an empty body gives an empty object', async () => {
    assert.deepEqual(await requestWith('{"a":1}'), { a: 1 });
    assert.deepEqual(await requestWith(''), {});
  });

  test('broken or non-object JSON is refused', async () => {
    await assert.rejects(requestWith('{broken'), refused(400));
    await assert.rejects(requestWith('42'), refused(400));
  });

  test('a body over 8 MB is refused', async () => {
    await assert.rejects(requestWith(Buffer.alloc(8 * 1024 * 1024 + 1)), refused(413));
  });
});

describe('serving files', () => {
  const folder = path.join(dataDir, 'site');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'hello.txt'), 'hello');
  fs.writeFileSync(path.join(dataDir, 'secret.txt'), 'secret');

  test('a file inside the folder is sent', async () => {
    const res = new PassThrough();
    res.writeHead = (status, headers) => Object.assign(res, { status, headers });
    assert.equal(serveFile(res, folder, 'hello.txt'), true);
    assert.equal(await consumers.text(res), 'hello');
    assert.equal(res.status, 200);
    assert.equal(res.headers['Content-Type'], 'text/plain; charset=utf-8');
  });

  test('files outside the folder, missing files and folders are not sent', () => {
    for (const name of ['../secret.txt', '..\\secret.txt', 'missing.txt', '']) {
      assert.equal(serveFile({}, folder, name), false, name);
    }
  });
});

describe('settings and database', () => {
  test('a setting has a default until it is changed', () => {
    assert.equal(getSetting('free_delivery_over'), 3000);
    setSetting('free_delivery_over', 5000);
    assert.equal(getSetting('free_delivery_over'), 5000);
  });

  test('the settings shown to customers never include the password', () => {
    setSetting('admin_password_hash', 'x:y');
    assert.equal('admin_password_hash' in getStoreSettings(), false);
    db.prepare("DELETE FROM settings WHERE key = 'admin_password_hash'").run();
  });

  test('a failed transaction changes nothing', () => {
    transaction(() => setSetting('hours', 'Morning'));
    assert.throws(
      () =>
        transaction(() => {
          setSetting('hours', 'Night');
          throw new Error('stop');
        }),
      /stop/
    );
    assert.equal(getSetting('hours'), 'Morning');
  });

  test('web addresses are made from names and never repeat', () => {
    assert.equal(uniqueSlug('products', 'Panadol 500 mg Tablets'), 'panadol-500-mg-tablets');
    assert.equal(uniqueSlug('products', '  Crème Brûlée!  '), 'creme-brulee');
    assert.equal(uniqueSlug('products', 'عطر'), 'item');
    const { lastInsertRowid } = db.prepare('INSERT INTO categories (slug, name) VALUES (?, ?)').run('medicines', 'Medicines');
    assert.equal(uniqueSlug('categories', 'Medicines'), 'medicines-2');
    assert.equal(uniqueSlug('categories', 'Medicines', lastInsertRowid), 'medicines');
    assert.throws(() => uniqueSlug('settings', 'x'));
  });
});

describe('admin sign in', () => {
  const response = () => {
    const headers = {};
    return { headers, setHeader: (key, value) => (headers[key] = value) };
  };
  const signIn = (requestHeaders = {}) => {
    const res = response();
    auth.startSession({ headers: requestHeaders }, res);
    const header = res.headers['Set-Cookie'];
    return { header, request: { headers: { cookie: header.split(';')[0] } } };
  };

  test('first start writes a password file, changing the password removes it', () => {
    const file = path.join(dataDir, 'ADMIN-LOGIN.txt');
    auth.ensureAdminPassword();
    const first = /Password: (\S+)/.exec(fs.readFileSync(file, 'utf8'))[1];
    assert.equal(auth.checkPassword(first), true);
    auth.ensureAdminPassword();
    assert.equal(auth.checkPassword(first), true, 'a second start keeps the same password');

    auth.changePassword('unit-test-password');
    assert.equal(fs.existsSync(file), false);
    assert.equal(auth.checkPassword(first), false);
    assert.equal(auth.checkPassword('unit-test-password'), true);
  });

  test('wrong, missing and very long passwords fail', () => {
    for (const value of ['wrong', '', undefined, 12345, 'x'.repeat(201)]) {
      assert.equal(auth.checkPassword(value), false);
    }
  });

  test('signing in works until signing out', () => {
    const session = signIn();
    assert.match(session.header, /HttpOnly; SameSite=Strict/);
    assert.equal(auth.isSignedIn(session.request), true);
    assert.equal(auth.isSignedIn({ headers: {} }), false);
    assert.equal(auth.isSignedIn({ headers: { cookie: 'bp_admin=made-up' } }), false);
    auth.endSession(session.request, response());
    assert.equal(auth.isSignedIn(session.request), false);
  });

  test('changing the password signs everyone out', () => {
    const session = signIn();
    auth.changePassword('another-test-password');
    assert.equal(auth.isSignedIn(session.request), false);
  });

  test('the cookie is marked Secure on HTTPS', () => {
    assert.match(signIn({ 'x-forwarded-proto': 'https' }).header, /; Secure$/);
  });

  test('too many tries are blocked for a while', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
    assert.equal(auth.allow('visitor', 2, 1000), true);
    assert.equal(auth.allow('visitor', 2, 1000), true);
    assert.equal(auth.allow('visitor', 2, 1000), false);
    assert.equal(auth.allow('someone else', 2, 1000), true);
    t.mock.timers.tick(1001);
    assert.equal(auth.allow('visitor', 2, 1000), true);
  });
});

describe('photo gallery', () => {
  const context = { window: {} };
  vm.createContext(context);
  for (const file of ['common.js', 'gallery.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8'), context);
  }
  const { move, swipeStep, html } = context.window.BPGallery;
  const count = (markup, pattern) => (markup.match(pattern) || []).length;

  test('arrows go round from the last photo to the first', () => {
    assert.equal(move(0, 1, 3), 1);
    assert.equal(move(2, 1, 3), 0);
    assert.equal(move(0, -1, 3), 2);
  });

  test('only a clear sideways swipe changes the photo', () => {
    assert.equal(swipeStep(-80, 5), 1, 'swipe left shows the next photo');
    assert.equal(swipeStep(80, 5), -1, 'swipe right shows the previous photo');
    assert.equal(swipeStep(20, 0), 0, 'too short');
    assert.equal(swipeStep(60, 80), 0, 'this is scrolling the page');
  });

  test('one photo has no thumbnails, arrows or counter', () => {
    const markup = html(['/images/a.jpg'], 'Panadol');
    assert.equal(count(markup, /<img /g), 1);
    assert.doesNotMatch(markup, /gallery-thumb|gallery-arrows|gallery-count|tabindex/);
  });

  test('several photos get a thumbnail each, two arrows and a counter', () => {
    const markup = html(['/images/a.jpg', '/images/b.jpg', '/images/c.jpg'], 'Watch');
    assert.equal(count(markup, /class="gallery-thumb"/g), 3);
    assert.equal(count(markup, /class="gallery-slide"/g), 3);
    assert.equal(count(markup, /data-step=/g), 2);
    assert.match(markup, />1 \/ 3</);
  });

  test('a product name cannot add HTML to the page', () => {
    const markup = html(['/images/a.jpg'], '"><script>alert(1)</script>');
    assert.doesNotMatch(markup, /<script>/);
  });
});

describe('expanding photo panels', () => {
  const context = { window: {} };
  vm.createContext(context);
  for (const file of ['common.js', 'ui.js', 'showcase.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8'), context);
  }
  const { PANELS, html, start } = context.window.BPShowcase;
  const categories = PANELS.map((panel) => ({ slug: panel.slug, name: `Name of ${panel.slug}`, count: 3 }));
  const count = (markup, pattern) => (markup.match(pattern) || []).length;

  test('each panel links to its department and its photo exists', () => {
    const markup = html(categories);
    for (const panel of PANELS) {
      assert.ok(markup.includes(`href="/shop?category=${panel.slug}"`));
      assert.ok(markup.includes(`Name of ${panel.slug}`));
      assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', panel.image)), panel.image);
    }
    assert.equal(count(markup, /is-active/g), 1, 'one panel starts open');
  });

  test('a missing department drops its panel, and too few hide the row', () => {
    assert.equal(count(html(categories.slice(1)), /<li /g), PANELS.length - 1);
    assert.equal(html(categories.slice(0, 2)), '');
  });

  test('the mouse or the keyboard opens one panel at a time; touch does nothing', () => {
    const panels = [0, 1, 2].map(() => {
      const panel = { on: {}, open: false };
      panel.classList = { toggle: (name, on) => (panel.open = on) };
      panel.addEventListener = (type, handler) => (panel.on[type] = handler);
      return panel;
    });
    start({ querySelectorAll: () => panels });
    const open = () => panels.map((p) => p.open);

    panels[2].on.pointerenter({ pointerType: 'touch' });
    assert.deepEqual(open(), [false, false, false]);
    panels[2].on.pointerenter({ pointerType: 'mouse' });
    assert.deepEqual(open(), [false, false, true]);
    panels[1].on.focusin();
    assert.deepEqual(open(), [false, true, false]);
  });

  test('a category name cannot add HTML to the page', () => {
    const bad = categories.map((c) => ({ ...c, name: '<script>alert(1)</script>' }));
    assert.doesNotMatch(html(bad), /<script>/);
  });
});

describe('category colour cards', () => {
  const context = { window: {} };
  vm.createContext(context);
  for (const file of ['common.js', 'ui.js', 'departments.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8'), context);
  }
  const { FEATURED, html } = context.window.BPDepartments;
  const category = (slug, extra = {}) => ({ slug, name: `Name of ${slug}`, urdu: 'دوا', image: `/images/stock/${slug}.jpg`, count: 3, ...extra });
  const categories = [...FEATURED.map((f) => category(f.slug)), category('wallets', { count: 1 }), category('new-department')];
  const count = (markup, pattern) => (markup.match(pattern) || []).length;

  test('every department is shown exactly once, large or small', () => {
    const markup = html(categories);
    assert.equal(count(markup, /class="dept"/g), FEATURED.length);
    assert.equal(count(markup, /class="dept-pill"/g), 2);
    for (const c of categories) assert.equal(count(markup, new RegExp(`href="/shop\\?category=${c.slug}"`, 'g')), 1, c.slug);
  });

  test('each large card has its own colour and a photo that exists', () => {
    assert.equal(new Set(FEATURED.map((f) => f.tint)).size, FEATURED.length);
    for (const { image } of FEATURED) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', image)), image);
    assert.ok(html(categories).includes(`--tint: ${FEATURED[0].tint}`));
  });

  test('a photo uploaded in the admin panel replaces the chosen one', () => {
    const markup = html([category('medicines', { image: '/uploads/products/mine.jpg' })]);
    assert.match(markup, /src="\/uploads\/products\/mine\.jpg"/);
    assert.doesNotMatch(markup, /capsules/);
  });

  test('counts read naturally and empty rows are left out', () => {
    assert.match(html(categories), />1 product</);
    assert.match(html(categories), />3 products</);
    assert.doesNotMatch(html([category('wallets')]), /class="depts"/);
    assert.doesNotMatch(html([category('medicines')]), /class="dept-pills"/);
  });

  test('a category name cannot add HTML to the page', () => {
    const bad = categories.map((c) => ({ ...c, name: '<script>alert(1)</script>', urdu: '<b>x</b>' }));
    assert.doesNotMatch(html(bad), /<script>|<b>x/);
  });
});

describe('photo reveal', () => {
  const window = { requestAnimationFrame: (run) => run() };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'reveal.js'), 'utf8'), { window });
  const { origin, frame, cards } = window.BPReveal;
  const box = { left: 100, top: 50, width: 200, height: 100 };

  /** A stand-in for a page element, enough for the reveal to work on. */
  const fakeElement = (extra = {}) => {
    const element = {
      on: {}, css: {}, attributes: {}, dataset: {}, classes: new Set(),
      style: { setProperty: (key, value) => (element.css[key] = value) },
      addEventListener: (type, handler) => (element.on[type] = handler),
      setAttribute: (name, value) => (element.attributes[name] = value),
      getBoundingClientRect: () => box,
      ...extra,
    };
    element.classList = {
      add: (name) => element.classes.add(name),
      toggle: (name, on) => (on ? element.classes.add(name) : element.classes.delete(name)),
    };
    return element;
  };

  test('the circle starts under the pointer, or in the middle without one', () => {
    assert.deepEqual({ ...origin(box, { clientX: 150, clientY: 125 }) }, { x: 25, y: 75 });
    assert.deepEqual({ ...origin(box, { clientX: 0, clientY: 999 }) }, { x: 0, y: 100 });
    assert.deepEqual({ ...origin(box, null) }, { x: 50, y: 50 });
  });

  test('the mouse shows the second photo only while it is over the frame', () => {
    const button = fakeElement({ dataset: { reveal: 'See inside', back: 'See front' } });
    const root = fakeElement({ querySelector: () => button });
    frame(root);
    root.on.pointerenter({ pointerType: 'touch' });
    assert.equal(root.classes.has('is-revealed'), false);
    root.on.pointerenter({ pointerType: 'mouse', clientX: 150, clientY: 100 });
    assert.equal(root.classes.has('is-revealed'), true);
    assert.equal(root.css['--x'], '25%');
    root.on.pointerleave({ pointerType: 'mouse' });
    assert.equal(root.classes.has('is-revealed'), false);
  });

  test('the button keeps the second photo until it is pressed again', () => {
    const button = fakeElement({ dataset: { reveal: 'See inside', back: 'See front' } });
    const root = fakeElement({ querySelector: () => button });
    frame(root);
    button.on.click({ detail: 0, clientX: 0, clientY: 0 }); // keyboard
    assert.equal(root.css['--x'], '50%');
    assert.equal(button.textContent, 'See front');
    assert.equal(button.attributes['aria-pressed'], true);
    root.on.pointerleave({ pointerType: 'mouse' });
    assert.equal(root.classes.has('is-revealed'), true);
    button.on.click({ detail: 1, clientX: 150, clientY: 100 });
    assert.equal(root.classes.has('is-revealed'), false);
    assert.equal(button.textContent, 'See inside');
  });

  test('a product card fetches its second photo once; touch fetches nothing', async () => {
    const make = (slug) => {
      const added = [];
      const holder = fakeElement({
        getAttribute: () => `/product/${slug}`,
        querySelector: () => added[0] || null,
        append: (image) => added.push(image),
        ownerDocument: { createElement: () => fakeElement() },
      });
      const card = { querySelector: () => holder, contains: () => false };
      return { card, added };
    };
    const asked = [];
    const root = fakeElement();
    cards(root, async (slug) => (asked.push(slug), slug === 'ajwad' ? '/images/close.jpg' : undefined));
    const over = (card, pointerType = 'mouse') => root.on.pointerover({ pointerType, target: { closest: () => card }, clientX: 150, clientY: 100 });

    const ajwad = make('ajwad');
    const plain = make('panadol');
    await over(ajwad.card, 'touch');
    assert.deepEqual(asked, []);
    await over(ajwad.card);
    await over(ajwad.card);
    await over(plain.card);
    assert.deepEqual(asked, ['ajwad', 'panadol']);
    assert.equal(ajwad.added.length, 1);
    assert.equal(ajwad.added[0].src, '/images/close.jpg');
    assert.equal(plain.added.length, 0);
  });

  test('the second photo stays inside the photo, not over the whole card', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'store.css'), 'utf8');
    assert.match(css, /\.product-photo \{ position: relative;/);
  });
});

describe('sliding tabs', () => {
  const context = { window: {} };
  vm.createContext(context);
  for (const file of ['common.js', 'pills.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8'), context);
  }
  const { html, nextIndex, start } = context.window.BPPills;

  test('the first tab starts chosen and names are safe', () => {
    const markup = html([{ id: 'a', label: 'One' }, { id: 'b', label: '<b>Two</b>' }], 'Choose');
    assert.match(markup, /data-id="a" aria-selected="true" tabindex="0"/);
    assert.match(markup, /data-id="b" aria-selected="false" tabindex="-1"/);
    assert.doesNotMatch(markup, /<b>Two/);
  });

  test('arrow keys go round the tabs; other keys are left alone', () => {
    assert.equal(nextIndex(2, 'ArrowRight', 3), 0);
    assert.equal(nextIndex(0, 'ArrowLeft', 3), 2);
    assert.equal(nextIndex(1, 'End', 3), 2);
    assert.equal(nextIndex(1, 'Home', 3), 0);
    assert.equal(nextIndex(1, 'Tab', 3), null);
  });

  test('a click moves the pill and reports the choice once', () => {
    const tabs = ['a', 'b'].map((id, i) => {
      const tab = { dataset: { id }, offsetWidth: 80, offsetLeft: 5 + i * 82, selected: String(i === 0) };
      tab.getAttribute = () => tab.selected;
      tab.setAttribute = (name, value) => (tab.selected = String(value));
      tab.closest = () => tab;
      tab.focus = () => {};
      return tab;
    });
    const mark = { style: {} };
    const on = {};
    const picked = [];
    start({ querySelectorAll: () => tabs, querySelector: () => mark, addEventListener: (type, handler) => (on[type] = handler) }, (id) => picked.push(id));
    assert.equal(mark.style.transform, 'translateX(5px)');
    on.click({ target: tabs[1] });
    on.click({ target: tabs[1] });
    assert.deepEqual(picked, ['b']);
    assert.equal(mark.style.transform, 'translateX(87px)');
    on.keydown({ target: tabs[1], key: 'ArrowRight', preventDefault() {} });
    assert.deepEqual(picked, ['b', 'a']);
  });
});

describe('product page', () => {
  const load = () => {
    const events = {};
    const header = { offsetHeight: 130 };
    const window = {
      addEventListener: (type, handler) => (events[type] = handler),
      removeEventListener: (type) => delete events[type],
      getComputedStyle: () => ({ position: 'sticky' }),
    };
    const context = { window, document: { querySelector: () => header } };
    vm.createContext(context);
    for (const file of ['common.js', 'ui.js', 'gallery.js', 'pills.js', 'product.js']) {
      vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8'), context);
    }
    return { window, events, BPProduct: window.BPProduct };
  };
  const { BPProduct } = load();
  const settings = { delivery_areas: [{ name: 'Attock City', fee: 150 }, { name: 'Villages', fee: 300 }], free_delivery_over: 3000 };
  const item = (extra = {}) => ({
    id: 7, slug: 'ajwad', name: 'Lattafa Ajwad', brand: 'Lattafa', unit: '60 ml', description: 'A perfume.', price: 5200, old_price: 0,
    stock: 10, image: '/images/a.jpg', photos: [], rx: 0, category: 'branded-perfumes', category_name: 'Branded Perfumes', ...extra,
  });
  const page = (extra) => BPProduct.html(item(extra), { settings, whatsapp: (text) => `https://wa.me/1?text=${encodeURIComponent(text)}` });

  test('it offers to add, to buy now and to ask on WhatsApp', () => {
    const markup = page();
    assert.match(markup, /Rs 5,200/);
    assert.match(markup, /data-add="7"/);
    assert.match(markup, /data-buy="7"/);
    assert.match(markup, /Ask on WhatsApp/);
    assert.match(markup, /class="buybar"/);
    assert.equal(markup.match(/role="tab"/g).length, 3);
    assert.match(markup, /Villages<\/dt><dd>Rs 300/);
  });

  test('a sold out product cannot be bought', () => {
    const markup = page({ stock: 0 });
    assert.match(markup, /Out of stock/);
    assert.doesNotMatch(markup, /data-add|data-buy|buybar/);
    assert.match(markup, /Ask on WhatsApp/);
  });

  test('a sale says how much is saved; a prescription item says so', () => {
    assert.match(page({ old_price: 6000 }), /You save Rs 800/);
    assert.doesNotMatch(page(), /You save/);
    const medicine = page({ rx: 1, category: 'medicines' });
    assert.match(medicine, /Pharmacist checks/);
    assert.match(medicine, /<li class="rx">Prescription<\/li>/);
    assert.match(page(), /We call you/);
  });

  test('details the shop has not filled in are left out', () => {
    const markup = page({ brand: '', unit: '' });
    assert.doesNotMatch(markup, /<dt>Brand|<dt>Pack or size/);
    assert.match(markup, /<dt>Department/);
  });

  test('return rules follow the shop rules for each kind of product', () => {
    const rules = (category) => BPProduct.returnRules(category).join(' ');
    assert.match(rules('medicines'), /cannot be returned/);
    assert.doesNotMatch(rules('medicines'), /exchange it within 3 days/);
    assert.match(rules('branded-perfumes'), /within 3 days/);
    assert.match(rules('watches'), /warranty/);
    const written = fs.readFileSync(path.join(__dirname, '..', 'RULES-AND-REGULATIONS.md'), 'utf8');
    assert.match(written, /within 24 hours/);
    assert.match(written, /Exchange within 3 days/);
  });

  test('text from the admin panel cannot break the page', () => {
    const markup = page({ name: '"><script>x</script>', description: '<img onerror=y>', brand: '<b>z</b>' });
    assert.doesNotMatch(markup, /<script>|<img onerror|<b>z/);
  });

  test('the quantity stays within stock and the bar appears after scrolling past', () => {
    const { window, events, BPProduct: fresh } = load();
    window.BPGallery.start = () => {};
    window.BPPills.start = () => {};
    const button = (dataset) => ({ dataset, addEventListener(type, handler) { this.click = handler; } });
    const buyers = [button({ count: '1', max: '3' }), button({ count: '1', max: '3' })];
    const [less, more] = [button({ change: '-1' }), button({ change: '1' })];
    const shown = { textContent: '1' };
    let bottom = 600;
    let isShown = false;
    const found = {
      '.buy-row': { getBoundingClientRect: () => ({ bottom }) },
      '#qty': shown,
      '.buybar': { classList: { toggle: (name, on) => (isShown = on) } },
      '.detail-rating': button({}),
    };
    const tidy = fresh.start({
      querySelector: (selector) => found[selector] || {},
      querySelectorAll: (selector) => ({ '[data-count]': buyers, '[data-change]': [less, more] })[selector] || [],
    });

    for (let i = 0; i < 5; i++) more.click();
    assert.equal(shown.textContent, 3);
    assert.deepEqual(buyers.map((b) => b.dataset.count), [3, 3]);
    for (let i = 0; i < 5; i++) less.click();
    assert.equal(shown.textContent, 1);

    assert.equal(isShown, false);
    bottom = 90; // hidden under the header
    events.scroll();
    assert.equal(isShown, true);
    tidy();
    assert.equal(events.scroll, undefined);
  });

  test('the store loads the new parts before it needs them', () => {
    const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    for (const file of ['departments', 'showcase', 'reveal', 'pills', 'product', 'reviews', 'arc']) {
      const at = page.indexOf(`/js/${file}.js`);
      assert.ok(at > 0 && at < page.indexOf('/js/store.js'), file);
    }
  });
});

describe('curved perfume gallery', () => {
  const context = { window: {} };
  vm.createContext(context);
  for (const file of ['common.js', 'ui.js', 'arc.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8'), context);
  }
  const { BPArc } = context.window;
  const count = (markup, pattern) => (markup.match(pattern) || []).length;
  const product = (n, extra = {}) => ({ id: n, slug: `item-${n}`, name: `Item ${n}`, brand: 'Brand', price: 1000 * n, stock: 5, image: `/images/${n}.jpg`, ...extra });
  const shape = BPArc.geometry(1300, 232);

  test('the front card is nearest and drawn on top, the others fall away evenly', () => {
    const [front, left, right, far] = [0, -2, 2, 4].map((n) => BPArc.place(n, shape, 232));
    assert.equal(front.x, 0);
    assert.equal(front.turn, 0);
    assert.ok(front.z > right.z && right.z > far.z);
    assert.ok(front.order > right.order && right.order > far.order);
    assert.ok(Math.abs(left.x + right.x) < 1e-9 && Math.abs(left.turn + right.turn) < 1e-9);
    assert.ok(right.x > 0 && right.turn > 0);
  });

  test('the ring holds every perfume equally often and goes round the short way', () => {
    assert.equal(BPArc.ringSize(14, 20), 28);
    assert.equal(BPArc.ringSize(3, 20), 21);
    assert.equal(BPArc.ringSize(0, 20), 0);
    assert.equal(BPArc.stepsFromFront(27, 0, 28), -1);
    assert.equal(BPArc.stepsFromFront(0, 27, 28), 1);
    assert.equal(BPArc.stepsFromFront(5, 61, 28), 0);
  });

  test('each perfume is read out and tabbed to once, and there are arrows and a pause button', () => {
    const markup = BPArc.html([1, 2, 3].map((n) => product(n)));
    assert.equal(count(markup, /class="arc-card"/g), 21);
    assert.equal(count(markup, /aria-hidden="true" tabindex="-1"/g), 18);
    assert.equal(count(markup, /data-turn=/g), 2);
    assert.match(markup, /class="arc-pause" aria-pressed="false"/);
    assert.match(markup, /href="\/product\/item-3"/);
    assert.equal(BPArc.html([]), '');
  });

  test('the front perfume shows its price with add and view, and a sold out one cannot be added', () => {
    const markup = BPArc.info(product(4));
    assert.match(markup, /Rs 4,000/);
    assert.match(markup, /data-add="4" data-max="5"/);
    assert.match(markup, /href="\/product\/item-4"/);
    assert.doesNotMatch(BPArc.info(product(4, { stock: 0 })), /data-add/);
    assert.doesNotMatch(BPArc.info(product(4, { name: '<img onerror=x>' })), /<img/);
  });

  // Just enough of a page for start() to run, with frames advanced by hand
  function gallery() {
    const listeners = {};
    const listen = (where) => (type, handler) => (listeners[`${where}:${type}`] ||= []).push(handler);
    const fire = (where, type, event = {}) => (listeners[`${where}:${type}`] || []).forEach((handler) => handler(event));
    const cards = Array.from({ length: 28 }, (_, i) => ({ offsetWidth: 210, style: {}, dataset: { index: String(i) } }));
    const panel = { innerHTML: '', contains: () => false };
    const bar = { addEventListener: listen('bar') };
    const stage = { offsetWidth: 1240, addEventListener: listen('stage'), setPointerCapture() {} };
    const root = {
      isConnected: true,
      contains: () => false,
      addEventListener: listen('root'),
      querySelector: (selector) => ({ '.arc-stage': stage, '.arc-info': panel, '.arc-bar': bar })[selector],
      querySelectorAll: () => cards,
    };
    let frames = [];
    let now = 0;
    Object.assign(context.window, {
      matchMedia: () => ({ matches: true }), // animation effects switched off on the computer
      requestAnimationFrame: (callback) => frames.push(callback),
      cancelAnimationFrame: () => (frames = []),
      addEventListener() {},
      removeEventListener() {},
    });
    context.document = { activeElement: null };
    context.performance = { now: () => now };
    const stop = BPArc.start(root, Array.from({ length: 14 }, (_, i) => product(i + 1)));
    const wait = (seconds) => {
      for (let i = 0; i < seconds * 50; i++) {
        const due = frames;
        frames = [];
        now += 20;
        due.forEach((callback) => callback(now));
      }
    };
    const click = (selector, element) => fire('root', 'click', { target: { closest: (s) => (s === selector ? element : null) } });
    const focus = (index, byKeyboard) => {
      const card = { dataset: { index: String(index) }, matches: () => byKeyboard };
      fire('stage', 'focusin', { target: { closest: () => card } });
    };
    const front = () => Number(/<h3>Item (\d+)<\/h3>/.exec(panel.innerHTML)[1]);
    return { fire, wait, click, focus, front, stop, waiting: () => frames.length };
  }

  test('it turns by itself, a new perfume about every four and a half seconds', () => {
    const page = gallery();
    assert.equal(page.front(), 1);
    page.wait(4.5);
    assert.equal(page.front(), 2);
    page.wait(9);
    assert.equal(page.front(), 4);
  });

  test('it rests while the mouse is on the name and buttons, then goes on', () => {
    const page = gallery();
    page.fire('bar', 'pointerenter', { pointerType: 'mouse' });
    page.wait(12);
    assert.equal(page.front(), 1);
    page.fire('bar', 'pointerleave');
    page.wait(12);
    assert.ok(page.front() > 1);
  });

  test('after an arrow is pressed it goes on turning', () => {
    const page = gallery();
    page.click('[data-turn]', { dataset: { turn: '1' } });
    page.wait(1);
    const chosen = page.front();
    page.wait(9);
    assert.ok(page.front() > chosen);
  });

  test('the pause button stops it and starts it again', () => {
    const page = gallery();
    const button = { innerHTML: '', setAttribute(name, value) { this[name] = value; } };
    page.click('.arc-pause', button);
    page.wait(20);
    assert.equal(page.front(), 1);
    assert.equal(button['aria-pressed'], true);
    assert.match(button.innerHTML, />Play</);
    page.click('.arc-pause', button);
    page.wait(9);
    assert.ok(page.front() > 1);
    assert.match(button.innerHTML, />Pause</);
  });

  test('a drag that starts on a card stays where it was left', () => {
    const page = gallery();
    page.fire('stage', 'pointerdown', { button: 0, pointerId: 1, clientX: 700 });
    page.focus(1, false); // browsers focus a pressed link
    page.fire('stage', 'pointermove', { pointerId: 1, clientX: 236 }); // two cards to the left
    page.fire('stage', 'pointerup', { pointerId: 1 });
    page.wait(3);
    assert.ok(page.front() > 2);
  });

  test('tabbing to a card brings it to the front', () => {
    const page = gallery();
    page.focus(5, true);
    page.wait(0.5);
    assert.equal(page.front(), 6);
  });

  test('leaving the page stops the turning', () => {
    const page = gallery();
    assert.ok(page.waiting() > 0);
    page.stop();
    assert.equal(page.waiting(), 0);
  });

  test('the home page shows it for the perfumes and switches it off on the way out', () => {
    const script = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'store.js'), 'utf8');
    assert.match(script, /window\.BPArc\.html\(perfumes\)/);
    assert.match(script, /window\.BPArc\.start\(main\.querySelector\('\.arc'\), perfumes\)/);
    assert.match(script, /return stopArc;/);
  });
});

describe('store building blocks', () => {
  const context = { window: {} };
  vm.createContext(context);
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8');
  for (const file of ['js/common.js', 'js/ui.js']) vm.runInContext(read(file), context);
  const { icon, discount, freeDelivery, productCard } = context.window.BPUI;

  const product = {
    id: 7, slug: 'oud-oil', name: 'Oud Oil', brand: 'Lattafa', category_name: 'Perfumes',
    unit: '100 ml', price: 800, old_price: null, stock: 4, image: '/images/products/oud.jpg', rx: 0,
  };

  test('every icon the store asks for exists', () => {
    const asked = [
      ...read('js/store.js').matchAll(/icon\('([a-z]+)'\)/g),
      ...read('js/ui.js').matchAll(/icon\('([a-z]+)'\)/g),
      ...read('index.html').matchAll(/data-icon="([a-z]+)"/g),
    ].map((match) => match[1]);
    assert.ok(asked.length > 10);
    for (const name of asked) assert.notEqual(icon(name), icon('no-such-icon'), `icon "${name}" is missing`);
  });

  test('icons are hidden from screen readers', () => {
    assert.match(icon('bag'), /^<svg class="icon"[^>]*aria-hidden="true"/);
  });

  test('the discount is a whole percent, and only for a real saving', () => {
    assert.equal(discount({ price: 750, old_price: 1000 }), 25);
    assert.equal(discount({ price: 1000, old_price: null }), 0);
    assert.equal(discount({ price: 1000, old_price: 900 }), 0);
    assert.equal(discount({ price: 1000, old_price: 1000 }), 0);
  });

  test('the free delivery bar counts what is still needed', () => {
    assert.deepEqual({ ...freeDelivery(1000, 3000) }, { left: 2000, percent: 33 });
    assert.deepEqual({ ...freeDelivery(3000, 3000) }, { left: 0, percent: 100 });
    assert.deepEqual({ ...freeDelivery(5600, 3000) }, { left: 0, percent: 100 });
    assert.equal(freeDelivery(5600, 0), null);
  });

  test('a product card shows the price and an add button', () => {
    const card = productCard(product);
    assert.match(card, /href="\/product\/oud-oil"/);
    assert.match(card, /Rs 800/);
    assert.match(card, /data-add="7" data-max="4"/);
    assert.match(card, /aria-label="Add Oud Oil to cart"/);
    assert.doesNotMatch(card, /% off|Prescription|Out of stock/);
  });

  test('a sale shows the yellow sticker and the old price', () => {
    const card = productCard({ ...product, old_price: 1000 });
    assert.match(card, /20% off/);
    assert.match(card, /<s>Rs 1,000<\/s>/);
  });

  test('a sold out product cannot be added to the cart', () => {
    const card = productCard({ ...product, stock: 0 });
    assert.match(card, /Out of stock/);
    assert.doesNotMatch(card, /data-add/);
  });

  test('prescription medicines are marked', () => {
    assert.match(productCard({ ...product, rx: 1 }), /class="rx">Prescription/);
  });

  test('text typed in the admin panel cannot break the page', () => {
    const card = productCard({ ...product, name: '<img onerror=x>', brand: '"><script>', unit: '<b>' });
    assert.doesNotMatch(card, /<img onerror|<script>|<b>/);
    assert.match(card, /&lt;img onerror=x&gt;/);
  });
});

describe('category menu', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8');

  /** A very small stand-in for a page element: enough to run the menu without a browser. */
  const fakeElement = (extra = {}) => {
    const classes = new Set();
    const listeners = {};
    const element = {
      dataset: {}, attributes: {}, children: [], hidden: false, inert: false, offsetWidth: 780, offsetHeight: 370, focused: false,
      style: { setProperty() {}, removeProperty() {} },
      classList: {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
        toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
        contains: (name) => classes.has(name),
      },
      setAttribute(name, value) { element.attributes[name] = value; },
      getAttribute: (name) => element.attributes[name],
      removeAttribute() {},
      addEventListener(type, handler) { (listeners[type] ||= []).push(handler); },
      fire(type, event = {}) { for (const handler of listeners[type] || []) handler(event); },
      getBoundingClientRect: () => ({ left: 0, right: 1000, top: 0, bottom: 52, width: 100, height: 40 }),
      append(child) { element.children.push(child); },
      focus() { element.focused = true; },
      querySelector: () => null,
      ...extra,
    };
    return element;
  };

  const categories = [
    { slug: 'medicines', name: 'Medicines', urdu: 'دوائیں', image: '/images/products/a.jpg', count: 7 },
    { slug: 'wallets', name: 'Wallets', urdu: '', image: '/images/products/b.jpg', count: 1 },
  ];
  const product = (n, extra = {}) => ({ slug: `item-${n}`, name: `Item ${n}`, brand: 'Brand', price: 100 * n, old_price: null, stock: 5, image: `/images/products/${n}.jpg`, ...extra });

  const setup = ({ onPhone = false } = {}) => {
    const body = fakeElement();
    const pageWidth = fakeElement();
    const outside = {};
    const link = fakeElement({ dataset: { slug: 'medicines' } });
    const button = fakeElement();
    const clip = fakeElement();
    const card = fakeElement({ firstElementChild: clip });
    const panel = fakeElement({ hidden: true });
    Object.defineProperty(panel, 'innerHTML', { set() { panel.firstElementChild = card; } });
    const bar = fakeElement({ querySelector: () => pageWidth, contains: (target) => target !== outside });
    const links = fakeElement({ querySelectorAll: () => [link] });
    const document = fakeElement({ activeElement: link, createElement: () => fakeElement({ querySelector: () => body }) });
    const window = {
      innerHeight: 900,
      addEventListener() {},
      matchMedia: (query) => ({ matches: query.includes('max-width') ? onPhone : !onPhone }),
    };
    const context = { window, document, setTimeout, clearTimeout };
    vm.createContext(context);
    for (const file of ['js/common.js', 'js/ui.js', 'js/megamenu.js']) vm.runInContext(read(file), context);
    const loaded = [];
    const menu = window.BPMenu.start({
      bar, button, links, panel, categories,
      loadProducts: async (slug) => { loaded.push(slug); return [product(1), product(2)]; },
      help: { whatsapp: 'https://wa.me/923153333040', phone: '0315-3333040' },
    });
    return { menu, panel, button, link, body, document, outside, loaded, BPMenu: window.BPMenu };
  };

  const { BPMenu } = setup();
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  test('the card sits under its button and stays inside the page', () => {
    const bounds = { left: 0, right: 1000 };
    assert.deepEqual({ ...BPMenu.place({ left: 500, width: 100 }, { width: 300, height: 100 }, bounds) }, { left: 400, caret: 150 });
    assert.equal(BPMenu.place({ left: 10, width: 80 }, { width: 300, height: 100 }, bounds).left, 0);
    assert.equal(BPMenu.place({ left: 920, width: 80 }, { width: 300, height: 100 }, bounds).left, 700);
    assert.equal(BPMenu.place({ left: 0, width: 10 }, { width: 300, height: 100 }, bounds).caret, 28);
    assert.equal(BPMenu.place({ left: 400, width: 100 }, { width: 1000, height: 100 }, bounds).left, 0);
  });

  test('a category panel shows at most four products with name and price', () => {
    const html = BPMenu.categoryPane(categories[0], [1, 2, 3, 4, 5, 6].map((n) => product(n)));
    assert.equal(html.match(/<li><a href="\/product\//g).length, 4);
    assert.match(html, /Item 1/);
    assert.match(html, /Rs 100/);
    assert.match(html, /See all 7 products/);
    assert.match(html, /href="\/shop\?category=medicines"/);
    assert.match(html, /lang="ur"[^>]*>دوائیں/);
    assert.doesNotMatch(html, /Item 5/);
  });

  test('a sale shows the old price and a sold out product says so', () => {
    const html = BPMenu.categoryPane(categories[0], [product(1, { old_price: 150 }), product(2, { stock: 0 })]);
    assert.match(html, /<s>Rs 150<\/s>/);
    assert.match(html, /Out of stock/);
  });

  test('while products load, grey placeholders keep the card the same size', () => {
    const html = BPMenu.categoryPane(categories[0], null);
    assert.equal(html.match(/<li>/g).length, 4);
    assert.match(html, /menu-skel/);
    assert.match(html, /See all 7 products/);
  });

  test('an empty or failed category still offers a way forward', () => {
    assert.match(BPMenu.categoryPane(categories[1], []), /No products are listed here yet/);
    assert.match(BPMenu.categoryPane(categories[1], [], true), /could not load/);
    assert.match(BPMenu.categoryPane(categories[1], []), /See all 1 product</);
  });

  test('text from the admin panel cannot break the menu', () => {
    const html = BPMenu.categoryPane({ ...categories[0], name: '<b>x</b>' }, [product(1, { name: '<img onerror=x>', brand: '"><script>' })]);
    assert.doesNotMatch(html, /<img onerror|<script>|<b>x/);
    assert.match(html, /&lt;img onerror=x&gt;/);
  });

  test('"All categories" lists every department and the three ways to get help', () => {
    const html = BPMenu.allPane(categories, { whatsapp: 'https://wa.me/923153333040?text=a&b', phone: '0315-3333040' });
    assert.equal(html.match(/href="\/shop\?category=/g).length, 2);
    assert.match(html, /1 product</);
    assert.match(html, /href="\/prescription"/);
    assert.match(html, /href="\/track"/);
    assert.match(html, /wa\.me\/923153333040\?text=a&amp;b" target="_blank" rel="noopener"/);
  });

  test('opening a category shows its panel, loads its products once, and closing hides it', async () => {
    const { menu, panel, button, link, body, loaded } = setup();
    menu.open('medicines', link);
    assert.equal(menu.isOpen(), true);
    assert.equal(panel.hidden, false);
    assert.equal(panel.classList.contains('is-open'), true);
    assert.equal(link.classList.contains('is-open'), true);
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    await wait(5);
    assert.match(body.innerHTML, /Item 1/);
    menu.open('medicines', link);
    await wait(5);
    assert.deepEqual(loaded, ['medicines']);
    menu.close();
    assert.equal(panel.classList.contains('is-open'), false);
    assert.equal(link.classList.contains('is-open'), false);
    await wait(250);
    assert.equal(panel.hidden, true);
  });

  test('"All categories" tells screen readers it is open', () => {
    const { menu, button } = setup();
    menu.open('all', button);
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    menu.close();
    assert.equal(button.getAttribute('aria-expanded'), 'false');
  });

  test('Escape and a click elsewhere close it, and Escape returns to the link', () => {
    const first = setup();
    first.menu.open('medicines', first.link);
    first.document.fire('keydown', { key: 'Escape' });
    assert.equal(first.menu.isOpen(), false);
    assert.equal(first.link.focused, true);

    const second = setup();
    second.menu.open('medicines', second.link);
    second.document.fire('click', { target: second.outside });
    assert.equal(second.menu.isOpen(), false);
  });

  test('a department that does not exist is ignored', () => {
    const { menu, link } = setup();
    menu.open('no-such-department', link);
    assert.equal(menu.isOpen(), false);
  });

  test('on a phone only "All categories" opens a panel', () => {
    const { menu, link, button } = setup({ onPhone: true });
    menu.open('medicines', link);
    assert.equal(menu.isOpen(), false);
    menu.open('all', button);
    assert.equal(menu.isOpen(), true);
  });

  test('the page loads the menu before the store and no longer has the old grid', () => {
    const page = read('index.html');
    assert.match(page, /<div class="mega" id="mega" hidden><\/div>/);
    assert.ok(page.indexOf('/js/ui.js') < page.indexOf('/js/megamenu.js'));
    assert.ok(page.indexOf('/js/megamenu.js') < page.indexOf('/js/store.js'));
    assert.doesNotMatch(read('js/store.js'), /mega-grid|showMenu/);
  });
});

describe('design files', () => {
  const folder = path.join(__dirname, '..', 'public');
  const read = (file) => fs.readFileSync(path.join(folder, file), 'utf8');

  test('every colour and font name that is used has been defined', () => {
    const css = ['css/base.css', 'css/store.css', 'css/admin.css'].map(read).join('\n');
    const defined = new Set([...css.matchAll(/(--[a-z-]+)\s*:/g)].map((match) => match[1]));
    for (const name of ['--caret', '--x', '--y', '--photo', '--tint']) defined.add(name); // set by megamenu.js, reveal.js, gallery.js and departments.js
    const missing = [...css.matchAll(/var\((--[a-z-]+)/g)].map((match) => match[1]).filter((name) => !defined.has(name));
    assert.deepEqual(missing, []);
  });

  test('every style and script file the two pages load is there', () => {
    for (const page of ['index.html', 'admin.html']) {
      const files = [...read(page).matchAll(/(?:src|href)="\/((?:js|css)\/[^"]+)"/g)].map((match) => match[1]);
      assert.ok(files.length >= 3, `${page} should load its styles and scripts`);
      for (const file of files) assert.ok(fs.existsSync(path.join(folder, file)), `${page} asks for ${file}`);
    }
  });
});

describe('page helpers', () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'common.js'), 'utf8'), { window });
  const { esc, money, date } = window.BP;

  test('text typed by people cannot become HTML', () => {
    assert.equal(esc('<img src=x onerror="a()">'), '&lt;img src=x onerror=&quot;a()&quot;&gt;');
    assert.equal(esc("Tom & Jerry's"), 'Tom &amp; Jerry&#39;s');
    assert.equal(esc(null), '');
    assert.equal(esc(0), '0');
  });

  test('prices are shown in rupees', () => {
    assert.equal(money(1998), 'Rs 1,998');
    assert.equal(money(0), 'Rs 0');
    assert.equal(money(undefined), 'Rs 0');
  });

  test('database times are shown as a readable date', () => {
    assert.match(date('2026-12-10 12:00:00'), /10 Dec.*\d{1,2}:00/);
  });
});

describe('customer reviews', () => {
  const load = (search = '') => {
    let frame;
    const stopped = [];
    const window = {
      location: { search },
      requestAnimationFrame: (step) => ((frame = step), 1),
      cancelAnimationFrame: () => stopped.push('frame'),
      sessionStorage: { getItem: () => JSON.stringify({ code: 'BP123456', phone: '03001234567' }) },
      ResizeObserver: class {
        constructor(done) { this.done = done; }
        observe() { this.done([{ contentRect: { width: 1100 } }]); }
        disconnect() { stopped.push('size'); }
      },
      IntersectionObserver: class {
        observe() {}
        disconnect() { stopped.push('view'); }
      },
    };
    const context = vm.createContext({ window, URLSearchParams });
    for (const file of ['common.js', 'ui.js', 'reviews.js']) {
      vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8'), context);
    }
    return { BPReviews: window.BPReviews, window, stopped, run: (now) => frame(now) };
  };
  const { BPReviews } = load();

  const review = (name, rating = 5, text = 'Very good scent.') => ({ id: 1, name, area: 'Attock City', rating, text, created_at: '2026-12-01 10:00:00' });
  const data = (list) => ({ count: list.length, average: 4.5, stars: [1, 1, 0, 0, 0], list });

  test('a product with no reviews invites the first one and shows no score', () => {
    const markup = BPReviews.html({ count: 0, average: 0, stars: [0, 0, 0, 0, 0], list: [] });
    assert.match(markup, /No reviews yet/);
    assert.match(markup, /Write the first review/);
    assert.match(markup, /id="review-form"[^>]*hidden/);
    assert.doesNotMatch(markup, /class="score"|data-face/);
  });

  test('reviews show the score, the spread of stars and who wrote them', () => {
    const markup = BPReviews.html(data([review('Ahmed K.'), review('Sana', 4)]));
    assert.match(markup, /<strong>4\.5<\/strong>/);
    assert.match(markup, /2 reviews from buyers/);
    assert.match(markup, /width:50%/);
    assert.equal(markup.match(/data-face=/g).length, 2);
    assert.match(markup, /Verified buyer/);
    assert.match(markup, />Pause</);
  });

  test('words typed by a customer cannot become HTML', () => {
    const markup = BPReviews.html(data([review('<img src=x>', 5, '<script>bad</script> words here')]));
    assert.doesNotMatch(markup, /<img src=x>|<script>/);
  });

  test('with no reviews the card still stacks on a phone', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'store.css'), 'utf8');
    assert.match(css, /\.is-empty \.rarc-avatar \{ position: absolute; left: -36px; top: -36px; \}/, 'circles sit on the curve');
    const phone = css.slice(css.indexOf('/* Customer reviews'));
    assert.match(phone.slice(phone.indexOf('@media (max-width: 800px)')), /\.rarc\.is-empty \{ flex-direction: column; \}/);
  });

  const online = { count: 0, average: 0, stars: [0, 0, 0, 0, 0], list: [], whatsapp: true };

  test('the online copy shows the section and asks for the review on WhatsApp', () => {
    const markup = BPReviews.html(online);
    assert.match(markup, /No reviews yet/);
    assert.match(markup, /Send review on WhatsApp/);
    assert.doesNotMatch(markup, /name="phone"/, 'no phone number is collected');
    assert.doesNotMatch(markup, /shows here after our staff/, 'it does not promise to publish');
    const message = BPReviews.reviewMessage({ name: 'Lattafa Ajwad' }, 4, 'Lasts all day long.', 'BP123456');
    assert.match(message, /My review of Lattafa Ajwad/);
    assert.match(message, /★★★★☆ \(4 out of 5\)/);
    assert.match(message, /Order number: BP123456/);
    assert.doesNotMatch(BPReviews.reviewMessage({ name: 'X' }, 5, 'Very nice item.', ''), /Order number/);
  });

  test('sending on the online copy opens WhatsApp only when stars and words are given', async () => {
    const opened = [];
    const page = load();
    page.window.open = (url) => opened.push(url);
    const el = section([]);
    page.BPReviews.start(el.root, { slug: 'x', name: 'Lattafa Ajwad' }, online, (text) => 'wa:' + text);
    const send = () => el.form.on.submit({ preventDefault() {} });

    el.stars[4].radio.on.change();
    el.fields.text.value = 'short';
    await send();
    assert.match(el.error.textContent, /at least 10/);
    assert.equal(opened.length, 0);

    el.fields.text.value = 'Lasts the whole day.';
    await send();
    assert.equal(opened.length, 1);
    assert.match(opened[0], /^wa:My review of Lattafa Ajwad/);
  });

  test('nothing is shown when the store server does not send reviews', () => {
    assert.equal(BPReviews.html(undefined), '');
    assert.equal(BPReviews.start(null, { slug: 'x' }), null);
  });

  test('stars fill to the nearest half and initials come from the name', () => {
    assert.match(BPReviews.stars(4.5), /width:90%/);
    assert.match(BPReviews.stars(4.2), /width:80%/);
    assert.match(BPReviews.stars(0), /width:0%/);
    assert.equal(BPReviews.initials('Ahmed K.'), 'AK');
    assert.equal(BPReviews.initials('Sana'), 'S');
    assert.equal(BPReviews.initials(''), '?');
  });

  test('five or more reviews make a loop; fewer stay in a straight run', () => {
    assert.equal(BPReviews.offset(0, 5, 6), 1);
    assert.equal(BPReviews.offset(5, 0, 6), -1);
    assert.equal(BPReviews.offset(0, 2, 3), -2);
  });

  test('the active reviewer is largest, and far ones fade out', () => {
    const [here, next, far] = [0, 1, 3].map((off) => BPReviews.place(off, false));
    assert.equal(here.scale, 1);
    assert.ok(next.scale < here.scale && next.x < here.x && next.y > 0);
    assert.equal(far.opacity, 0);
    assert.equal(BPReviews.place(2, true).opacity, 0, 'a phone shows only the neighbours');
    assert.ok(BPReviews.readingTime('word '.repeat(60)) > BPReviews.readingTime('short one'));
  });

  test('the public name keeps the first name and an initial', () => {
    const { publicName } = require('../lib/reviews');
    assert.equal(publicName('Ahmed Raza Khan'), 'Ahmed K.');
    assert.equal(publicName('  Sana  '), 'Sana');
    assert.equal(publicName('Syed Ali Raza'), 'Syed Ali R.');
    assert.equal(publicName('Muhammad Hanif'), 'Muhammad Hanif');
  });

  /** A page with just enough of the section for the curve and the form to run. */
  function section(list) {
    const listeners = (node) => Object.assign(node, { on: {}, addEventListener(type, handler) { this.on[type] = handler; } });
    const classes = () => ({ set: new Set(), toggle(name, on) { on ? this.set.add(name) : this.set.delete(name); }, add(name) { this.set.add(name); } });
    const faces = list.map(() => {
      const circle = { style: {} };
      return { classList: classes(), style: { setProperty() {} }, querySelector: () => circle };
    });
    const by = { name: '' };
    const quote = {
      set innerHTML(html) { by.name = /<strong>([^<]*)<\/strong>/.exec(html)[1]; },
      querySelectorAll: () => [],
      setAttribute() {},
    };
    const pause = { setAttribute() {}, innerHTML: '' };
    const arc = listeners({
      classList: classes(),
      querySelectorAll: () => faces,
      querySelector: (selector) => (selector === '.rarc-quote' ? quote : pause),
    });
    const fields = { code: { value: '' }, phone: { value: '' }, text: { value: '' } };
    const word = { textContent: '' };
    const stars = Array.from({ length: 5 }, () => {
      const radio = listeners({});
      return listeners({ classList: classes(), radio, querySelector: () => radio });
    });
    const error = { textContent: '' };
    const starBox = listeners({});
    const form = listeners({
      hidden: true,
      elements: { namedItem: (name) => fields[name] },
      scrollIntoView() {},
      querySelectorAll: () => stars,
      querySelector: (selector) => ({ '.form-error': error, '.review-word': word, '.star-input': starBox })[selector] || {},
    });
    const write = listeners({});
    const root = {
      querySelector: (selector) => ({ '.review-form': form, '.review-sent': { hidden: true }, '.rarc:not(.is-empty)': list.length ? arc : null })[selector],
      querySelectorAll: () => [write],
    };
    return { root, arc, form, write, fields, word, stars, error, by };
  }

  const click = (arc, found) => arc.on.click({ target: { closest: (selector) => found[selector] || null } });
  const runFor = (page, seconds, from = 0) => {
    for (let i = 1; i <= seconds * 5; i++) page.run(from + i * 200);
    return from + seconds * 5 * 200;
  };

  test('reviews move on by themselves, stop on Pause or under the mouse, and tidy up', () => {
    const list = [review('One'), review('Two'), review('Three')];
    const page = load();
    const el = section(list);
    const stop = page.BPReviews.start(el.root, { slug: 'x' }, data(list));
    let now = runFor(page, 3);
    assert.equal(el.by.name, '', 'still reading the first');
    now = runFor(page, 5, now);
    assert.equal(el.by.name, 'Two');

    click(el.arc, { '.rarc-pause': {} });
    now = runFor(page, 20, now);
    assert.equal(el.by.name, 'Two');
    click(el.arc, { '.rarc-pause': {} });

    el.arc.on.pointerenter({ pointerType: 'mouse' });
    now = runFor(page, 20, now);
    assert.equal(el.by.name, 'Two');
    el.arc.on.pointerleave();
    runFor(page, 8, now);
    assert.equal(el.by.name, 'Three');

    click(el.arc, { '[data-step]': { dataset: { step: '1' } } });
    assert.equal(el.by.name, 'One', 'after the last comes the first');
    click(el.arc, { '[data-face]': { dataset: { face: '1' } } });
    assert.equal(el.by.name, 'Two');

    stop();
    assert.deepEqual([...page.stopped].sort(), ['frame', 'size', 'view']);
  });

  test('the form opens filled in from order tracking, and asks for stars first', async () => {
    const page = load('?review=1');
    const el = section([]);
    assert.equal(page.BPReviews.start(el.root, { slug: 'x' }, data([])), null);
    assert.equal(el.form.hidden, false);
    assert.equal(el.fields.code.value, 'BP123456');
    assert.equal(el.fields.phone.value, '03001234567');

    await el.form.on.submit({ preventDefault() {} });
    assert.match(el.error.textContent, /star rating/);
    el.stars[3].radio.on.change();
    assert.equal(el.word.textContent, 'Very good');
    assert.equal(el.stars.filter((label) => label.classList.set.has('is-lit')).length, 4);
  });
});
