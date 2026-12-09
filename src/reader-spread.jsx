import {useEffect, useRef, useState} from "react";
import {PageText} from "./reader-page-content";
import {Icon} from "./ui";

export const twoPageQuery = "(min-width: 980px) and (hover: hover) and (pointer: fine)";

function captureSelection(content) {
    const selected = window.getSelection();
    if (!selected || selected.isCollapsed || !selected.rangeCount) return null;
    const range = selected.getRangeAt(0);
    if (!content?.contains(range.startContainer) || !content.contains(range.endContainer)) return null;
    const quote = range.toString();
    if (!quote.trim()) return null;
    const prefix = document.createRange();
    prefix.selectNodeContents(content);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = Array.from(prefix.toString()).length;
    const rect = range.getBoundingClientRect();
    return {start, end: start + Array.from(quote).length, quote,
        left: Math.max(105, Math.min(window.innerWidth - 105, rect.left + rect.width / 2)),
        top: Math.max(55, rect.top - 10)};
}

function selectSentenceAt(content, x, y) {
    const selection = window.getSelection();
    if (!content || !selection?.isCollapsed) return;
    const caret = document.caretPositionFromPoint?.(x, y) ?? document.caretRangeFromPoint?.(x, y);
    const node = caret?.offsetNode ?? caret?.startContainer;
    const paragraph = node?.parentElement?.closest(".reader-paragraph");
    if (node?.nodeType !== Node.TEXT_NODE || !paragraph || !content.contains(paragraph)) return;

    const text = paragraph.textContent;
    if (!text.trim()) return;
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    range.setEnd(node, caret.offset ?? caret.startOffset);
    const at = Math.min(range.toString().length, text.length - 1);
    const segment = Intl.Segmenter ? new Intl.Segmenter(undefined, {granularity: "sentence"}).segment(text).containing(at) : null;
    const start = segment?.index ?? 0;
    const end = start + (segment?.segment ?? text).length;
    if (end - start > 800) return;

    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    let offset = 0;
    let part;
    while ((part = walker.nextNode())) {
        const next = offset + part.length;
        if (offset <= start && start < next) range.setStart(part, start - offset);
        if (offset < end && end <= next) {
            range.setEnd(part, end - offset);
            selection.removeAllRanges();
            selection.addRange(range);
            return;
        }
        offset = next;
    }
}

function SelectionToolbar({content, onSelect}) {
    const [selection, setSelection] = useState(null);
    const press = useRef(null);
    useEffect(() => {
        let frame;
        const select = () => {
            if (!press.current) setSelection(captureSelection(content.current));
        };
        const afterTouch = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(select);
        };
        document.addEventListener("selectionchange", select);
        document.addEventListener("touchend", afterTouch, {passive: true});
        return () => {
            cancelAnimationFrame(frame);
            document.removeEventListener("selectionchange", select);
            document.removeEventListener("touchend", afterTouch);
        };
    }, [content]);

    function save(value, kind) {
        window.getSelection()?.removeAllRanges();
        setSelection(null);
        onSelect(value, kind);
    }

    function release(event) {
        if (press.current?.pointerId !== event.pointerId) return;
        press.current = null;
        setSelection(captureSelection(content.current));
    }

    function action(kind, icon, label) {
        return <button type="button" onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            press.current = {pointerId: event.pointerId, selection};
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
        }} onPointerUp={event => {
            const pending = press.current;
            if (pending?.pointerId !== event.pointerId) return;
            const {left, right, top, bottom} = event.currentTarget.getBoundingClientRect();
            if (event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom) {
                press.current = null;
                save(pending.selection, kind);
            } else release(event);
        }} onLostPointerCapture={release} onPointerCancel={release}
            onClick={event => { if (event.detail === 0) save(selection, kind); }}>
            <Icon name={icon} size={17}/> {label}
        </button>;
    }

    return selection && <div className="selection-toolbar" role="group" aria-label="所选正文"
        style={{left: selection.left, top: selection.top}}>
        {action("highlight", "note", "划线")}
        {action("note", "feed", "写想法")}
    </div>;
}

function usePageInteraction(flip, showMenu, content) {
    const touch = useRef(null);
    const lastGesture = useRef(0);
    const selectionTimer = useRef();
    useEffect(() => () => clearTimeout(selectionTimer.current), []);
    useEffect(() => {
        const keyboard = event => {
            if (event.defaultPrevented || document.querySelector("dialog[open]") || event.altKey || event.ctrlKey ||
                event.metaKey || event.shiftKey || event.target.closest?.("input, textarea, select, [contenteditable]") ||
                !window.getSelection()?.isCollapsed) return;
            const direction = ["ArrowRight", "PageDown"].includes(event.key) ? 1 :
                ["ArrowLeft", "PageUp"].includes(event.key) ? -1 : 0;
            if (direction) {
                event.preventDefault();
                flip(direction);
            }
        };
        document.addEventListener("keydown", keyboard);
        return () => document.removeEventListener("keydown", keyboard);
    }, [flip]);

    return {
        onTouchStart(event) {
            clearTimeout(selectionTimer.current);
            const point = event.touches[0];
            touch.current = event.touches.length === 1 && window.getSelection()?.isCollapsed ?
                {x: point.clientX, y: point.clientY, at: performance.now(), moving: false} : null;
        },
        onTouchMove(event) {
            const start = touch.current;
            const point = event.touches[0];
            if (!start || start.moving || event.touches.length !== 1 || performance.now() - start.at >= 450) return;
            start.moving = Math.hypot(point.clientX - start.x, point.clientY - start.y) > 10;
        },
        onTouchCancel() { touch.current = null; },
        onTouchEnd(event) {
            const start = touch.current;
            touch.current = null;
            const point = event.changedTouches[0];
            if (!start || !point || event.touches.length || !window.getSelection()?.isCollapsed) return;
            const dx = point.clientX - start.x, dy = point.clientY - start.y;
            const duration = performance.now() - start.at;
            if (duration >= 450 && !start.moving) {
                lastGesture.current = performance.now();
                if (Math.hypot(dx, dy) < 12) {
                    selectionTimer.current = setTimeout(() => selectSentenceAt(content.current, start.x, start.y), 80);
                }
                return;
            }
            if (Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(dy) * 1.5 && duration < 850) {
                lastGesture.current = performance.now();
                flip(dx < 0 ? 1 : -1);
            }
        },
        onClick(event) {
            if (matchMedia(twoPageQuery).matches || event.target.closest("mark, a, button") ||
                !window.getSelection()?.isCollapsed || (lastGesture.current && performance.now() - lastGesture.current < 450)) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const ratio = (event.clientX - rect.left) / rect.width;
            if (ratio > .32 && ratio < .68) showMenu();
        },
    };
}

function Folio({page, total, breadth, ready, showMenu}) {
    const last = Math.min(page + breadth, total);
    const current = last === page + 1 ? String(last) : `${page + 1}–${last}`;
    return <footer className="reader-folio">
        <span className="reader-page-counter" aria-hidden="true">{ready && `${current} / ${total}`}</span>
        <span className="reader-page-announcement" role="status">{ready && `本节第 ${current} 页，共 ${total} 页`}</span>
        <button type="button" className="icon-button reader-menu-trigger" aria-label="阅读菜单"
            aria-haspopup="dialog" onClick={showMenu}><Icon name="more" size={19}/></button>
    </footer>;
}

export function ReadingSpread({book, chapter, sectionContext, leadWithSourceHeading, status,
    viewport, columns, content, rows, settings, path, focusNote, flip, showMenu, select, previous, next}) {
    const {page, total, breadth, ready} = status;
    const gestures = usePageInteraction(flip, showMenu, content);
    const canGoBack = ready && (previous || page > 0);
    const canGoForward = ready && (next || page + breadth < total);
    return <div className="reading-frame">
        <header className="reader-running-head">{book.title}</header>
        <article className="reading-paper" aria-busy={!ready}>
            <button type="button" className="reader-turn reader-turn-previous icon-button" aria-label="上一页"
                disabled={!canGoBack} onClick={() => flip(-1)}><Icon name="prev" size={22}/></button>
            <div className="reader-page-viewport" ref={viewport} data-ready={ready} data-spread={breadth} {...gestures}>
                {!ready && <p className="reader-page-loading" role="status">正在排版本节…</p>}
                <div className="reader-scroll-extent" aria-hidden="true"/>
                <div className="reader-page-columns" ref={columns}>
                    {chapter.text && <header className={leadWithSourceHeading ? "chapter-header-compact" : undefined}>
                        {sectionContext && <p className="chapter-context">{sectionContext}</p>}
                        {!leadWithSourceHeading && <h1>{chapter.title}</h1>}
                    </header>}
                    <PageText chapter={chapter} leadWithSourceHeading={leadWithSourceHeading} notes={rows}
                        contentRef={content} showMarks={settings.showMarks} focus={focusNote} path={path} viewport={viewport} ready={ready}/>
                </div>
            </div>
            <button type="button" className="reader-turn reader-turn-next icon-button" aria-label="下一页"
                disabled={!canGoForward} onClick={() => flip(1)}><Icon name="next" size={22}/></button>
        </article>
        <Folio {...status} showMenu={showMenu}/>
        <SelectionToolbar content={content} onSelect={select}/>
    </div>;
}
