const namespace = owner => `pagora-audio-v1-${owner}`;
const entryRoot = "/__pagora_offline/audio/";
const trackHeader = "X-Pagora-Audio";
const maxClipBytes = 24 * 1024 * 1024;
const maxCacheBytes = 32 * 1024 * 1024;
const maxEntries = 8;

async function openCache(owner) {
    if (owner == null || !("caches" in globalThis)) return null;
    return caches.open(namespace(owner)).catch(() => null);
}

export async function forgetBookAudio(owner, ids) {
    const cache = await openCache(owner);
    if (!cache) return;
    const roots = ids.map(id => location.origin + entryRoot + id + "/");
    const keys = (await cache.keys()).filter(request => roots.some(root => request.url.startsWith(root)));
    await Promise.all(keys.map(key => cache.delete(key)));
}

export async function clearOfflineAudio(owner) {
    if ("caches" in globalThis) await caches.delete(namespace(owner));
}

const chapterRoot = (book, chapter) => `${location.origin}${entryRoot}${book}/${chapter}/`;

export async function offlineAudioRanges(owner, book, chapter) {
    const cache = await openCache(owner);
    if (!cache) return [];
    const root = chapterRoot(book, chapter);
    const keys = (await cache.keys()).filter(request => request.url.startsWith(root));
    const clips = await Promise.all(keys.map(request => cache.match(request)));
    return clips.flatMap(clip => {
        const metadata = clip?.headers.get(trackHeader);
        if (!metadata) return [];
        const {start, end} = JSON.parse(decodeURIComponent(metadata));
        return [{start, end, state: "ready"}];
    });
}

export async function readOfflineAudio(owner, book, position) {
    try {
        const cache = await openCache(owner);
        if (!cache) return null;
        const root = chapterRoot(book, position.chapter);
        const keys = await cache.keys();
        for (const request of keys.reverse()) {
            if (!request.url.startsWith(root)) continue;
            const [from, to] = request.url.slice(root.length).split("-").map(Number);
            if (!(from <= position.offset && position.offset < to)) continue;
            const stored = await cache.match(request);
            const metadata = stored?.headers.get(trackHeader);
            if (!metadata) continue;
            return {track: JSON.parse(decodeURIComponent(metadata)), buffer: await stored.arrayBuffer(),
                type: stored.headers.get("Content-Type") ?? "audio/mpeg"};
        }
    } catch { /* Cache Storage may be unavailable or cleared while reading. */ }
    return null;
}

async function keepRecentClips(cache) {
    const newestFirst = (await cache.keys()).reverse();
    let bytes = 0;
    for (const [index, key] of newestFirst.entries()) {
        const response = await cache.match(key);
        bytes += Number(response?.headers.get("Content-Length")) || 0;
        if (index >= maxEntries || bytes > maxCacheBytes) await cache.delete(key);
    }
}

export function offlineAudioSource({buffer, type}, online) {
    if (online) return URL.createObjectURL(new Blob([buffer], {type}));
    // WebKit can reject Blob URLs when offline, even though the bytes are on the device.
    const bytes = new Uint8Array(buffer);
    const parts = [];
    const stride = 3 * 8192;
    for (let offset = 0; offset < bytes.length; offset += stride) {
        parts.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + stride))));
    }
    return `data:${type};base64,${parts.join("")}`;
}

export async function downloadAudio(owner, book, position, track, url, signal) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, 30000);
    signal.addEventListener("abort", cancel, {once: true});
    try {
        const cache = await openCache(owner);
        signal.throwIfAborted();
        const file = await fetch(url, {signal: controller.signal, credentials: "omit"});
        const size = Number(file.headers.get("Content-Length"));
        if (file.status !== 200 || size > maxClipBytes) return null;
        const buffer = await file.arrayBuffer();
        if (!buffer.byteLength || buffer.byteLength > maxClipBytes) return null;
        signal.throwIfAborted();
        const type = file.headers.get("Content-Type") || "audio/mpeg";
        const {url: _signedUrl, ...metadata} = track;
        if (cache) {
            const from = Math.min(position.offset, track.start);
            const key = chapterRoot(book, track.chapter) + `${from}-${track.end}`;
            try {
                await cache.put(key, new Response(buffer, {headers: {
                    "Content-Type": type,
                    "Content-Length": buffer.byteLength,
                    [trackHeader]: encodeURIComponent(JSON.stringify(metadata)),
                }}));
                await keepRecentClips(cache);
            } catch { /* The completed download still works in this listening session. */ }
        }
        return {track: metadata, buffer, type};
    } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
    }
}
