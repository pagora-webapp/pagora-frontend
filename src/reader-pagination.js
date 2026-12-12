import {useCallback, useLayoutEffect, useRef, useState} from "react";
import {waitForReadingFonts} from "./reader-fonts.js";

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

function columnForLeft(left, origin, step) {
    return Math.max(0, Math.floor((left - origin + 0.5) / step));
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
        if (box.height) return columnForLeft(box.left, left, step);
    }
    return null;
}

function firstOffsetOnSpread(viewport, step, runs, column, from, to) {
    while (from < to) {
        const middle = Math.floor((from + to) / 2);
        if ((columnAt(viewport, step, runs, middle) ?? Infinity) < column) from = middle + 1;
        else to = middle;
    }
    return from;
}

export function lastTextColumn(range, origin, step, runs) {
    // Source offsets include hidden separators. Measure the last visible text
    // fragment instead of relying on the final source character having a box.
    for (let index = runs.length - 1; index >= 0; index--) {
        range.selectNodeContents(runs[index].node);
        const boxes = range.getClientRects();
        for (let fragment = boxes.length - 1; fragment >= 0; fragment--) {
            const box = boxes[fragment];
            if (box.width && box.height) return columnForLeft(box.left, origin, step);
        }
    }
    return 0;
}

function illustrationColumn(viewport, step, element) {
    const origin = viewport.getBoundingClientRect().left - viewport.scrollLeft;
    return columnForLeft(element.getBoundingClientRect().left, origin, step);
}

export function columnLayout(viewport, columns, content) {
    const {width, height} = columns.getBoundingClientRect();
    if (!width) return null;
    const {columnGap, columnCount} = getComputedStyle(columns);
    const breadth = Number(columnCount) || 1;
    const gap = parseFloat(columnGap) || 0;
    const step = (width + gap) / breadth;
    const {runs} = textRuns(content);
    const figures = [...content.querySelectorAll("[data-illustration]")];
    const origin = viewport.getBoundingClientRect().left - viewport.scrollLeft;
    const lastText = lastTextColumn(document.createRange(), origin, step, runs);
    const last = figures.reduce((page, image) => Math.max(page, illustrationColumn(viewport, step, image)), lastText);
    return {width, height, gap, breadth, step, last, runs, figures};
}

function startOfColumn(viewport, step, content, column) {
    if (!column) return {offset: 0, illustration: null};
    const {runs, length} = textRuns(content);
    const low = firstOffsetOnSpread(viewport, step, runs, column, 0, Math.max(0, length - 1));
    const figure = [...content.querySelectorAll("[data-illustration]")].find(element =>
        illustrationColumn(viewport, step, element) === column &&
        (Number(element.dataset.offset) <= low || (columnAt(viewport, step, runs, low) ?? -1) < column));
    const firstRun = runs.find(run => run.end > low);
    return figure ? {offset: Number(figure.dataset.offset), illustration: Number(figure.dataset.illustration)} :
        {offset: Math.max(low, firstRun?.start ?? 0), illustration: null};
}

export function useReadingPages(viewportRef, columnsRef, contentRef, anchor, {size, spacing, showMarks, cornerQuotes}, notes, turn,
    {fallbackFont, activateSystemFont}) {
    const [position, setPosition] = useState({page: 0, total: 1, breadth: 1, ready: false});
    const [fontProgress, setFontProgress] = useState(null);
    const layout = useRef({page: 0, total: 1, breadth: 1, step: 0});
    const speechPage = useRef(null);
    const fontsReady = useRef(false);
    const measure = useCallback(() => {
        const viewport = viewportRef.current;
        const columns = columnsRef.current;
        const content = contentRef.current;
        if (!viewport || !columns || !content) return;
        const measured = columnLayout(viewport, columns, content);
        if (!measured) return;
        const {width, height, gap, breadth, step, last, runs, figures} = measured;
        const total = last + 1;
        const figure = figures[anchor.current.illustration ?? -1];
        const target = anchor.current.column ?? (anchor.current.end ? last : figure ? illustrationColumn(viewport, step, figure) :
            anchor.current.offset === 0 ? 0 : columnAt(viewport, step, runs, anchor.current.offset) ?? last);
        const page = Math.floor(Math.min(last, target) / breadth) * breadth;
        const lastSpread = Math.floor(last / breadth) * breadth;
        viewport.style.setProperty("--reading-extent", `${Math.ceil(lastSpread * step + width)}px`);
        const geometry = {width, height, gap, key: `${width}:${height}:${gap}:${breadth}`};
        speechPage.current = null;
        layout.current = {page, total, breadth, step, geometry};
        viewport.scrollTo({left: page * step, behavior: "instant"});
        const ready = fontsReady.current;
        if (ready && anchor.current.column != null) {
            anchor.current = startOfColumn(viewport, step, content, page);
        }
        setPosition(previous => previous.page === page && previous.total === total && previous.geometry?.key === geometry.key && previous.ready === ready ? previous :
            {page, total, breadth, ready, geometry});
    }, [viewportRef, columnsRef, contentRef, anchor]);

    useLayoutEffect(() => {
        let frame;
        const schedule = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        };
        const observer = new ResizeObserver(schedule);
        observer.observe(viewportRef.current);
        const initial = () => {
            fontsReady.current = true;
            schedule();
        };
        let stopWaiting;
        if (fallbackFont) initial();
        else {
            document.fonts?.addEventListener("loadingdone", schedule);
            stopWaiting = waitForReadingFonts(columnsRef.current, initial, activateSystemFont, setFontProgress);
        }
        return () => {
            stopWaiting?.();
            document.fonts?.removeEventListener("loadingdone", schedule);
            observer.disconnect();
            cancelAnimationFrame(frame);
        };
    }, [measure, viewportRef, columnsRef, fallbackFont, activateSystemFont]);

    useLayoutEffect(measure, [measure, size, spacing, showMarks, cornerQuotes, notes, fallbackFont]);

    const moveTo = useCallback((destination, animateTurn) => {
        const {page, total, breadth, step, geometry} = layout.current;
        if (!step || destination === page || destination < 0 || destination >= total) return null;
        const viewport = viewportRef.current;
        const offset = startOfColumn(viewport, step, contentRef.current, destination);
        const animate = animateTurn && breadth === 2 && turn.begin(viewport, Math.sign(destination - page));
        layout.current = {...layout.current, page: destination};
        setPosition({page: destination, total, breadth, ready: true, geometry});
        const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
        viewport.scrollTo({left: destination * step, behavior: !animateTurn || breadth === 2 || reduceMotion ? "instant" : "smooth"});
        if (animate) turn.finish(viewport);
        return {...offset, page: destination + 1};
    }, [viewportRef, contentRef, turn]);

    const move = direction => {
        const {page, breadth} = layout.current;
        return moveTo(page + direction * breadth, true);
    };
    function jump(column) {
        const {breadth} = layout.current;
        return moveTo(Math.floor(column / breadth) * breadth, false);
    }
    function pageStart() {
        const {page, step} = layout.current;
        return step ? startOfColumn(viewportRef.current, step, contentRef.current, page).offset : null;
    }
    function followSentence({offset, end}, cursor = offset) {
        const {breadth, step} = layout.current;
        const viewport = viewportRef.current, content = contentRef.current;
        if (!step || !content || !viewport) return null;
        const cached = speechPage.current;
        if (cached?.offset === offset && cached.end === end && cursor >= cached.from && cursor < cached.to) {
            return moveTo(cached.page, false);
        }
        const {runs} = textRuns(content);
        const column = columnAt(viewport, step, runs, cursor);
        if (column === null) return null;
        const page = Math.floor(column / breadth) * breadth;
        speechPage.current = {offset, end, page,
            from: firstOffsetOnSpread(viewport, step, runs, page, offset, cursor),
            to: firstOffsetOnSpread(viewport, step, runs, page + breadth, cursor + 1, end)};
        return moveTo(page, false);
    }

    return {...position, move, jump, pageStart, followSentence, fontProgress};
}
