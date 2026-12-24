import {api, apiUrl} from "./api";
import {forgetDeviceBook} from "./reading-session";
import {clearOfflineAudio, forgetBookAudio} from "./offline-audio";
import {loadChapter} from "./reader-content";
import {withDeadline} from "./request-deadline";

const offlineVersion = 2; // Previously completed downloads lack publisher footnotes.
const prefix = "pagora-books-v1-";
const ownerKey = "pagora-offline-owner";
const metadata = new Map();
const chapters = new Map();
const loading = new Map();
const downloads = new Map();
const downloadStatus = new Map();
const bodies = new Map();
const manifests = new Map();

export const libraryPath = "/api/library/";
export const offlineBooksEvent = "pagora-offline-books";
export const canUseOffline = error => error instanceof TypeError || error.name === "TimeoutError" || error.status >= 500;
const address = path => new URL("/__pagora_offline" + path, location.origin).href;
const namespace = owner => prefix + (owner ?? "guest");
const memoryKey = (owner, path) => namespace(owner) + path;

async function read(owner, path) {
    if (!("caches" in window)) return undefined;
    return (await caches.open(namespace(owner))).match(address(path));
}

async function put(owner, path, response) {
    await (await caches.open(namespace(owner))).put(address(path), response);
}

const readJSON = async (owner, path) => (await read(owner, path))?.json();
const putJSON = (owner, path, value) => put(owner, path, new Response(JSON.stringify(value)));

function announceDownload(owner, path, status) {
    downloadStatus.set(memoryKey(owner, path), status);
    window.dispatchEvent(new CustomEvent(offlineBooksEvent, {detail: {owner, path, state: status.state}}));
}

export function bookDownloadStatus(owner, path) {
    return downloadStatus.get(memoryKey(owner, path));
}

export async function listDownloadedBooks(owner) {
    if (!("caches" in window)) return [];
    const keys = await (await caches.open(namespace(owner))).keys();
    return keys.flatMap(key => {
        const match = /^\/__pagora_offline\/api\/books\/([a-f\d-]+)\/complete$/i.exec(new URL(key.url).pathname);
        return match ? [match[1]] : [];
    });
}

export async function checkBookDownload(owner, path) {
    if (!("caches" in window) || downloads.has(memoryKey(owner, path))) return;
    const complete = await read(owner, path + "complete").catch(() => undefined);
    if (downloads.has(memoryKey(owner, path))) return;
    if (complete) announceDownload(owner, path, {state: "ready"});
    else if (bookDownloadStatus(owner, path)?.state === "ready") announceDownload(owner, path, {state: "idle"});
}

export async function rememberSession(session) {
    const owner = session.user?.id ?? "guest";
    try {
        const previous = localStorage.getItem(ownerKey);
        if (previous && previous !== String(owner)) {
            for (const [key, task] of downloads) if (key.startsWith(namespace(previous) + "/")) task.abort();
            for (const cache of [metadata, chapters, downloadStatus]) {
                for (const key of cache.keys()) if (key.startsWith(namespace(previous) + "/")) cache.delete(key);
            }
            await Promise.all([caches.delete(namespace(previous)), clearOfflineAudio(previous)]);
        }
        const user = session.user && {id: session.user.id, name: session.user.name, demo: session.user.demo};
        await putJSON(owner, "/session", {user, frienden: session.frienden, demo: session.demo, offline: true});
        localStorage.setItem(ownerKey, String(owner));
    } catch { /* reading online still works */ }
}

export async function restoreOfflineSession() {
    try {
        const owner = localStorage.getItem(ownerKey);
        return owner && await readJSON(owner, "/session");
    } catch { return null; }
}

export async function forgetBooks(owner, ids) {
    const paths = ids.map(id => "/api/books/" + id + "/");
    for (const id of ids) {
        forgetDeviceBook(owner, id);
        try { localStorage.removeItem("pagora-position:" + owner + ":" + id); } catch { /* storage disabled */ }
    }
    for (const path of paths) {
        const root = memoryKey(owner, path);
        downloads.get(root)?.abort();
        for (const cache of [metadata, chapters, downloadStatus, manifests, loading, bodies]) {
            for (const key of cache.keys()) if (key.startsWith(root)) cache.delete(key);
        }
    }
    const remove = async () => {
        if (!("caches" in window)) return;
        const cache = await caches.open(namespace(owner));
        const roots = paths.map(address);
        const keys = (await cache.keys()).filter(item => roots.some(root => item.url.startsWith(root)));
        await Promise.all(keys.map(key => cache.delete(key)));
        await cache.delete(address(libraryPath));
    };
    const results = await Promise.allSettled([remove(), forgetBookAudio(owner, ids)]);
    return results.every(result => result.status === "fulfilled");
}

export function peekBook(owner, path) {
    return metadata.get(memoryKey(owner, path));
}

export async function loadBook(owner, path, {signal}) {
    try {
        const data = await withDeadline(requestSignal => api(path, {signal: requestSignal}), signal, 12000);
        metadata.set(memoryKey(owner, path), data);
        // Only completed downloads are advertised to the offline shelf.
        const complete = await read(owner, path + "complete").catch(() => null);
        if (complete) putJSON(owner, path, data).catch(() => {});
        return data;
    } catch (error) {
        if (canUseOffline(error)) {
            const data = await readJSON(owner, path).catch(() => null);
            if (data && await read(owner, path + "complete").catch(() => null)) return data;
        }
        throw error;
    }
}

export async function loadLibrary(owner, path, {signal, offline}) {
    try {
        if (offline) throw new TypeError("当前处于离线状态。");
        const data = await withDeadline(requestSignal => api(path, {signal: requestSignal}), signal, 12000);
        putJSON(owner, path, data).catch(() => {});
        return data;
    } catch (error) {
        if (canUseOffline(error)) {
            const cache = "caches" in window && await caches.open(namespace(owner)).catch(() => null);
            if (!cache) throw error;
            const keys = await cache.keys();
            const saved = await Promise.all(keys.map(async key => {
                const match = /^\/__pagora_offline(\/api\/books\/[a-f\d-]+\/)complete$/i.exec(new URL(key.url).pathname);
                return match && (await readJSON(owner, match[1]))?.book;
            }));
            const data = await readJSON(owner, path).catch(() => null);
            const current = new Map([...(data?.catalog ?? []), ...(data?.shelf ?? [])].map(book => [book.id, book]));
            const catalog = saved.filter(Boolean).map(book => current.get(book.id) || book);
            if (!data && !catalog.length && !offline && navigator.onLine) throw error;
            return {offline: true, featured: [], catalog, shelf: catalog};
        }
        throw error;
    }
}

export function peekChapter(owner, path) {
    const value = chapters.get(memoryKey(owner, path));
    if (value && value.staleAt > Date.now()) return value.body;
}

function combineChapter(details, payload) {
    return {...details, ...payload, images: payload.images.map(image => ({...image, ...details.imageMetadata?.[image.key]}))};
}

function contentURL(bookPath, details) {
    return new URL(details.content, apiUrl(bookPath)).href;
}

function bookManifest(owner, path) {
    const key = memoryKey(owner, path);
    if (manifests.has(key)) return manifests.get(key);
    const task = withDeadline(signal => api(path + "offline/", {signal}), undefined, 12000);
    manifests.set(key, task);
    const clear = () => manifests.delete(key);
    task.then(clear, clear);
    return task;
}

async function chapterBody(owner, path, details, signal, base = path) {
    const key = memoryKey(owner, path);
    const current = peekChapter(owner, path) || await readJSON(owner, path).catch(() => null);
    if (current) return details?.footnotes ? {...current, footnotes: details.footnotes} : current;
    const pending = bodies.get(key);
    if (pending) {
        try { return await pending; }
        catch (error) { if (error.name !== "AbortError" || signal?.aborted) throw error; }
    }
    if (!details) throw new Error("电子书离线内容不可用。");
    const task = loadChapter(contentURL(base, details), {signal}).then(payload => combineChapter(details, payload));
    bodies.set(key, task);
    try { return await task; }
    finally { if (bodies.get(key) === task) bodies.delete(key); }
}

export async function paginationLoader(owner, path) {
    const cached = await readJSON(owner, path + "complete").catch(() => null);
    const manifest = cached === offlineVersion || !navigator.onLine ? null :
        await bookManifest(owner, path).catch(error => {
            if (!cached) throw error;
            return null;
        });
    const chapters = new Map(manifest?.chapters.map(details => [details.number, details]));
    return (number, signal) => chapterBody(owner, path + `chapters/${number}/`, chapters.get(number), signal, path);
}

export function openChapter(owner, path) {
    const key = memoryKey(owner, path);
    const ready = peekChapter(owner, path);
    if (ready) return Promise.resolve(ready);
    if (loading.has(key)) return loading.get(key);
    const task = (async () => {
        let details;
        try {
            details = await withDeadline(signal => api(path, {signal}), undefined, 12000);
        } catch (error) {
            if (!canUseOffline(error)) throw error;
            const cached = await readJSON(owner, path).catch(() => null);
            if (cached) return {...cached, offline: true};
            throw error;
        }
        const content = await chapterBody(owner, path, details);
        const body = {...content, notes: details.notes, marks: details.marks, footnotes: details.footnotes ?? content.footnotes};
        delete body.content;
        chapters.set(key, {body, staleAt: Date.now() + 60000});
        return body;
    })();
    loading.set(key, task);
    const clear = () => { if (loading.get(key) === task) loading.delete(key); };
    task.then(clear, clear);
    return task;
}

export function updateChapterNotes(owner, path, {notes, marks}) {
    const key = memoryKey(owner, path);
    const cached = chapters.get(key);
    if (cached) {
        cached.body = {...cached.body, notes, marks};
        read(owner, path).then(value => {
            if (value) return putJSON(owner, path, cached.body);
        }).catch(() => {});
    }
}

export async function offlineImage(owner, path) {
    const response = await read(owner, path);
    return response?.blob();
}

export function cacheBook(owner, path, data, current) {
    if (!("caches" in window) || !navigator.onLine) return;
    const key = memoryKey(owner, path);
    if (downloads.has(key)) return;
    const controller = new AbortController();
    const {signal} = controller;
    downloads.set(key, controller);
    announceDownload(owner, path, {state: "downloading"});
    async function download() {
        if (await readJSON(owner, path + "complete") === offlineVersion) return;
        const manifest = await bookManifest(owner, path);
        signal.throwIfAborted();
        const order = [...manifest.chapters].sort((a, b) => Math.abs(a.number - current) - Math.abs(b.number - current));
        const jobs = order.map(details => async () => {
            const chapterPath = path + `chapters/${details.number}/`;
            const existing = await read(owner, chapterPath);
            if (existing) {
                if (details.footnotes?.length) {
                    const saved = await existing.json();
                    signal.throwIfAborted();
                    await putJSON(owner, chapterPath, {...saved, footnotes: details.footnotes});
                }
                return;
            }
            const cached = peekChapter(owner, chapterPath);
            const body = cached || await chapterBody(owner, chapterPath, details, signal, path);
            signal.throwIfAborted();
            const {content: _signedUrl, ...reading} = body;
            await putJSON(owner, chapterPath, {...reading, notes: cached?.notes ?? []});
        });
        for (const [asset, url] of Object.entries(manifest.images)) jobs.push(async () => {
            const imagePath = path + "images/" + asset + "/";
            if (await read(owner, imagePath)) return;
            const target = new URL(url, apiUrl(path));
            const credentials = target.origin === new URL(apiUrl("/")).origin ? "include" : "omit";
            const image = await withDeadline(async requestSignal => {
                const file = await fetch(target, {signal: requestSignal, credentials, referrerPolicy: "no-referrer"});
                if (!file.ok) throw new Error("无法缓存书籍插图");
                return file.blob();
            }, signal, 20000);
            signal.throwIfAborted();
            await put(owner, imagePath, new Response(image));
        });
        const total = jobs.length;
        let done = 0;
        await Promise.all(Array.from({length: Math.min(total, 3)}, async () => {
            while (jobs.length && !signal.aborted) {
                await jobs.shift()();
                if (!signal.aborted) announceDownload(owner, path, {state: "downloading", done: ++done, total});
            }
        }));
        signal.throwIfAborted();
        await putJSON(owner, path, data);
        signal.throwIfAborted();
        await putJSON(owner, path + "complete", offlineVersion);
    }
    download().then(() => {
        if (!signal.aborted) announceDownload(owner, path, {state: "ready"});
    }).catch(() => {
        if (!signal.aborted) announceDownload(owner, path, {state: "failed"});
        controller.abort();
    }).finally(() => { if (downloads.get(key) === controller) downloads.delete(key); });
}
