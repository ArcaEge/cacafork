// KiCad's keys for looking around, by the names its own list of them has, such as
// 'H', 'Shift+N', 'Page Up' or '+'. The ones for editing do nothing here.

const NAMES = { PageUp: 'Page Up', PageDown: 'Page Down', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' };

/** What was pressed, in those names. Cmd counts as Ctrl. */
export function keyOf(event) {
    // (AltGr is how some keyboards type a ~, and isn't Alt.)
    const graph = event.getModifierState?.('AltGraph');
    const [ctrl, alt] = [!graph && (event.ctrlKey || event.metaKey), !graph && event.altKey];
    let { key } = event;
    // (With Alt, a Mac types another character than the key has on it.)
    const plain = alt && /^(?:Digit|Key)(.)$/.exec(event.code ?? '')?.[1];
    if (plain) key = plain;
    const isSign = key.length === 1 && !/[a-z]/i.test(key);
    // (What Shift does to a sign is in the sign.)
    const shift = event.shiftKey && !(isSign && !plain);
    return [ctrl && 'Ctrl', alt && 'Alt', shift && 'Shift', NAMES[key] ?? (key.length === 1 ? key.toUpperCase() : key)].filter(Boolean).join('+');
}

// Held down, these would only flicker.
const ONCE = new Set(['F', 'H', 'M', 'V', '`', 'Ctrl+Shift+M', 'Alt+3']);

/** Does what a press is for, by `keys`: what each name does. Whether it was for anything. */
export function press(event, keys) {
    const name = keyOf(event);
    if (!keys[name]) return false;
    if (!event.repeat || !ONCE.has(name)) keys[name]();
    return true;
}

// The keys that any drawing has. `ground` is space.js's, and `grid` is grid.js's.
export function viewKeys(ground, grid) {
    const pan = (dx, dy) => () => ground.pan(dx, dy);
    return {
        N: () => grid.next(1),
        'Shift+N': () => grid.next(-1),
        Home: () => ground.fit(true),
        F1: () => ground.zoom(1),
        F2: () => ground.zoom(-1),
        F4: () => ground.centre(),
        'Shift+Up': pan(0, 1),
        'Shift+Down': pan(0, -1),
        'Shift+Left': pan(1, 0),
        'Shift+Right': pan(-1, 0),
    };
}
