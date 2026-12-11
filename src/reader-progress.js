import {useCallback, useEffect, useRef} from "react";
import {api} from "./api";
import {canUseOffline} from "./offline-books";
import {message, useApp} from "./ui";

const writes = new Map();

function positionKey(owner, bookId) { return `pagora-position:${owner}:${bookId}`; }

function readPosition(owner, bookId) {
    if (!owner) return null;
    try { return JSON.parse(localStorage.getItem(positionKey(owner, bookId))); }
    catch { return null; }
}

export function localReadingPosition(owner, bookId, server) {
    const saved = readPosition(owner, bookId);
    if (!saved || server?.readingAt && Date.parse(saved.readingAt) <= Date.parse(server.readingAt)) return server;
    return {...server, ...saved, percentage: server?.finished ? 100 : saved.percentage ?? null};
}

export function readingPercentage(chapters, chapter, {offset, illustration}) {
    if (!chapters.every(item => Number.isInteger(item.textLength) && Number.isInteger(item.illustrationCount))) return null;
    let before = 0, total = 0, current = 0;
    for (const item of chapters) {
        const length = item.textLength || item.illustrationCount || 1;
        if (item.number < chapter) before += length;
        if (item.number === chapter) current = Math.min(length, item.textLength ? offset : illustration ?? 0);
        total += length;
    }
    return total ? Math.min(99, Math.floor(100 * (before + current) / total)) : null;
}

export function clearReadingPositions(owner) {
    if (!owner) return;
    try {
        for (const key of Object.keys(localStorage)) if (key.startsWith(`pagora-position:${owner}:`)) localStorage.removeItem(key);
    } catch { /* browser storage can be unavailable */ }
}

export function useReadingProgress(path, bookId, chapter, anchor, saved) {
    const {session, toast} = useApp();
    const owner = session.user?.id;
    const timer = useRef();
    const lastSent = useRef();

    const save = useCallback(() => {
        if (!owner || !saved) return Promise.resolve();
        const {offset, illustration, page, percentage} = anchor.current;
        const previous = writes.get(bookId) || Promise.resolve();
        const position = `${offset}:${illustration}:${page}`;
        if (position === lastSent.current) return previous;
        lastSent.current = position;
        const data = {chapter, offset, illustration, page};
        const readingAt = new Date().toISOString();
        const cacheKey = positionKey(owner, bookId);
        try { localStorage.setItem(cacheKey, JSON.stringify({...data, percentage, readingAt, pending: true})); } catch { /* optional */ }
        const write = previous.catch(() => {}).then(() =>
            api(path + "progress/", {method: "POST", data, keepalive: true}).then(() => {
                if (readPosition(owner, bookId)?.readingAt === readingAt) {
                    try { localStorage.setItem(cacheKey, JSON.stringify({...data, percentage, readingAt, pending: false})); } catch { /* optional */ }
                }
            }).catch(error => {
                if (lastSent.current === position) lastSent.current = undefined;
                if (canUseOffline(error) || !navigator.onLine) return;
                if (readPosition(owner, bookId)?.readingAt === readingAt) localStorage.removeItem(cacheKey);
                throw error;
            }));
        writes.set(bookId, write);
        const clear = () => { if (writes.get(bookId) === write) writes.delete(bookId); };
        write.then(clear, clear);
        return write;
    }, [anchor, bookId, chapter, owner, path, saved]);

    useEffect(() => {
        async function sync() {
            const pending = readPosition(owner, bookId);
            if (!pending?.pending || !navigator.onLine || writes.has(bookId)) return;
            try {
                const {book} = await api(path);
                if (readPosition(owner, bookId)?.readingAt !== pending.readingAt || writes.has(bookId)) return;
                if (!book.progress?.readingAt || Date.parse(book.progress.readingAt) < Date.parse(pending.readingAt)) {
                    const {pending: _pending, readingAt: _readingAt, percentage: _percentage, ...data} = pending;
                    const sending = api(path + "progress/", {method: "POST", data, keepalive: true});
                    writes.set(bookId, sending);
                    try { await sending; }
                    finally { if (writes.get(bookId) === sending) writes.delete(bookId); }
                }
                if (readPosition(owner, bookId)?.readingAt === pending.readingAt) {
                    const latest = localReadingPosition(owner, bookId, book.progress);
                    localStorage.setItem(positionKey(owner, bookId), JSON.stringify({...latest, pending: false}));
                }
            } catch { /* keep the local position until the next connection */ }
        }
        sync();
        window.addEventListener("online", sync);
        return () => window.removeEventListener("online", sync);
    }, [bookId, owner, path]);

    const schedule = useCallback(() => {
        if (!saved) return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
            timer.current = undefined;
            save().catch(error => toast(message(error)));
        }, 500);
    }, [saved, save, toast]);

    useEffect(() => {
        const flush = () => {
            if (!timer.current) return;
            clearTimeout(timer.current);
            timer.current = undefined;
            save().catch(() => {});
        };
        const onHidden = () => { if (document.hidden) flush(); };
        window.addEventListener("pagehide", flush);
        document.addEventListener("visibilitychange", onHidden);
        return () => {
            window.removeEventListener("pagehide", flush);
            document.removeEventListener("visibilitychange", onHidden);
            flush();
        };
    }, [save]);

    return {save, schedule};
}
