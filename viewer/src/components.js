// The switch that shows and hides a component, `group`. A component inside
// another (`holder`, its switch) is drawn beside it and not in it, so that
// joints can move them apart. So hiding one hides those inside it here, and
// their own switches stay as they were for when it is shown again.
export function componentSwitch(group, holder = null) {
    let on = true;
    const inside = [];
    const own = {
        shown: true,
        get visible() { return on; },
        set visible(wanted) { on = wanted; own.spread(); },
        spread() {
            own.shown = on && (!holder || holder.shown);
            group.visible = own.shown;
            for (const one of inside) one.spread();
        },
        hold(one) { inside.push(one); },
    };
    holder?.hold(own);
    own.spread();
    return own;
}

// Which components start switched off: the ones that were hidden when the file
// was saved, unless that would leave nothing to see.
export function startsOff(components) {
    const hidden = (component) => {
        const seen = new Set();
        for (let one = component; one && !seen.has(one); one = one.parent === null || one.parent === undefined ? null : components[one.parent]) {
            if (one.off) return true;
            seen.add(one);
        }
        return false;
    };
    const some = components.some((component) => component.bodies.length && !hidden(component));
    return components.map((component) => some && Boolean(component.off));
}
