import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {paginationLoader} from "./offline-books";
import {waitForReadingFonts} from "./reader-fonts";
import {ChapterColumns} from "./reader-page-content";
import {columnLayout} from "./reader-pagination";

const layouts = new Map();

function pageCounts(key) {
    const existing = layouts.get(key);
    if (existing) return existing;
    const counts = new Map();
    if (layouts.size >= 16) layouts.delete(layouts.keys().next().value);
    layouts.set(key, counts);
    return counts;
}

export function bookFolio(chapters, counts, chapter, {page, breadth, total}) {
    let pages = 0, first = null, last = null;
    let missing = false;
    for (const item of chapters) {
        const count = item.number === chapter ? total : counts?.get(item.number);
        if (item.number === chapter && !missing) {
            first = pages + page + 1;
            last = pages + Math.min(page + breadth, total);
        }
        if (count === undefined) missing = true;
        else pages += count;
    }
    return {first, last, total: missing ? null : pages};
}

function PageProbe({job, dimensions, toc, cornerQuotes, fallbackFont, activateSystemFont}) {
    const viewport = useRef(null), columns = useRef(null), content = useRef(null);
    useLayoutEffect(() => {
        let frame;
        const finish = () => {
            frame = requestAnimationFrame(() => {
                const measured = columnLayout(viewport.current, columns.current, content.current);
                job.done(measured ? measured.last + 1 : null);
            });
        };
        let stopWaiting;
        if (fallbackFont) finish();
        else stopWaiting = waitForReadingFonts(columns.current, finish, activateSystemFont);
        return () => { stopWaiting?.(); cancelAnimationFrame(frame); };
    }, [job, dimensions.key, cornerQuotes, fallbackFont, activateSystemFont]);
    return <div className="reader-page-viewport reader-pagination-probe" ref={viewport} aria-hidden="true"
        style={{width: dimensions.width, height: dimensions.height, "--reader-page-height": `${dimensions.height}px`}}>
        <ChapterColumns columnsRef={columns} contentRef={content} chapter={job.chapter} toc={toc}
            cornerQuotes={cornerQuotes} measuring/>
    </div>;
}

export function useBookPagination({owner, path, chapters, toc, chapter, status, settings, fallbackFont, activateSystemFont}) {
    const {ready, geometry, total} = status;
    const {size, spacing, cornerQuotes} = settings;
    const key = ready ? JSON.stringify([owner, path, geometry.key, size, spacing, cornerQuotes, fallbackFont]) : null;
    const [job, setJob] = useState(null);
    const [retry, setRetry] = useState(0);
    const [, refresh] = useState(0);

    useLayoutEffect(() => {
        if (key && chapters.some(item => item.number === chapter)) pageCounts(key).set(chapter, total);
    }, [key, chapters, chapter, total]);

    useEffect(() => {
        const resume = () => setRetry(value => value + 1);
        window.addEventListener("online", resume);
        return () => window.removeEventListener("online", resume);
    }, []);

    useEffect(() => {
        if (!key) return;
        const counts = pageCounts(key);
        const remaining = chapters.filter(item => !counts.has(item.number));
        if (!remaining.length) return;
        const controller = new AbortController();
        const {signal} = controller;
        async function measure() {
            const load = await paginationLoader(owner, path);
            for (const item of remaining) {
                if (signal.aborted) break;
                try {
                    const body = await load(item.number, signal);
                    if (signal.aborted) break;
                    const count = await new Promise(resolve => {
                        const cancel = () => resolve(null);
                        signal.addEventListener("abort", cancel, {once: true});
                        setJob({key, chapter: body, done: value => {
                            signal.removeEventListener("abort", cancel);
                            resolve(value);
                        }});
                    });
                    if (count && !signal.aborted) {
                        counts.set(item.number, count);
                        refresh(value => value + 1);
                    }
                } catch { /* Keep the exact counts from the other sections. */ }
            }
            if (!signal.aborted) setJob(null);
        }
        measure().catch(() => {});
        return () => controller.abort();
    }, [chapters, key, owner, path, retry]);

    return {
        folio: bookFolio(chapters, key ? layouts.get(key) : null, chapter, status),
        locationFor(number) {
            const counts = key && layouts.get(key);
            if (!counts || !Number.isSafeInteger(number) || number < 1) return null;
            let page = number - 1;
            for (const item of chapters) {
                const count = item.number === chapter ? total : counts.get(item.number);
                if (count === undefined) return null;
                if (page < count) return {chapter: item.number, column: page};
                page -= count;
            }
            return null;
        },
        probe: key && job?.key === key && <PageProbe job={job} dimensions={geometry} toc={toc} cornerQuotes={cornerQuotes}
            fallbackFont={fallbackFont} activateSystemFont={activateSystemFont}/>,
    };
}
