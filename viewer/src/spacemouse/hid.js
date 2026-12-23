// A SpaceMouse read straight from the browser, over WebHID: Chrome, Edge and
// the like. The browser asks which device a page may read, once, and only
// after a click.
//
// It reports its axes as signed 16-bit numbers up to about 350: the three
// moves in report 1 and the three turns in report 2, or all six in report 1 on
// newer ones. Report 3 is the buttons, a bit each.

const FULL = 350;
const [MOVES, TURNS, BUTTONS] = [1, 2, 3];
// "Multi-axis controller", so not the same makers' ordinary mice. Logitech
// sold the older ones.
const FILTERS = [0x256f, 0x046d].map((vendorId) => ({ vendorId, usagePage: 1, usage: 8 }));
export const FIT_BUTTON = 2;

const isOne = (device) => FILTERS.some(({ vendorId }) => vendorId === device.vendorId)
    && device.collections.some(({ usagePage, usage }) => usagePage === 1 && usage === 8);

// Puts what a report says into `axes`, six numbers from -1 to 1, or gives the
// buttons that are down, by number from 1.
export function readReport(id, data, axes) {
    if (id === BUTTONS) {
        const down = [];
        for (let k = 0; k < data.byteLength * 8; k++) if (data.getUint8(k >> 3) & (1 << (k & 7))) down.push(k + 1);
        return down;
    }
    if (id !== MOVES && id !== TURNS) return null;
    const first = id === TURNS ? 3 : 0;
    for (let k = 0; k < Math.min(data.byteLength >> 1, 6 - first); k++) {
        axes[first + k] = Math.max(-1, Math.min(1, data.getInt16(k * 2, true) / FULL));
    }
    return null;
}

// The ones the page may already read, without asking.
export const known = async (hid) => (await hid.getDevices()).filter(isOne);
// Asks for one. It has to be called while a click still counts.
export const ask = async (hid) => (await hid.requestDevice({ filters: FILTERS })).filter(isOne);

// Reads `devices` until close(). `onAxes(axes)` has the cap's place, and
// `onButton(number)` a button going down. Throws when none can be opened.
export async function read(devices, { onAxes, onButton }) {
    const axes = [0, 0, 0, 0, 0, 0];
    let down = [];
    const heard = ({ reportId, data }) => {
        const buttons = readReport(reportId, data, axes);
        if (!buttons) { if (reportId === MOVES || reportId === TURNS) onAxes(axes); return; }
        const pressed = buttons.filter((button) => !down.includes(button));
        down = buttons;
        pressed.forEach(onButton);
    };
    const open = [];
    let refused = null;
    for (const device of devices) {
        try {
            if (!device.opened) await device.open();
            device.addEventListener('inputreport', heard);
            open.push(device);
        } catch (error) {
            refused = error;
        }
    }
    if (!open.length) throw refused || new Error('no SpaceMouse');
    return {
        has: (device) => open.includes(device),
        close() {
            for (const device of open) {
                device.removeEventListener('inputreport', heard);
                device.close().catch(() => { /* unplugged */ });
            }
        },
    };
}
