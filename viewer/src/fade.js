// Fades the edges of a row that scrolls sideways, where there is more of it that
// way (.is-cut in viewer.css, which goes by these lengths). Gives what stops it.
export function fadeEdges(row, { ResizeObserver = globalThis.ResizeObserver } = {}) {
    const set = (name, length) => row.style.setProperty(name, `${length}px`);
    function update() {
        const room = row.scrollWidth - row.clientWidth;
        // (Zoomed pages scroll by parts of a pixel, and end a little short.)
        const before = room > 1 ? Math.max(0, Math.round(row.scrollLeft)) : 0;
        const after = room > 1 ? Math.max(0, Math.round(room - row.scrollLeft - 0.5)) : 0;
        row.classList.toggle('is-cut', before + after > 0);
        set('--cad-before', before);
        set('--cad-after', after);
        // Its scrollbar stays as it is.
        set('--cad-scrollbar', row.offsetHeight - row.clientHeight);
    }
    row.addEventListener('scroll', update, { passive: true });
    // This tells it at once too, and when the row is first laid out.
    const observer = new ResizeObserver(update);
    observer.observe(row);
    return () => { observer.disconnect(); row.removeEventListener('scroll', update); };
}
