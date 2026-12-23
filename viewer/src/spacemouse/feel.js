// How a SpaceMouse feels, where the browser reads it: every number to tune is
// here. (Through 3Dconnexion's driver, 3DxWare's settings say.)

// A push counts from 0 to 1, where 1 is the cap at its stop. Up to REST is a
// hand lying on it, or a knock on the desk.
export const REST = 0.04;

// What each kind of move does in a second, as GENTLE x push^SOFT + STRONG x
// push^HARD. The first part is what a light push does, and the second takes
// over from about a third of the way, so that going fast needs no force.
//
//   move  heights of the view, so it is as fast zoomed in as out
//   zoom  times over, as a power of e
//   turn  radians, about each axis
export const SOFT = 1.6;
export const HARD = 3;
export const SPEEDS = {
    move: { GENTLE: 1, STRONG: 4 },
    zoom: { GENTLE: 1.5, STRONG: 4.5 },
    turn: { GENTLE: 2.5, STRONG: 7.5 },
};

// The speed follows the push a little behind, in milliseconds: more is
// smoother and lazier. It smooths over readings that come less often than the
// page draws, and makes a move start and end softly. Letting go is quicker.
export const FOLLOW = 35;
export const LET_GO = 20;

const speedOf = (value, { GENTLE, STRONG }) => {
    const push = (Math.min(1, Math.abs(value)) - REST) / (1 - REST);
    return push <= 0 ? 0 : Math.sign(value) * (GENTLE * push ** SOFT + STRONG * push ** HARD);
};

// The speeds that six axes ask for, in the order the device has them. It
// counts x to the right, y towards you and z down, and turns about each of
// them. On screen that is x right, y up and z towards you, and the model goes
// the way the cap is pushed: right, up, nearer, then turning about those three.
export function speedsOf([x, y, z, aboutX, aboutY, aboutZ]) {
    const { move, zoom, turn } = SPEEDS;
    return [speedOf(x, move), -speedOf(z, move), speedOf(y, zoom), speedOf(aboutX, turn), -speedOf(aboutZ, turn), speedOf(aboutY, turn)];
}

// Slower than anyone sees.
const STOPPED = 0.005;

// Speeds that follow what is asked of them. Two followers in a row, so that a
// move speeds up smoothly too, rather than with a start.
export function follower() {
    const near = [0, 0, 0, 0, 0, 0];
    const now = [0, 0, 0, 0, 0, 0];
    return {
        // Goes on by `seconds` and gives the speeds on the way, on average. It
        // goes by the time, so a slow page moves as far as a fast one.
        next(asked, seconds) {
            // In short steps, for a frame that took long.
            const steps = Math.max(1, Math.ceil(seconds / 0.004));
            const each = (seconds * 1000) / steps;
            return now.map((_, k) => {
                let sum = 0;
                for (let step = 0; step < steps; step++) {
                    const slower = Math.abs(asked[k]) < Math.abs(near[k]) || asked[k] * near[k] < 0;
                    const share = 1 - Math.exp(-each / (slower ? LET_GO : FOLLOW));
                    const before = now[k];
                    near[k] += (asked[k] - near[k]) * share;
                    now[k] += (near[k] - now[k]) * share;
                    sum += (before + now[k]) / 2;
                }
                if (asked[k] === 0 && Math.abs(now[k]) < STOPPED && Math.abs(near[k]) < STOPPED) near[k] = now[k] = 0;
                return sum / steps;
            });
        },
        stop() { near.fill(0); now.fill(0); },
        get still() { return now.every((speed) => speed === 0) && near.every((speed) => speed === 0); },
    };
}
