const family = "Noto Serif SC Variable";
const maxWait = 2000;
const ranges = new WeakMap();

function unicodeRanges(face) {
    if (!ranges.has(face)) {
        ranges.set(face, face.unicodeRange.split(",").map(range => {
            const [start, end] = range.trim().slice(2).split("-");
            return [parseInt(start.replaceAll("?", "0"), 16), parseInt((end || start).replaceAll("?", "f"), 16)];
        }));
    }
    return ranges.get(face);
}

function intersects(codepoints, first, last) {
    let low = 0, high = codepoints.length;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (codepoints[middle] < first) low = middle + 1;
        else high = middle;
    }
    return codepoints[low] <= last;
}

export function waitForReadingFonts(columns, ready, fallback, report) {
    const fonts = document.fonts;
    if (!fonts) {
        ready();
        return;
    }
    if (navigator.onLine === false) {
        fallback();
        return;
    }
    const codepoints = Array.from(new Set(Array.from(columns.textContent, character => character.codePointAt(0))))
        .sort((a, b) => a - b);
    const files = [...fonts].filter(face => face.family.replace(/^["']|["']$/g, "") === family &&
        face.status !== "loaded" && unicodeRanges(face).some(([first, last]) => intersects(codepoints, first, last)));
    if (!files.length) {
        ready();
        return;
    }

    let loaded = 0;
    let waiting = true;
    function stop() {
        waiting = false;
        clearTimeout(timer);
    }
    const settle = callback => {
        if (!waiting) return;
        stop();
        callback();
    };
    const timer = setTimeout(() => settle(fallback), maxWait);
    report?.({loaded, total: files.length});
    Promise.all(files.map(face => face.load().then(() => {
        loaded++;
        if (waiting) report?.({loaded, total: files.length});
    }))).then(() => settle(ready), () => settle(fallback));
    return stop;
}
