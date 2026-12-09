import {useCallback, useEffect, useRef} from "react";
import {api} from "./api";
import {message, useApp} from "./ui";

const writes = new Map();

export function useReadingProgress(path, bookId, chapter, anchor, saved) {
    const {session, toast} = useApp();
    const timer = useRef();
    const lastSent = useRef();

    const save = useCallback(({at = anchor.current.offset, illustration = anchor.current.illustration,
        page = anchor.current.page, finished} = {}) => {
        if (!session.user || (!saved.current && finished === undefined)) return Promise.resolve();
        const previous = writes.get(bookId) || Promise.resolve();
        const position = `${at}:${illustration}:${page}`;
        if (position === lastSent.current && finished === undefined) return previous;
        lastSent.current = position;
        const data = {chapter, offset: at, illustration, page};
        if (finished !== undefined) data.finished = finished;
        const write = previous.catch(() => {}).then(() =>
            api(path + "progress/", {method: "POST", data, keepalive: true}).catch(error => {
                if (lastSent.current === position) lastSent.current = undefined;
                throw error;
            }));
        writes.set(bookId, write);
        const clear = () => { if (writes.get(bookId) === write) writes.delete(bookId); };
        write.then(clear, clear);
        return write;
    }, [anchor, bookId, chapter, path, saved, session.user]);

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
