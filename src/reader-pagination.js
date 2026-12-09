import {useCallback, useLayoutEffect, useRef, useState} from "react";

function textRuns(content) {
    const runs = [];
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    let end = 0, node;
    while ((node = walker.nextNode())) {
        const characters = Array.from(node.data);
        const start = end;
        end += characters.length;
        if (characters.length && !node.parentElement?.classList.contains("reader-separator")) {
            runs.push({node, characters, start, end});
        }
    }
    return {runs, length: end};
}

function columnAt(viewport, width, runs, offset) {
    if (offset <= 0) return 0;
    const range = document.createRange();
    const left = viewport.getBoundingClientRect().left - viewport.scrollLeft;
    for (const run of runs) {
        if (run.end <= offset) continue;
        const index = Math.max(0, offset - run.start);
        const start = run.characters.slice(0, index).join("").length;
        range.setStart(run.node, start);
        range.setEnd(run.node, start + run.characters[index].length);
        const box = range.getBoundingClientRect();
        if (box.height) return Math.max(0, Math.floor((box.left - left + 0.5) / width));
    }
    return Math.max(0, Math.round(viewport.scrollWidth / width) - 1);
}

function startOfColumn(viewport, width, content, column) {
    if (!column) return 0;
    const {runs, length} = textRuns(content);
    let low = 0, high = Math.max(0, length - 1);
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (columnAt(viewport, width, runs, middle) < column) low = middle + 1;
        else high = middle;
    }
    return low;
}

export function useReadingPages(viewportRef, columnsRef, contentRef, offsetRef, {size, spacing, showMarks}, notes) {
    const [position, setPosition] = useState({page: 0, total: 1});
    const layout = useRef({page: 0, total: 1, width: 0});
    const measure = useCallback(() => {
        const viewport = viewportRef.current;
        const columns = columnsRef.current;
        const content = contentRef.current;
        if (!viewport || !columns || !content) return;
        const width = columns.getBoundingClientRect().width;
        if (!width) return;
        const total = Math.max(1, Math.round(viewport.scrollWidth / width));
        const {runs} = textRuns(content);
        const page = Math.min(total - 1, columnAt(viewport, width, runs, offsetRef.current));
        layout.current = {page, total, width};
        viewport.scrollTo({left: page * width, behavior: "instant"});
        setPosition(previous => previous.page === page && previous.total === total ? previous : {page, total});
    }, [viewportRef, columnsRef, contentRef, offsetRef]);

    useLayoutEffect(() => {
        let frame;
        const schedule = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        };
        const observer = new ResizeObserver(schedule);
        observer.observe(viewportRef.current);
        document.fonts?.addEventListener("loadingdone", schedule);
        return () => {
            observer.disconnect();
            document.fonts?.removeEventListener("loadingdone", schedule);
            cancelAnimationFrame(frame);
        };
    }, [measure, viewportRef]);

    useLayoutEffect(measure, [measure, size, spacing, showMarks, notes]);

    const move = useCallback(direction => {
        const {page, total, width} = layout.current;
        const destination = page + direction;
        if (!width || destination < 0 || destination >= total) return null;
        const viewport = viewportRef.current;
        const offset = startOfColumn(viewport, width, contentRef.current, destination);
        layout.current = {page: destination, total, width};
        setPosition({page: destination, total});
        const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
        viewport.scrollTo({left: destination * width, behavior: reduceMotion ? "instant" : "smooth"});
        return offset;
    }, [viewportRef, contentRef]);

    return {...position, move};
}
