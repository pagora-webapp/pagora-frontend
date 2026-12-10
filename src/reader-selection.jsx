import {useCallback, useEffect, useRef, useState} from "react";
import {offsetAtPoint, sentenceAt, textCaretAtPoint} from "./reader-text";
import {Icon} from "./ui";

function rangeAtOffsets(root, start, end) {
    if (start < 0 || end <= start) return null;
    const range = document.createRange();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let index = 0, node;
    while ((node = walker.nextNode())) {
        const letters = Array.from(node.data);
        const next = index + letters.length;
        if (index <= start && start < next) range.setStart(node, letters.slice(0, start - index).join("").length);
        if (index < end && end <= next) {
            range.setEnd(node, letters.slice(0, end - index).join("").length);
            return range;
        }
        index = next;
    }
    return null;
}

function visibleArea(viewport) {
    const {left, right, top, bottom} = viewport.getBoundingClientRect();
    return {left: Math.max(0, left), right: Math.min(innerWidth, right),
        top: Math.max(0, top), bottom: Math.min(innerHeight, bottom)};
}

function endpoint(range, edge, fallback, area) {
    const caret = range.cloneRange();
    caret.collapse(edge === "start");
    const rect = caret.getBoundingClientRect();
    const sameLine = rect.height && rect.bottom > fallback.top && rect.top < fallback.bottom;
    const x = sameLine ? rect.left : edge === "start" ? fallback.left : fallback.right;
    const {top, bottom} = sameLine ? rect : fallback;
    return x >= area.left - 1 && x <= area.right + 1 && top < area.bottom && bottom > area.top ?
        {x, y: (top + bottom) / 2, bottom: Math.min(bottom, area.bottom)} : null;
}

function textRects(range) {
    if (range.commonAncestorContainer.nodeType === Node.TEXT_NODE) return [...range.getClientRects()];
    const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
    const fragment = document.createRange();
    const rects = [];
    if (range.startContainer.nodeType === Node.TEXT_NODE) walker.currentNode = range.startContainer;
    let node = walker.currentNode.nodeType === Node.TEXT_NODE ? walker.currentNode : walker.nextNode();
    while (node && range.comparePoint(node, 0) <= 0) {
        if (range.intersectsNode(node)) {
            const start = node === range.startContainer ? range.startOffset : 0;
            const end = node === range.endContainer ? range.endOffset : node.length;
            if (start < end) {
                // A complete paragraph also returns its block rectangle. Measure only the selected text.
                fragment.setStart(node, start);
                fragment.setEnd(node, end);
                rects.push(...fragment.getClientRects());
            }
        }
        node = walker.nextNode();
    }
    return rects;
}

function captureRange(content, viewport, range, native) {
    if (!range || range.collapsed || !content?.contains(range.startContainer) || !content.contains(range.endContainer)) return null;
    const quote = range.toString();
    if (!quote.trim()) return null;
    const area = visibleArea(viewport);
    const rects = textRects(range).filter(rect => rect.height && rect.width);
    const boxes = [];
    for (const rect of rects) {
        const left = Math.max(rect.left, area.left), right = Math.min(rect.right, area.right);
        const top = Math.max(rect.top, area.top), bottom = Math.min(rect.bottom, area.bottom);
        if (right <= left || bottom <= top) continue;
        boxes.push({left, right, top, bottom, width: right - left, height: bottom - top});
    }
    if (!boxes.length) return null;
    const prefix = document.createRange();
    prefix.selectNodeContents(content);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = Array.from(prefix.toString()).length;
    return {range: range.cloneRange(), start, end: start + Array.from(quote).length, quote, boxes, native,
        handles: {start: endpoint(range, "start", rects[0], area), end: endpoint(range, "end", rects.at(-1), area)}};
}

export function useReaderSelection(content, viewport) {
    const [selection, renderSelection] = useState(null);
    const [dragging, setDragging] = useState(false);
    const current = useRef(null);
    const drag = useRef(null);

    const update = useCallback(value => {
        current.current = value;
        renderSelection(value);
    }, []);

    const clear = useCallback(() => {
        const native = window.getSelection();
        if (native?.rangeCount && content.current?.contains(native.getRangeAt(0).commonAncestorContainer)) native.removeAllRanges();
        drag.current = null;
        setDragging(false);
        update(null);
    }, [content, update]);

    useEffect(() => {
        function captureNative() {
            if (drag.current || current.current?.native === false || matchMedia("(pointer: coarse)").matches) return;
            const native = window.getSelection();
            const range = native?.rangeCount ? native.getRangeAt(0) : null;
            update(captureRange(content.current, viewport.current, range, true));
        }
        function dismiss(event) {
            if (current.current && !event.target.closest?.(".reader-page-viewport, .reader-selection")) clear();
        }
        document.addEventListener("selectionchange", captureNative);
        document.addEventListener("pointerdown", dismiss);
        window.addEventListener("resize", clear);
        window.addEventListener("scroll", clear);
        return () => {
            document.removeEventListener("selectionchange", captureNative);
            document.removeEventListener("pointerdown", dismiss);
            window.removeEventListener("resize", clear);
            window.removeEventListener("scroll", clear);
        };
    }, [content, viewport, clear, update]);

    function selectSentence(x, y) {
        const paragraph = document.elementFromPoint(x, y)?.closest(".reader-paragraph");
        if (!paragraph || !content.current?.contains(paragraph)) return false;
        const point = offsetAtPoint(paragraph, x, y);
        const sentence = point !== null && sentenceAt(paragraph.textContent, point);
        if (!sentence) return false;
        const range = rangeAtOffsets(paragraph, sentence.start, sentence.end);
        const value = captureRange(content.current, viewport.current, range, false);
        if (!value) return false;
        window.getSelection()?.removeAllRanges();
        update(value);
        return true;
    }

    function commit(range, edge) {
        const value = captureRange(content.current, viewport.current, range, current.current.native);
        if (!value?.handles[edge]) return;
        if (value.native) {
            const native = window.getSelection();
            native.removeAllRanges();
            native.addRange(range);
        }
        update(value);
    }

    function startDrag(event, edge) {
        if (!event.isPrimary || event.button !== 0 || drag.current) return;
        event.preventDefault();
        const {x, y} = current.current.handles[edge];
        drag.current = {edge, pointer: event.pointerId, dx: event.clientX - x, dy: event.clientY - y};
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
    }

    function moveDrag(event) {
        const active = drag.current;
        if (!active || active.pointer !== event.pointerId || !current.current) return;
        const area = visibleArea(viewport.current);
        const x = Math.min(area.right - 1, Math.max(area.left + 1, event.clientX - active.dx));
        const y = Math.min(area.bottom - 1, Math.max(area.top + 1, event.clientY - active.dy));
        const caret = textCaretAtPoint(content.current, x, y);
        if (!caret?.node.parentElement.closest(".reader-paragraph")) return;
        const range = current.current.range.cloneRange();
        if (active.edge === "start") range.setStart(caret.node, caret.offset);
        else range.setEnd(caret.node, caret.offset);
        commit(range, active.edge);
    }

    function endDrag(event) {
        if (drag.current?.pointer !== event.pointerId) return;
        drag.current = null;
        setDragging(false);
    }

    function adjustKey(event, edge) {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const {start, end} = current.current;
        const offset = current.current[edge] + (event.key === "ArrowLeft" ? -1 : 1);
        const range = edge === "start" ? rangeAtOffsets(content.current, offset, end) :
            rangeAtOffsets(content.current, start, offset);
        commit(range, edge);
    }

    return {selection, clear, selectSentence, dragging, startDrag, moveDrag, endDrag, adjustKey};
}

const actions = [
    ["copy", "copy", "复制"], ["highlight", "note", "划线"], ["note", "feed", "写想法"],
    ["share", "share", "分享书摘"], ["listen", "headphones", "从这里听"],
];

export function SelectionToolbar({controls, onSelect, signedIn}) {
    const {selection, clear, dragging, startDrag, moveDrag, endDrag, adjustKey} = controls;
    if (!selection) return null;
    const {boxes, handles, native} = selection;
    const available = signedIn ? actions : actions.slice(0, 1);
    const first = boxes[0], last = boxes.at(-1);
    const below = first.top < 85 && last.bottom + 92 < innerHeight;
    const box = below ? last : first;
    return <div className="reader-selection" data-dragging={dragging}>
        {!native && <div className="selection-highlights" aria-hidden="true">
            {boxes.map((rect, index) => <span className="selection-highlight" key={index}
                style={{left: rect.left, top: rect.top, width: rect.width, height: rect.height}}/>)}
        </div>}
        {Object.entries(handles).map(([edge, point]) => point && <button key={edge} type="button"
            className="selection-handle" data-edge={edge} aria-label={edge === "start" ? "调整选区起点" : "调整选区终点"}
            aria-keyshortcuts="ArrowLeft ArrowRight" style={{left: point.x, top: point.bottom}}
            onPointerDown={event => startDrag(event, edge)} onPointerMove={moveDrag} onPointerUp={endDrag}
            onLostPointerCapture={endDrag} onPointerCancel={endDrag} onKeyDown={event => adjustKey(event, edge)}/>)}
        <div className="selection-toolbar" role="group" aria-label="所选正文" data-below={below} data-copy-only={!signedIn}
            style={{"--selection-x": `${box.left + box.width / 2}px`, top: below ? box.bottom + 26 : Math.max(62, box.top - 9)}}>
            {available.map(([kind, icon, label]) => <button key={kind} type="button"
                onPointerDown={event => { if (event.pointerType === "mouse") event.preventDefault(); }}
                onClick={() => { clear(); onSelect(selection, kind); }}><Icon name={icon} size={17}/> {label}</button>)}
        </div>
    </div>;
}
