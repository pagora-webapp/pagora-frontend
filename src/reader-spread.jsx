import {useEffect, useRef, useState} from "react";
import {PageText} from "./reader-page-content";
import {Icon} from "./ui";

export const twoPageQuery = "(min-width: 980px) and (hover: hover) and (pointer: fine)";

function captureSelection(content) {
    const selected = window.getSelection();
    if (!selected || selected.isCollapsed || !selected.rangeCount || selected.type !== "Range") return null;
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

function SelectionToolbar({content, onSelect}) {
    const [selection, setSelection] = useState(null);
    useEffect(() => {
        const select = () => setSelection(captureSelection(content.current));
        document.addEventListener("selectionchange", select);
        return () => document.removeEventListener("selectionchange", select);
    }, [content]);

    function save(kind) {
        window.getSelection()?.removeAllRanges();
        setSelection(null);
        onSelect(selection, kind);
    }

    return selection && <div className="selection-toolbar" style={{left: selection.left, top: selection.top}}
        onPointerDown={event => event.preventDefault()}>
        <button type="button" onClick={() => save("highlight")}><Icon name="note" size={17}/> 划线</button>
        <button type="button" onClick={() => save("note")}><Icon name="feed" size={17}/> 写想法</button>
    </div>;
}

function usePageInteraction(flip, showMenu) {
    const touch = useRef(null);
    const swiped = useRef(0);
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
            const point = event.touches[0];
            touch.current = event.touches.length === 1 && window.getSelection()?.isCollapsed ?
                {x: point.clientX, y: point.clientY, at: performance.now()} : null;
        },
        onTouchCancel() { touch.current = null; },
        onTouchEnd(event) {
            const start = touch.current;
            touch.current = null;
            const point = event.changedTouches[0];
            if (!start || !point || event.touches.length || !window.getSelection()?.isCollapsed) return;
            const dx = point.clientX - start.x, dy = point.clientY - start.y;
            if (Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(dy) * 1.5 && performance.now() - start.at < 850) {
                swiped.current = performance.now();
                flip(dx < 0 ? 1 : -1);
            }
        },
        onClick(event) {
            if (matchMedia(twoPageQuery).matches || event.target.closest("mark, a, button") ||
                !window.getSelection()?.isCollapsed || (swiped.current && performance.now() - swiped.current < 450)) return;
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
    const gestures = usePageInteraction(flip, showMenu);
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
