import {useEffect, useRef, useState} from "react";
import {ReaderLoading} from "./reader-loading";
import {ChapterColumns} from "./reader-page-content";
import {SelectionToolbar, useReaderSelection} from "./reader-selection";
import {Modal} from "./surfaces";
import {Icon, useApp} from "./ui";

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
            if (event.pointerType === "mouse" && event.button === 0 && selection?.native === false) clear();
        },
        onClickCapture(event) {
            if (!lastGesture.current || performance.now() - lastGesture.current >= 500) return;
            event.preventDefault();
            event.stopPropagation();
        },
        onContextMenu(event) {
            const text = event.target.closest?.(".reader-paragraph, .reader-page-columns > header") &&
                !event.target.closest(".reader-illustration");
            if (text || touch.current || matchMedia("(pointer: coarse)").matches) event.preventDefault();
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
            if (!event.target.closest?.(".reader-paragraph") || event.target.closest("button")) return;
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
            if (selection || event.detail > 1 || event.target.closest("mark, a, button") ||
                !window.getSelection()?.isCollapsed) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const ratio = (event.clientX - rect.left) / rect.width;
            if (ratio <= .32) flip(-1);
            else if (ratio >= .68) flip(1);
            else if (!matchMedia(twoPageQuery).matches) showMenu();
        },
    };
    return gestures;
}

function Folio({folio, ready, showMenu, showContents, showJump, listening, previous, next, turn, finish}) {
    const {alerts} = useApp();
    const {first, last, total} = folio;
    const current = first === null ? "…" : first === last ? String(first) : `${first}–${last}`;
    return <footer className="reader-folio">
        <div className="reader-folio-start">
            <button type="button" className="icon-button reader-tool" onClick={showContents} aria-label="目录" aria-haspopup="dialog">
                <Icon name="list" size={18}/> <span>目录</span></button>
            {listening}
        </div>
        <div className="reader-folio-pages">
            <button type="button" className="icon-button reader-folio-turn" aria-label="上一页"
                disabled={!previous} onClick={() => turn(-1)}><Icon name="prev" size={16}/></button>
            <button type="button" className="reader-page-counter" aria-label={ready ? `跳转页码，当前 ${current}，共 ${total ?? "计算中"} 页` : "跳转页码"}
                aria-haspopup="dialog" disabled={!ready} onClick={showJump}>{ready && `${current} / ${total ?? "…"}`}</button>
            {finish ? <button type="button" className="reader-finish" disabled={finish.disabled} onClick={finish.action}>
                {finish.label}</button> : <button type="button" className="icon-button reader-folio-turn" aria-label="下一页"
                disabled={!next} onClick={() => turn(1)}><Icon name="next" size={16}/></button>}
        </div>
        <span className="reader-page-announcement" role="status">{ready && (first === null || total === null ?
            "正在统计全书页码" : `全书第 ${current} 页，共 ${total} 页`)}</span>
        <button type="button" className="icon-button reader-menu-trigger reader-tool" aria-label={alerts.total ? "更多阅读操作，有未读评论" : "更多阅读操作"} data-unread={alerts.total > 0 || undefined}
            aria-haspopup="dialog" onClick={showMenu}><Icon name="more" size={19}/><span>更多</span></button>
    </footer>;
}

export function ReadingSpread({book, chapter, toc, folio, probe, status, finish, signedIn,
    viewport, columns, content, rows, marks, settings, path, owner, focusPassage, flip, showMenu, select, previous, next,
    listening, exitReader, showContents, showSettings, showJump, activateSystemFont, activeSentence, waitingSentence, audioRanges, listeningText}) {
    const {page, total, breadth, ready, fontProgress} = status;
    const [footnote, setFootnote] = useState(null);
    useEffect(() => { setFootnote(null); }, [page, chapter.number, ready]);
    const selection = useReaderSelection(content, viewport);
    const gestures = usePageInteraction(flip, showMenu, selection);
    const {clear} = selection;
    const canGoBack = ready && (previous || page > 0);
    const canGoForward = ready && (next || page + breadth < total);
    function turn(direction) {
        clear();
        flip(direction);
    }
    return <div className="reading-frame">
        <header className="reader-running-head">
            <button type="button" className="icon-button reader-tool reader-exit" onClick={exitReader} aria-label="退出阅读">
                <Icon name="back" size={18}/><span>返回</span></button>
            <span className="reader-running-title">{book.title}</span>
            <button type="button" className="icon-button reader-tool reader-appearance" aria-label="阅读设置"
                aria-haspopup="dialog" onClick={showSettings}><Icon name="settings" size={21}/></button>
        </header>
        <article className="reading-paper" aria-busy={!ready}>
            <button type="button" className="reader-turn reader-turn-previous icon-button" aria-label="上一页"
                disabled={!canGoBack} onClick={() => turn(-1)}><Icon name="prev" size={22}/></button>
            <div className="reader-page-viewport" ref={viewport} data-ready={ready} data-spread={breadth} {...gestures}>
                {!ready && <ReaderLoading fontProgress={fontProgress} activateSystemFont={activateSystemFont}/>}
                <div className="reader-scroll-extent" aria-hidden="true"/>
                <ChapterColumns columnsRef={columns} chapter={chapter} toc={toc} notes={rows} marks={marks}
                    contentRef={content} showMarks={settings.showMarks} cornerQuotes={settings.cornerQuotes}
                    focus={focusPassage} showFootnote={setFootnote} path={path} owner={owner} viewport={viewport} ready={ready}
                    activeSentence={activeSentence} waitingSentence={waitingSentence} audioRanges={audioRanges} listening={listeningText}/>
            </div>
            {probe}
            <button type="button" className="reader-turn reader-turn-next icon-button" aria-label="下一页"
                disabled={!canGoForward} onClick={() => turn(1)}><Icon name="next" size={22}/></button>
        </article>
        <Folio folio={folio} ready={ready} finish={finish} showMenu={showMenu} showContents={showContents} showJump={showJump} listening={listening}
            previous={canGoBack} next={canGoForward} turn={turn}/>
        {footnote && <Modal className="reader-footnote" anchor={footnote.anchor} close={() => setFootnote(null)}
            title={<>原书注释 <span>{footnote.label}</span></>}>
            <p>{footnote.body}</p>
        </Modal>}
        <SelectionToolbar controls={selection} onSelect={select} signedIn={signedIn}/>
    </div>;
}
