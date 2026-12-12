'use strict';
/*
 * Tabs with a dark pill that slides under the chosen one.
 *
 * A plain JavaScript rebuild of the free "Floating Pill Nav" Framer component
 * (https://www.framer.com/marketplace/components/floating-pill-nav/).
 */
(() => {
  /** `items` are { id, label }. The first one is chosen. `name` is read out by screen readers. */
  function html(items, name) {
    const { esc } = window.BP;
    return `<div class="pills" role="tablist" aria-label="${esc(name)}"><span class="pill-mark" aria-hidden="true"></span>${items
      .map(
        (item, i) =>
          `<button type="button" role="tab" data-id="${esc(item.id)}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${esc(item.label)}</button>`
      )
      .join('')}</div>`;
  }

  /** The tab an arrow, Home or End key moves to, going round at the ends. Null for any other key. */
  function nextIndex(index, key, total) {
    const moves = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: total - 1 };
    return key in moves ? (moves[key] + total) % total : null;
  }

  function start(root, onPick) {
    const tabs = [...root.querySelectorAll('[role="tab"]')];
    const mark = root.querySelector('.pill-mark');
    const place = () => {
      const chosen = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
      mark.style.width = `${chosen.offsetWidth}px`;
      mark.style.transform = `translateX(${chosen.offsetLeft}px)`;
    };
    function pick(tab) {
      if (tab.getAttribute('aria-selected') === 'true') return;
      for (const other of tabs) {
        other.setAttribute('aria-selected', other === tab);
        other.tabIndex = other === tab ? 0 : -1;
      }
      place();
      onPick(tab.dataset.id);
    }
    root.addEventListener('click', (event) => {
      const tab = event.target.closest('[role="tab"]');
      if (tab) pick(tab);
    });
    root.addEventListener('keydown', (event) => {
      const next = nextIndex(tabs.indexOf(event.target), event.key, tabs.length);
      if (next === null) return;
      event.preventDefault();
      tabs[next].focus();
      pick(tabs[next]);
    });
    place();
    // The tabs change width when the web font arrives or the window is resized
    if (window.ResizeObserver) new window.ResizeObserver(place).observe(root);
  }

  window.BPPills = { html, nextIndex, start };
})();
