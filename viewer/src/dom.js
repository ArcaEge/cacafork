// Small helpers for making the viewer's markup. Icons are always fixed markup
// from icons.js (or the page's own set), never file data.

export function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

// page's own buttons show theirs.
export function decorate(node, icon, key = '') {
    if (!node || node.querySelector('.cad-label')) return node;
    const words = node.textContent.trim();
    node.textContent = '';
    if (icon) node.append(Object.assign(el('span', 'cad-icon'), { innerHTML: icon }));
    node.append(el('span', 'cad-label', words));
    if (key) {
        node.append(Object.assign(el('kbd', '', key), { ariaHidden: 'true' }));
        node.setAttribute('aria-keyshortcuts', key);
    }
    return node;
}
export const relabel = (node, words) => { (node.querySelector('.cad-label') || node).textContent = words; };

// Sets a line's text; one that ends in an ellipsis, or in one and how far it
// is, is work under way, so the line shows a spinner with it.
export function showText(node, text) {
    node.textContent = text || '';
    node.classList.toggle('is-busy', /…( \d+%)?$/.test(text || ''));
}
/**
 * The same, but where the two are drawn with the same pieces it only changes those, which
 * the stylesheet then animates.
 */
export function morph(node, icon) {
    const slot = node.querySelector('.cad-icon');
    const next = el('span');
    next.innerHTML = icon;
    const [now, then] = [slot, next].map((one) => [...one.querySelectorAll('*')]);
    if (now.length !== then.length || now.some((one, k) => one.getAttribute('d') !== then[k].getAttribute('d'))) { slot.innerHTML = icon; return; }
    now.forEach((one, k) => { for (const { name, value } of then[k].attributes) one.setAttribute(name, value); });
}
export const reicon = (node, icon) => { const slot = node.querySelector('.cad-icon'); if (slot) slot.innerHTML = icon; };

export function button(className, html, title) {
    const node = el('button', className);
    node.type = 'button';
    node.innerHTML = html;
    node.title = title;
    node.setAttribute('aria-label', title);
    return node;
}

/** How much of a view this wide to leave to the list at its side: none where little would be left. */
export function roomFor({ offsetWidth }, whole) {
    return offsetWidth && (offsetWidth < whole * 0.45 || whole - offsetWidth >= 360) ? offsetWidth + 8 : 0;
}
