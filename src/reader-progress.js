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
    return saved && (!server?.readingAt || Date.parse(saved.readingAt) > Date.parse(server.readingAt)) ? {...server, ...saved} : server;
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

    const save = useCallback(({at = anchor.current.offset, illustration = anchor.current.illustration,
        page = anchor.current.page, finished} = {}) => {
        if (!owner || (!saved.current && finished === undefined)) return Promise.resolve();
        const previous = writes.get(bookId) || Promise.resolve();
        const position = `${at}:${illustration}:${page}`;
        if (position === lastSent.current && finished === undefined) return previous;
        lastSent.current = position;
        const data = {chapter, offset: at, illustration, page};
        if (finished !== undefined) data.finished = finished;
        const readingAt = new Date().toISOString();
        const cacheKey = positionKey(owner, bookId);
        try { localStorage.setItem(cacheKey, JSON.stringify({...data, readingAt, pending: true})); } catch { /* optional */ }
        const write = previous.catch(() => {}).then(() =>
            api(path + "progress/", {method: "POST", data, keepalive: true}).then(() => {
                if (readPosition(owner, bookId)?.readingAt === readingAt) {
                    try { localStorage.setItem(cacheKey, JSON.stringify({...data, readingAt, pending: false})); } catch { /* optional */ }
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
                    const {pending: _pending, readingAt: _readingAt, ...data} = pending;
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
        if (!saved.current) return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
            timer.current = undefined;
            save().catch(error => toast(message(error)));
        }, 500);
    }, [saved, save, toast]);

    function pause() {
        clearTimeout(timer.current);
        timer.current = undefined;
        return writes.get(bookId)?.catch(() => {});
    }

    useEffect(() => {
        const flush = () => {
            if (!timer.current) return;
            clearTimeout(timer.current);
            timer.current = undefined;
            save().catch(() => {});
        };
        window.addEventListener("pagehide", flush);
        return () => {
            window.removeEventListener("pagehide", flush);
            flush();
        };
    }, [save]);

    return {save, schedule, pause};
}
