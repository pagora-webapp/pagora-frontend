const prefix = "pagora-resume:";
const accountKey = owner => prefix + (owner ?? "guest") + ":";

function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); }
    catch { return null; }
}

function write(key, value) {
    try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(value));
    } catch { /* Storage may be disabled. */ }
}

export function resumableRoute(url) {
    if (["book", "excerpt", "auth", "account"].some(key => url.searchParams.has(key))) return null;
    const path = url.pathname.replace(/\/?$/, "/");
    if (/^\/(read|books)\/[a-f0-9-]+\/$/i.test(path)) return path;
    if (!["/", "/shelf/", "/friends/", "/feed/"].includes(path)) return null;
    const params = new URLSearchParams();
    const name = path === "/" ? "q" : "view";
    const uploads = path === "/shelf/" && (url.searchParams.has("uploads") || url.searchParams.has("imported"));
    const value = url.searchParams.get(name) || (uploads ? "uploads" : null);
    if (value) params.set(name, value);
    return path + (params.size ? "?" + params : "");
}

export function lastAppRoute(owner) {
    const saved = read(accountKey(owner) + "route");
    if (typeof saved !== "string" || !saved.startsWith("/") || saved.startsWith("//")) return null;
    const url = new URL(saved, location.origin);
    return url.origin === location.origin ? resumableRoute(url) : null;
}

export function rememberAppRoute(owner, url) {
    const route = resumableRoute(url);
    if (route !== null) write(accountKey(owner) + "route", route);
}

const validIndex = value => Number.isSafeInteger(value) && value >= 0;
const validPosition = value => validIndex(value?.chapter) && validIndex(value?.offset);

export function readDevicePosition(owner, book) {
    const value = read(accountKey(owner) + "reader:" + book);
    return validPosition(value) ? value : null;
}

export function rememberDevicePosition(owner, book, chapter, {offset, illustration, percentage}) {
    write(accountKey(owner) + "reader:" + book, {chapter, offset, illustration: illustration ?? null, percentage, readingAt: new Date().toISOString()});
}

export function readListeningPosition(owner, book) {
    const value = read(accountKey(owner) + "audio:" + book);
    return validPosition(value) ? value : null;
}

export function rememberListeningPosition(owner, book, position) {
    write(accountKey(owner) + "audio:" + book, position);
}

export function forgetDeviceBook(owner, book) {
    write(accountKey(owner) + "reader:" + book, null);
    write(accountKey(owner) + "audio:" + book, null);
    const last = lastAppRoute(owner);
    if (last === "/read/" + book + "/" || last === "/books/" + book + "/") write(accountKey(owner) + "route", null);
}

export function clearDeviceSession(owner) {
    if (!owner) return;
    try {
        const namespace = accountKey(owner);
        for (const key of Object.keys(localStorage)) if (key.startsWith(namespace)) localStorage.removeItem(key);
    } catch { /* Storage may be disabled. */ }
}
