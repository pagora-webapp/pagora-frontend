import {useEffect, useRef, useState} from "react";
import {PageText} from "./reader-page-content";
import {Icon} from "./ui";

export const twoPageQuery = "(min-width: 980px) and (hover: hover) and (pointer: fine)";

function captureRange(content, range, touch = false) {
    if (!range || range.collapsed || !content?.contains(range.startContainer) || !content.contains(range.endContainer)) return null;
    const quote = range.toString();
    if (!quote.trim()) return null;
    const prefix = document.createRange();
    prefix.selectNodeContents(content);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = Array.from(prefix.toString()).length;
    const boxes = [...range.getClientRects()].filter(rect => rect.height && rect.width &&
        rect.right > 0 && rect.left < innerWidth && rect.bottom > 0 && rect.top < innerHeight);
    if (!boxes.length) return null;
    return {start, end: start + Array.from(quote).length, quote, box: boxes[0], highlights: touch ? boxes : []};
}

function captureSelection(content) {
    const selected = window.getSelection();
    return captureRange(content, selected?.rangeCount ? selected.getRangeAt(0) : null);
}

function sentenceAt(content, x, y) {
    const caret = document.caretPositionFromPoint?.(x, y) ?? document.caretRangeFromPoint?.(x, y);
    const node = caret?.offsetNode ?? caret?.startContainer;
    const paragraph = node?.parentElement?.closest(".reader-paragraph");
    if (node?.nodeType !== Node.TEXT_NODE || !paragraph || !content?.contains(paragraph)) return null;
    const text = paragraph.textContent;
    if (!text.trim()) return null;
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    range.setEnd(node, caret.offset ?? caret.startOffset);
    const at = Math.min(range.toString().length, text.length - 1);
    const segment = Intl.Segmenter ? new Intl.Segmenter("zh", {granularity: "sentence"}).segment(text).containing(at) : null;
    const start = segment?.index ?? Math.max(0, at - 35);
    const end = Math.min(start + (segment?.segment.length ?? 70), start + 400, text.length);
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    let offset = 0, part;
    while ((part = walker.nextNode())) {
        const next = offset + part.length;
        if (offset <= start && start < next) range.setStart(part, start - offset);
        if (offset < end && end <= next) {
            range.setEnd(part, end - offset);
            return captureRange(content, range, true);
        }
        offset = next;
    }
    return null;
}

const actions = [
    ["copy", "copy", "复制"], ["highlight", "note", "划线"], ["note", "feed", "写想法"], ["share", "share", "分享书摘"],
];

function SelectionToolbar({selection, clear, onSelect}) {
    if (!selection) return null;
    const {box, highlights} = selection;
    const below = box.top < 95;
    return <>
        {highlights.map((rect, index) => <span className="selection-highlight" key={index} aria-hidden="true"
            style={{left: rect.left, top: rect.top, width: rect.width, height: rect.height}}/>)}
        <div className="selection-toolbar" role="group" aria-label="所选正文" data-below={below}
            style={{"--selection-x": `${box.left + box.width / 2}px`, top: below ? box.bottom + 9 : box.top - 9}}>
            {actions.map(([kind, icon, label]) => <button key={kind} type="button"
                onPointerDown={event => { if (event.pointerType === "mouse") event.preventDefault(); }}
                onClick={() => { clear(); onSelect(selection, kind); }}><Icon name={icon} size={17}/> {label}</button>)}
        </div>
    </>;
}

function usePageInteraction(flip, showMenu, content) {
    const touch = useRef(null);
    const lastGesture = useRef(0);
    const timer = useRef();
    const [selection, setSelection] = useState(null);
    const clear = () => {
        window.getSelection()?.removeAllRanges();
        setSelection(null);
    };

    useEffect(() => {
        function select() {
            if (!matchMedia("(pointer: coarse)").matches) setSelection(captureSelection(content.current));
        }
        const dismiss = event => {
            if (!event.target.closest?.(".reader-page-viewport, .selection-toolbar")) setSelection(null);
        };
        const resize = () => setSelection(null);
        document.addEventListener("selectionchange", select);
        document.addEventListener("pointerdown", dismiss);
        window.addEventListener("resize", resize);
        return () => {
            clearTimeout(timer.current);
            document.removeEventListener("selectionchange", select);
            document.removeEventListener("pointerdown", dismiss);
            window.removeEventListener("resize", resize);
        };
    }, [content]);
    useEffect(() => {
        const keyboard = event => {
            if (event.defaultPrevented || document.querySelector("dialog[open]") || event.altKey || event.ctrlKey ||
                event.metaKey || event.shiftKey || event.target.closest?.("input, textarea, select, [contenteditable]")) return;
            if (event.key === "Escape") return clear();
            if (selection || !window.getSelection()?.isCollapsed) return;
            const direction = ["ArrowRight", "PageDown"].includes(event.key) ? 1 :
                ["ArrowLeft", "PageUp"].includes(event.key) ? -1 : 0;
            if (direction) {
                event.preventDefault();
                flip(direction);
            }
        };
        document.addEventListener("keydown", keyboard);
        return () => document.removeEventListener("keydown", keyboard);
    }, [flip, selection]);

    const gestures = {
        onContextMenu(event) {
            if (touch.current || matchMedia("(pointer: coarse)").matches) event.preventDefault();
        },
        onTouchStart(event) {
            clearTimeout(timer.current);
            const point = event.touches[0];
            if (event.touches.length !== 1) {
                touch.current = null;
                return;
            }
            const origin = {x: point.clientX, y: point.clientY, at: performance.now(), selected: false};
            touch.current = origin;
            if (!event.target.closest?.(".reader-paragraph")) return;
            timer.current = setTimeout(() => {
                const value = sentenceAt(content.current, origin.x, origin.y);
                if (value) {
                    origin.selected = true;
                    lastGesture.current = performance.now();
                    setSelection(value);
                }
            }, 450);
        },
        onTouchMove(event) {
            const origin = touch.current;
            const point = event.touches[0];
            if (!origin || event.touches.length !== 1 || Math.hypot(point.clientX - origin.x, point.clientY - origin.y) > 10) {
                clearTimeout(timer.current);
            }
        },
        onTouchCancel() {
            clearTimeout(timer.current);
            touch.current = null;
        },
        onTouchEnd(event) {
            clearTimeout(timer.current);
            const origin = touch.current;
            touch.current = null;
            const point = event.changedTouches[0];
            if (!origin || !point || event.touches.length) return;
            if (origin.selected) {
                lastGesture.current = performance.now();
                return;
            }
            const dx = point.clientX - origin.x, dy = point.clientY - origin.y;
            if (Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(dy) * 1.5 && performance.now() - origin.at < 850) {
                lastGesture.current = performance.now();
                clear();
                flip(dx < 0 ? 1 : -1);
            }
        },
        onClick(event) {
            if (lastGesture.current && performance.now() - lastGesture.current < 500) return;
            if (selection && matchMedia("(pointer: coarse)").matches) return clear();
            if (matchMedia(twoPageQuery).matches || event.target.closest("mark, a, button") ||
                !window.getSelection()?.isCollapsed) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const ratio = (event.clientX - rect.left) / rect.width;
            if (ratio > .32 && ratio < .68) showMenu();
        },
    };
    return {gestures, selection, clear};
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

export function ReadingSpread({book, chapter, toc, sectionContext, leadWithSourceHeading, status,
    viewport, columns, content, rows, settings, path, owner, focusNote, flip, showMenu, select, previous, next, cacheState, retryCache}) {
    const {page, total, breadth, ready} = status;
    const {gestures, selection, clear} = usePageInteraction(flip, showMenu, content);
    const cacheLabel = chapter.offline ? "离线阅读" : {downloading: "正在缓存整本书", ready: "可离线阅读"}[cacheState];
    const canGoBack = ready && (previous || page > 0);
    const canGoForward = ready && (next || page + breadth < total);
    return <div className="reading-frame">
        <header className="reader-running-head"><span>{book.title}</span>
            {cacheLabel && <small>{cacheLabel}</small>}
            {!chapter.offline && cacheState === "error" && <button className="reader-cache-retry" onClick={retryCache}>重试离线缓存</button>}
        </header>
        <article className="reading-paper" aria-busy={!ready}>
            <button type="button" className="reader-turn reader-turn-previous icon-button" aria-label="上一页"
                disabled={!canGoBack} onClick={() => { clear(); flip(-1); }}><Icon name="prev" size={22}/></button>
            <div className="reader-page-viewport" ref={viewport} data-ready={ready} data-spread={breadth} {...gestures}>
                {!ready && <p className="reader-page-loading" role="status">正在排版本节…</p>}
                <div className="reader-scroll-extent" aria-hidden="true"/>
                <div className="reader-page-columns" ref={columns}>
                    {chapter.text && <header className={leadWithSourceHeading ? "chapter-header-compact" : undefined}>
                        {sectionContext && <p className="chapter-context">{sectionContext}</p>}
                        {!leadWithSourceHeading && <h1>{chapter.title}</h1>}
                    </header>}
                    <PageText chapter={chapter} toc={toc} leadWithSourceHeading={leadWithSourceHeading} notes={rows}
                        contentRef={content} showMarks={settings.showMarks} focus={focusNote} path={path} owner={owner} viewport={viewport} ready={ready}/>
                </div>
            </div>
            <button type="button" className="reader-turn reader-turn-next icon-button" aria-label="下一页"
                disabled={!canGoForward} onClick={() => { clear(); flip(1); }}><Icon name="next" size={22}/></button>
        </article>
        <Folio {...status} showMenu={showMenu}/>
        <SelectionToolbar selection={selection} clear={clear} onSelect={select}/>
    </div>;
}
