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

function columnAt(viewport, step, runs, offset) {
    const range = document.createRange();
    const left = viewport.getBoundingClientRect().left - viewport.scrollLeft;
    for (const run of runs) {
        if (run.end <= offset) continue;
        const index = Math.max(0, offset - run.start);
        const start = run.characters.slice(0, index).join("").length;
        range.setStart(run.node, start);
        range.setEnd(run.node, start + run.characters[index].length);
        const box = range.getBoundingClientRect();
        if (box.height) return Math.max(0, Math.floor((box.left - left + 0.5) / step));
    }
    return null;
}

function illustrationColumn(viewport, step, element) {
    const left = element.getBoundingClientRect().left - viewport.getBoundingClientRect().left + viewport.scrollLeft;
    return Math.max(0, Math.floor((left + 0.5) / step));
}

function startOfColumn(viewport, step, content, column) {
    if (!column) return {offset: 0, illustration: null};
    const {runs, length} = textRuns(content);
    let low = 0, high = Math.max(0, length - 1);
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if ((columnAt(viewport, step, runs, middle) ?? Infinity) < column) low = middle + 1;
        else high = middle;
    }
    const figure = [...content.querySelectorAll("[data-illustration]")].find(element =>
        illustrationColumn(viewport, step, element) === column &&
        (Number(element.dataset.offset) <= low || (columnAt(viewport, step, runs, low) ?? -1) < column));
    const firstRun = runs.find(run => run.end > low);
    return figure ? {offset: Number(figure.dataset.offset), illustration: Number(figure.dataset.illustration)} :
        {offset: Math.max(low, firstRun?.start ?? 0), illustration: null};
}

export function useReadingPages(viewportRef, columnsRef, contentRef, anchor, {size, spacing, showMarks, cornerQuotes}, notes, turn) {
    const [position, setPosition] = useState({page: 0, total: 1, breadth: 1, ready: false});
    const layout = useRef({page: 0, total: 1, breadth: 1, step: 0});
    const fontsReady = useRef(false);
    const measure = useCallback(() => {
        const viewport = viewportRef.current;
        const columns = columnsRef.current;
        const content = contentRef.current;
        if (!viewport || !columns || !content) return;
        const width = columns.getBoundingClientRect().width;
        if (!width) return;
        const {columnGap, columnCount} = getComputedStyle(columns);
        const breadth = Number(columnCount) || 1;
        const step = (width + (parseFloat(columnGap) || 0)) / breadth;
        const {runs, length} = textRuns(content);
        const figures = [...content.querySelectorAll("[data-illustration]")];
        const lastText = columnAt(viewport, step, runs, length - 1) ?? 0;
        const last = figures.reduce((page, image) => Math.max(page, illustrationColumn(viewport, step, image)), lastText);
        const total = last + 1;
        const figure = figures[anchor.current.illustration ?? -1];
        const target = anchor.current.end ? last : figure ? illustrationColumn(viewport, step, figure) :
            anchor.current.offset === 0 ? 0 : columnAt(viewport, step, runs, anchor.current.offset) ?? last;
        const page = Math.floor(Math.min(last, target) / breadth) * breadth;
        const lastSpread = Math.floor(last / breadth) * breadth;
        viewport.style.setProperty("--reading-extent", `${Math.ceil(lastSpread * step + width)}px`);
        layout.current = {page, total, breadth, step};
        viewport.scrollTo({left: page * step, behavior: "instant"});
        const ready = fontsReady.current;
        setPosition(previous => previous.page === page && previous.total === total && previous.breadth === breadth && previous.ready === ready ? previous :
            {page, total, breadth, ready});
    }, [viewportRef, columnsRef, contentRef, anchor]);

    useLayoutEffect(() => {
        let frame, active = true;
        const schedule = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        };
        const observer = new ResizeObserver(schedule);
        observer.observe(viewportRef.current);
        document.fonts?.addEventListener("loadingdone", schedule);
        const initial = () => {
            if (active) {
                fontsReady.current = true;
                schedule();
            }
        };
        if (document.fonts) document.fonts.ready.then(initial);
        else initial();
        return () => {
            active = false;
            observer.disconnect();
            document.fonts?.removeEventListener("loadingdone", schedule);
            cancelAnimationFrame(frame);
        };
    }, [measure, viewportRef]);

    useLayoutEffect(measure, [measure, size, spacing, showMarks, cornerQuotes, notes]);

    const move = useCallback(direction => {
        const {page, total, breadth, step} = layout.current;
        const destination = page + direction * breadth;
        if (!step || destination < 0 || destination >= total) return null;
        const viewport = viewportRef.current;
        const offset = startOfColumn(viewport, step, contentRef.current, destination);
        const animate = breadth === 2 && turn.begin(viewport, direction);
        layout.current = {page: destination, total, breadth, step};
        setPosition({page: destination, total, breadth, ready: true});
        const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
        viewport.scrollTo({left: destination * step, behavior: breadth === 2 || reduceMotion ? "instant" : "smooth"});
        if (animate) turn.finish(viewport);
        return {...offset, page: destination + 1};
    }, [viewportRef, contentRef, turn]);

    return {...position, move};
}
