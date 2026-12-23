// A SpaceMouse as Chrome, Edge and the like list it: among the gamepads. That
// takes no permission, but they only show a page its gamepads once one is used
// on purpose, so the first push has to be a firm one (past halfway) or a button.
//
// Firefox and Safari list only what calls itself a joystick or a gamepad, which
// a SpaceMouse doesn't.

// The axes come in the order the device has them: its three moves, then its
// three turns, each from -1 to 1. Buttons count from 0 here.
const FIT = 1;

// 3Dconnexion's own, and those Logitech sold before, which made ordinary
// gamepads too.
const OWN = '256f';
const OLDER = { maker: '046d', kinds: /^c(603|605|606|621|623|625|626|627|628|629|62b)$/ };

// Chrome says "Name (Vendor: 256f Product: c635)", Firefox "256f-c635-Name".
export function isSpaceMouse(pad) {
    if (!pad?.connected || pad.axes.length < 6) return false;
    const [, maker, kind] = /Vendor: ([\da-f]{4}) Product: ([\da-f]{4})/i.exec(pad.id) || /^([\da-f]{1,4})-([\da-f]{1,4})-/i.exec(pad.id) || [];
    if (!maker) return false;
    const [from, which] = [maker, kind].map((part) => part.toLowerCase().padStart(4, '0'));
    return from === OWN || (from === OLDER.maker && OLDER.kinds.test(which));
}

export function padOf(navigator) {
    try {
        return [...navigator.getGamepads?.() || []].find(isSpaceMouse) || null;
    } catch {
        return null; // a page in a frame that may not
    }
}
export const wantsFit = (pad) => Boolean(pad.buttons[FIT]?.pressed);
