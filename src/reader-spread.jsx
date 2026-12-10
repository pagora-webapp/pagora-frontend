import {useEffect, useRef} from "react";
import {PageText} from "./reader-page-content";
import {SelectionToolbar, useReaderSelection} from "./reader-selection";
import {Icon} from "./ui";

export const twoPageQuery = "(min-width: 980px) and (hover: hover) and (pointer: fine)";

function usePageInteraction(flip, showMenu, controls) {
    const touch = useRef(null);
    const lastGesture = useRef(0);
    const timer = useRef();
    const {selection, clear, selectSentence} = controls;
    useEffect(() => () => clearTimeout(timer.current), []);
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
    }, [flip, selection, clear]);

    const gestures = {
        onPointerDown(event) {
            if (event.pointerType === "mouse" && selection?.native === false) clear();
        },
        onClickCapture(event) {
            if (!lastGesture.current || performance.now() - lastGesture.current >= 500) return;
            event.preventDefault();
            event.stopPropagation();
        },
        onContextMenu(event) {
            if (touch.current || matchMedia("(pointer: coarse)").matches) event.preventDefault();
        },
        onTouchStart(event) {
            clearTimeout(timer.current);
            lastGesture.current = 0;
            const point = event.touches[0];
            if (event.touches.length !== 1) {
                touch.current = null;
                return;
            }
            const origin = {x: point.clientX, y: point.clientY, at: performance.now(), selected: false};
            touch.current = origin;
            if (!event.target.closest?.(".reader-paragraph")) return;
            timer.current = setTimeout(() => {
                if (selectSentence(origin.x, origin.y)) {
                    origin.selected = true;
                    lastGesture.current = performance.now();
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
    return gestures;
}

function Folio({page, total, breadth, ready, showMenu, listening}) {
    const last = Math.min(page + breadth, total);
    const current = last === page + 1 ? String(last) : `${page + 1}–${last}`;
    return <footer className="reader-folio">
        <div className="reader-folio-listening">{listening}</div>
        <span className="reader-page-counter" aria-hidden="true">{ready && `${current} / ${total}`}</span>
        <span className="reader-page-announcement" role="status">{ready && `本节第 ${current} 页，共 ${total} 页`}</span>
        <button type="button" className="icon-button reader-menu-trigger" aria-label="阅读菜单"
            aria-haspopup="dialog" onClick={showMenu}><Icon name="more" size={19}/></button>
    </footer>;
}

export function ReadingSpread({book, chapter, toc, sectionContext, leadWithSourceHeading, status,
    viewport, columns, content, rows, marks, settings, path, owner, focusPassage, flip, showMenu, select, previous, next,
    listening, listeningActive}) {
    const {page, total, breadth, ready} = status;
    const selection = useReaderSelection(content, viewport);
    const gestures = usePageInteraction(flip, showMenu, selection);
    const {clear} = selection;
    const canGoBack = ready && (previous || page > 0);
    const canGoForward = ready && (next || page + breadth < total);
    return <div className="reading-frame" data-listening={listeningActive}>
        <header className="reader-running-head">{book.title}</header>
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
                    <PageText chapter={chapter} toc={toc} leadWithSourceHeading={leadWithSourceHeading} notes={rows} marks={marks}
                        contentRef={content} showMarks={settings.showMarks} cornerQuotes={settings.cornerQuotes}
                        focus={focusPassage} path={path} owner={owner} viewport={viewport} ready={ready}/>
                </div>
            </div>
            <button type="button" className="reader-turn reader-turn-next icon-button" aria-label="下一页"
                disabled={!canGoForward} onClick={() => { clear(); flip(1); }}><Icon name="next" size={22}/></button>
        </article>
        <Folio {...status} showMenu={showMenu} listening={listening}/>
        <SelectionToolbar controls={selection} onSelect={select}/>
    </div>;
}
