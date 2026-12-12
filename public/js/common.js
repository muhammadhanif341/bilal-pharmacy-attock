'use strict';
/* Helpers shared by the store and the admin panel. */
window.BP = (() => {
  const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  /** Makes text safe to place inside HTML. Use it on every value that came from a person. */
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]);

  const money = (n) => 'Rs ' + Number(n || 0).toLocaleString('en-PK');

  /** Database times are UTC; show them in the viewer's own time. */
  const date = (value) =>
    new Date(value.replace(' ', 'T') + 'Z').toLocaleString('en-GB', {
      day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
    });

  async function api(url, { method = 'GET', body } = {}) {
    const init = { method, headers: {} };
    if (method !== 'GET') {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body || {});
    }
    let response;
    try {
      response = await fetch(url, init);
    } catch {
      throw new Error('Could not reach the store. Check your internet and try again.');
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.error || 'Something went wrong. Try again.');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  /** Shrinks a photo from a phone camera before upload. */
  async function readImage(file) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error('This file is not a photo we can open. Use a JPG or PNG.');
    }
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  }

  let toastTimer;
  function toast(message, isError = false) {
    const box = document.getElementById('toast');
    box.textContent = message;
    box.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (box.className = 'toast'), 3500);
  }

  return { esc, money, date, api, readImage, toast };
})();
