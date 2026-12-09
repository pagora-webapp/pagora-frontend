import {useCallback, useEffect, useLayoutEffect, useRef, useState} from "react";
import {api, urlFor} from "./api";
import {NoteCard, NoteEditor, useForm} from "./overlays";
import {useResource} from "./resource";
import {locateEntry, ReadingContents} from "./reader-toc";
import {useReadingPages} from "./reader-pagination";
import {BookCover, Icon, Link, PageError, message, useApp} from "./ui";

const preferenceKey = "pagora-reader-settings";
const defaults = {theme: "paper", size: 19, spacing: 1.95, showMarks: true};
const desktopQuery = "(min-width: 980px)";
const progressWrites = new Map();
const emptyPanels = {toc: false, notes: false};

function preferences() {
    try {
        const stored = JSON.parse(localStorage.getItem(preferenceKey) || "{}");
        return {
            theme: ["paper", "plain", "night"].includes(stored.theme) ? stored.theme : defaults.theme,
            size: Math.min(28, Math.max(16, Number(stored.size) || defaults.size)),
            spacing: [1.65, 1.95, 2.25].includes(stored.spacing) ? stored.spacing : defaults.spacing,
            showMarks: stored.showMarks !== false,
        };
    } catch { return {...defaults}; }
}

function queryNumber(params, name, fallback) {
    const value = params.get(name);
    return value !== null && /^\d{1,10}$/.test(value) ? Number(value) : fallback;
}

function captureSelection(content) {
    const selected = window.getSelection();
    if (!selected || selected.isCollapsed || !selected.rangeCount || selected.type !== "Range") return null;
    const range = selected.getRangeAt(0);
    if (!content.contains(range.startContainer) || !content.contains(range.endContainer)) return null;
    const quote = range.toString();
    if (!quote.trim()) return null;
    const prefix = document.createRange();
    prefix.selectNodeContents(content);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = Array.from(prefix.toString()).length;
    const rect = range.getBoundingClientRect();
    return {start, end: start + Array.from(quote).length, quote,
        left: Math.max(95, Math.min(window.innerWidth - 95, rect.left + rect.width / 2)),
        top: Math.max(90, rect.top - 12)};
}

function PageText({text, headings, leadWithSourceHeading, notes, showMarks, focus, contentRef}) {
    const letters = Array.from(text);
    const marks = notes.filter(note => (showMarks || note.own) && note.end > note.start);
    let offset = 0;
    return <div className="chapter-text" id="chapter-text" ref={contentRef}>{text.split(/(\n\n+)/).map((paragraph, index) => {
        const start = offset;
        const end = start + Array.from(paragraph).length;
        offset = end;
        if (index % 2) return <span key={index} className="reader-separator">{paragraph}</span>;
        const active = marks.filter(note => note.start < end && note.end > start);
        const breaks = [...new Set([start, end, ...active.flatMap(note =>
            [Math.max(start, note.start), Math.min(end, note.end)])])].sort((a, b) => a - b);
        const heading = headings.find(item => item.start < end && item.end > start);
        const firstHeading = leadWithSourceHeading && index === 0;
        const Tag = heading ? firstHeading ? "h1" : `h${Math.max(2, heading.level)}` : "p";
        return <Tag key={index} data-level={heading?.level}
            className={`reader-paragraph${heading ? " reader-source-heading" : ""}`}
            data-offset={start}>{breaks.slice(1).map((to, step) => {
            const from = breaks[step];
            const word = letters.slice(from, to).join("");
            const hits = active.filter(note => note.start <= from && note.end >= to);
            if (!hits.length) return word;
            return <mark key={from} className={hits.some(note => note.own) ? "own-mark" : "shared-mark"}
                onClick={() => { if (window.getSelection()?.isCollapsed) focus(hits[0].id); }}>{word}</mark>;
        })}</Tag>;
    })}</div>;
}

export function Reader({bookId, params}) {
    const path = `/api/books/${bookId}/`;
    const {data, error} = useResource(path);
    if (error) return <PageError error={error}/>;
    if (!data) return <p className="boot">正在打开电子书…</p>;
    const {book, chapters} = data;
    const readable = chapters.filter(row => !row.navigation);
    const toc = data.toc?.length ? data.toc : readable.map(row => ({
        title: row.title, chapter: row.number, offset: 0, children: [],
    }));
    const requested = queryNumber(params, "c", book.progress?.chapter ?? null);
    const chapter = chapters.find(row => row.number === requested);
    const useRequested = chapter && (!chapter.navigation || params.has("at") || params.has("note"));
    const start = data.readingStart;
    const chapterNo = useRequested ? chapter.number : start?.chapter ?? readable[0]?.number;
    if (chapterNo === undefined) return <PageError error={new Error("这本书还没有可读的章节。")}/>;
    const startOffset = !useRequested && chapterNo === start?.chapter ? start.offset : 0;
    return <ReadingChapter path={path} book={book} chapters={readable} toc={toc} chapterNo={chapterNo}
        params={params} startOffset={startOffset}/>;
}

function ReadingChapter({path, book, chapters, toc, chapterNo, params, startOffset}) {
    const {data, error} = useResource(path + `chapters/${chapterNo}/`);
    if (error) return <PageError error={error}/>;
    if (!data) return <p className="boot">正在读取正文…</p>;
    return <ReadingView path={path} initialBook={book} chapters={chapters} toc={toc} chapter={data}
        params={params} startOffset={startOffset}/>;
}

function ReadingView({path, initialBook, chapters, toc, chapter, params, startOffset}) {
    const {session, askLogin, openModal, closeModal, navigate, toast} = useApp();
    const [book, setBook] = useState(initialBook);
    const [rows, setRows] = useState(chapter.notes);
    const [ownRows, setOwnRows] = useState(null);
    const [panelMode, setPanelMode] = useState("chapter");
    const [spotlight, setSpotlight] = useState(() => queryNumber(params, "note", null));
    const [selection, setSelection] = useState(null);
    const [settings, setSettings] = useState(preferences);
    const [panels, setPanels] = useState(() => matchMedia(desktopQuery).matches ?
        {toc: true, notes: true} : {...emptyPanels, notes: spotlight !== null});
    const root = useRef(null), toolbar = useRef(null), content = useRef(null), noteList = useRef(null);
    const progressTimer = useRef();
    const viewport = useRef(null), columns = useRef(null), touchStart = useRef(null);
    const lastSent = useRef(undefined);
    const saved = useRef(initialBook.saved);
    const chapterIndex = chapters.findIndex(row => row.number === chapter.number);
    const previous = chapterIndex < 0 ? chapters.findLast(row => row.number < chapter.number) : chapters[chapterIndex - 1];
    const next = chapterIndex < 0 ? chapters.find(row => row.number > chapter.number) : chapters[chapterIndex + 1];
    const explicitOffset = params.has("at");
    const resume = !params.has("c") && initialBook.progress?.chapter === chapter.number;
    const originOffset = queryNumber(params, "at", params.has("end") ? Math.max(0, Array.from(chapter.text).length - 1) :
        resume ? initialBook.progress.offset : startOffset);
    const offset = useRef(originOffset);
    const {page, total, move} = useReadingPages(viewport, columns, content, offset, settings, rows);
    const keyAtOffset = useCallback(at => locateEntry(toc, chapter.number, at)?.path.join(".") ?? "",
        [toc, chapter.number]);
    const [activeKey, setActiveKey] = useState(() => keyAtOffset(originOffset));
    const activePath = activeKey ? activeKey.split(".").map(Number) : [];
    const sectionPath = locateEntry(toc, chapter.number, 0)?.path ?? [];
    const parent = sectionPath.slice(0, -1).reduce((item, index) =>
        item.children[index], {children: toc});
    const headings = chapter.headings ?? [];
    const leading = headings[0];
    const sourceTitle = leading?.start === 0 ? Array.from(chapter.text).slice(0, leading.end).join("").trim() : "";
    const leadWithSourceHeading = Boolean(sourceTitle);
    const sectionContext = parent.title && parent.title !== sourceTitle && parent.title !== chapter.title ? parent.title : "";

    function openPanel(name, desired) {
        setPanels(state => {
            const open = desired ?? !state[name];
            return {...(!matchMedia(desktopQuery).matches && open ? emptyPanels : state), [name]: open};
        });
    }

    function positionPanel() {
        root.current?.style.setProperty("--panel-top", `${toolbar.current?.getBoundingClientRect().bottom + 6}px`);
    }

    useLayoutEffect(() => {
        document.title = `${initialBook.title} · 页间`;
        window.scrollTo(0, 0);
        positionPanel();
    }, [initialBook.title]);

    useLayoutEffect(() => {
        if (spotlight === null || !panels.notes) return;
        const panel = noteList.current;
        const card = panel.querySelector(`[data-note-id="${spotlight}"]`);
        if (card) panel.scrollTop += card.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    }, [spotlight, panels.notes, panelMode]);

    const savePosition = useCallback(({at = offset.current, finished} = {}) => {
        if (!session.user || (!saved.current && finished === undefined)) return Promise.resolve();
        const previousWrite = progressWrites.get(initialBook.id) || Promise.resolve();
        if (at === lastSent.current && finished === undefined) return previousWrite;
        lastSent.current = at;
        const data = {chapter: chapter.number, offset: at};
        if (finished !== undefined) data.finished = finished;
        const write = previousWrite.catch(() => {}).then(() =>
            api(path + "progress/", {method: "POST", data, keepalive: true}).catch(error => {
                if (lastSent.current === at) lastSent.current = undefined;
                throw error;
            }));
        progressWrites.set(initialBook.id, write);
        const clear = () => { if (progressWrites.get(initialBook.id) === write) progressWrites.delete(initialBook.id); };
        write.then(clear, clear);
        return write;
    }, [initialBook.id, chapter.number, path, session.user]);

    const flip = useCallback(direction => {
        const at = move(direction);
        if (at !== null) {
            offset.current = at;
            setActiveKey(keyAtOffset(at));
            if (saved.current) {
                clearTimeout(progressTimer.current);
                progressTimer.current = setTimeout(() => savePosition().catch(error => toast(message(error))), 500);
            }
            return;
        }
        const destination = direction > 0 ? next : previous;
        if (destination) {
            const link = urlFor(initialBook.id, destination.number);
            navigate(direction < 0 ? `${link}&end=1` : link);
        }
    }, [move, keyAtOffset, savePosition, toast, next, previous, initialBook.id, navigate]);

    function beginSwipe(event) {
        const point = event.touches[0];
        touchStart.current = event.touches.length === 1 && window.getSelection()?.isCollapsed ?
            {x: point.clientX, y: point.clientY} : null;
    }

    function endSwipe(event) {
        const start = touchStart.current;
        touchStart.current = null;
        const point = event.changedTouches[0];
        if (!start || !point || !window.getSelection()?.isCollapsed) return;
        const dx = point.clientX - start.x, dy = point.clientY - start.y;
        if (Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(dy) * 1.5) flip(dx < 0 ? 1 : -1);
    }

    useEffect(() => {
        const media = matchMedia(desktopQuery);
        const resetPanels = () => {
            setPanels(media.matches ? {toc: true, notes: true} : emptyPanels);
            positionPanel();
        };
        const select = () => { if (content.current) setSelection(captureSelection(content.current)); };
        const flush = () => {
            if (progressTimer.current) {
                clearTimeout(progressTimer.current);
                progressTimer.current = undefined;
                savePosition().catch(() => {});
            }
        };
        const keyboard = event => {
            if (document.querySelector("dialog[open]") || event.altKey || event.ctrlKey || event.metaKey ||
                event.target.closest?.("input, textarea, select, [contenteditable=true]") || !window.getSelection()?.isCollapsed) return;
            const direction = ["ArrowRight", "PageDown"].includes(event.key) ? 1 :
                ["ArrowLeft", "PageUp"].includes(event.key) ? -1 : 0;
            if (direction) {
                event.preventDefault();
                flip(direction);
            }
        };
        media.addEventListener("change", resetPanels);
        document.addEventListener("selectionchange", select);
        document.addEventListener("keydown", keyboard);
        window.addEventListener("scroll", positionPanel, {passive: true});
        window.addEventListener("pagehide", flush);
        return () => {
            media.removeEventListener("change", resetPanels);
            document.removeEventListener("selectionchange", select);
            document.removeEventListener("keydown", keyboard);
            window.removeEventListener("scroll", positionPanel);
            window.removeEventListener("pagehide", flush);
            flush();
        };
    }, [flip, savePosition]);

    useEffect(() => {
        const progress = initialBook.progress;
        if (initialBook.saved && params.has("c") && !explicitOffset &&
            (progress?.chapter !== chapter.number || progress.offset !== originOffset)) {
            savePosition({at: originOffset}).catch(error => toast(message(error)));
        }
    }, [initialBook, params, explicitOffset, chapter.number, originOffset, savePosition, toast]);

    async function refreshNotes() {
        const updated = await api(path + `chapters/${chapter.number}/`);
        setRows(updated.notes);
        if (panelMode !== "chapter" && session.user) setOwnRows((await api(path + "notes/")).notes);
        else setOwnRows(null);
    }

    async function setTab(tab) {
        setPanelMode(tab);
        if (tab !== "chapter" && session.user && !ownRows) {
            try { setOwnRows((await api(path + "notes/")).notes); }
            catch (error) { toast(message(error)); }
        }
    }

    function focusNote(id) {
        openPanel("notes", true);
        setPanelMode("chapter");
        setSpotlight(id);
    }

    async function note(fields) {
        await api(path + "notes/", {method: "POST", data: {...fields, chapter: chapter.number}});
        await refreshNotes();
    }

    async function selectedAction(kind) {
        if (!selection) return;
        const {start, end, quote} = selection;
        setSelection(null);
        window.getSelection()?.removeAllRanges();
        if (!session.user) return askLogin();
        const anchor = {kind, start, end, quote, visibility: "private", clientId: crypto.randomUUID()};
        if (kind === "note") return openModal("写下想法", <NoteEditor note={anchor} save={changes => note({...anchor, ...changes})}/>);
        try { await note(anchor); toast("已划线"); }
        catch (error) { toast(message(error)); }
    }

    async function bookmark() {
        if (!session.user) return askLogin();
        const start = offset.current;
        if (rows.some(entry => entry.own && entry.kind === "bookmark" && entry.start === start)) return toast("这个位置已有书签");
        try {
            await note({kind: "bookmark", start, end: start, clientId: crypto.randomUUID()});
            toast("已添加书签");
        } catch (error) { toast(message(error)); }
    }

    async function changeShelf() {
        if (!session.user) return askLogin();
        const remove = saved.current;
        closeModal();
        clearTimeout(progressTimer.current);
        progressTimer.current = undefined;
        await progressWrites.get(book.id)?.catch(() => {});
        try {
            const result = await api(path + "shelf/", {method: remove ? "DELETE" : "POST"});
            setBook(result.book);
            saved.current = result.book.saved;
            if (!remove) await savePosition();
            toast(remove ? "已移出书架" : "已加入书架");
        } catch (error) { toast(message(error)); }
    }

    async function toggleFinished() {
        if (!session.user) return askLogin();
        const finished = !book.progress?.finished;
        try {
            await savePosition({finished, at: finished ? Array.from(chapter.text).length : offset.current});
            saved.current = true;
            setBook(previousBook => ({...previousBook, saved: true, progress: {...previousBook.progress, finished}}));
            toast(finished ? "已标记读完" : "已恢复为在读");
        } catch (error) { toast(message(error)); }
    }

    function updateSettings(value) {
        setSettings(value);
        try { localStorage.setItem(preferenceKey, JSON.stringify(value)); } catch { /* optional */ }
    }

    function bookActions() {
        openModal(book.title, <>
            <p className="muted">{book.author}{book.description ? ` · ${book.description}` : ""}</p>
            <div className="dialog-actions">
                <button className="button" onClick={changeShelf}>{book.saved ? "移出书架" : "加入书架"}</button>
                {book.owned && !book.featured && <>
                    <button className="button primary" onClick={() => openModal("邀请共读", <Sharing path={path}/>)}>
                        <Icon name="users" size={17}/> 邀请共读</button>
                    <a className="button" href={path + "source/"}><Icon name="download" size={17}/> 下载原文件</a>
                </>}
            </div>
        </>);
    }

    const entries = panelMode === "chapter" ? rows.filter(note => note.kind !== "bookmark") :
        (ownRows || []).filter(note => panelMode === "bookmarks" ? note.kind === "bookmark" : note.kind !== "bookmark");
    return <div className={`reader${panels.toc ? " toc-open" : ""}${panels.notes ? " notes-open" : ""}`}
        id="reader" ref={root} data-theme={settings.theme}
        style={{"--reading-size": `${settings.size}px`, "--reading-spacing": settings.spacing}}>
        <div className="reader-toolbar" ref={toolbar}><div className="reader-toolbar-inner">
            <Link href="/shelf/" className="icon-button" aria-label="回到书架"><Icon name="back"/></Link>
            <span className="toolbar-title">{book.title}</span><span className="toolbar-spacer"/>
            <ReaderButton icon="list" label="目录" expanded={panels.toc} run={() => openPanel("toc")}/>
            <ReaderButton icon="search" label="搜索书内" run={() => openModal("搜索书内", <BookSearch path={path} bookId={book.id}/>)}/>
            <ReaderButton icon="bookmark" label="添加书签" run={bookmark}/>
            <ReaderButton icon="settings" label="阅读设置" run={() =>
                openModal("阅读设置", <Settings initial={settings} update={updateSettings}/>)}/>
            <ReaderButton icon="note" label="读者笔记" expanded={panels.notes} run={() => openPanel("notes")}/>
            <ReaderButton icon="more" label="书籍操作" run={bookActions}/>
        </div></div>
        <div className="reader-grid">
            <aside className="reader-toc">
                <div className="reader-book"><BookCover book={book}/><div><h2>{book.title}</h2><p>{book.author}</p></div></div>
                <button className="button shelf-toggle" onClick={() => book.saved ? bookActions() : changeShelf()}>
                    <Icon name={book.saved ? "check" : "plus"} size={17}/> {book.saved ? "已在书架" : "加入书架"}</button>
                <div className="toc-heading"><h3>目录</h3><span>{chapters.length} 节</span></div>
                <ReadingContents bookId={book.id} items={toc} activePath={activePath} visible={panels.toc}/>
            </aside>
            <article className="reading-paper">
                <div className="reader-page-viewport" ref={viewport} onTouchStart={beginSwipe}
                    onTouchEnd={endSwipe} onTouchCancel={() => { touchStart.current = null; }}>
                    <div className="reader-page-columns" ref={columns}>
                        <header className={leadWithSourceHeading ? "chapter-header-compact" : undefined}>
                            {sectionContext && <p className="chapter-context">{sectionContext}</p>}
                            {chapterIndex >= 0 && <p className="chapter-counter">{chapterIndex + 1} <span>/</span> {chapters.length}</p>}
                            {!leadWithSourceHeading && <h1>{chapter.title}</h1>}
                        </header>
                        <PageText text={chapter.text} headings={headings} leadWithSourceHeading={leadWithSourceHeading}
                            notes={rows} contentRef={content} showMarks={settings.showMarks} focus={focusNote}/>
                    </div>
                </div>
                <nav className="chapter-nav" aria-label="翻页">
                    <button className="button" onClick={() => flip(-1)} disabled={!previous && page === 0}>
                        <Icon name="prev" size={17}/> 上一页
                    </button>
                    <span className="reader-page-counter" aria-live="polite">本节 {page + 1} / {total} 页</span>
                    {next || page < total - 1 ?
                        <button className="button primary" onClick={() => flip(1)}>下一页 <Icon name="next" size={17}/></button> :
                        <button className="button primary" onClick={toggleFinished}>{book.progress?.finished ? "已读完" : "标记读完"}</button>}
                </nav>
            </article>
            <aside className="reader-notes">
                <div className="reader-notes-heading"><h2>页边笔记</h2>
                    <button type="button" className="icon-button close-panel" aria-label="收起笔记"
                        onClick={() => openPanel("notes", false)}><Icon name="close" size={18}/></button></div>
                <div className="note-tabs">{[["chapter", "本章"], ["own", "我的"], ["bookmarks", "书签"]].map(([id, label]) =>
                    <button key={id} className={panelMode === id ? "selected" : ""} aria-pressed={panelMode === id}
                        onClick={() => setTab(id)}>{label}</button>)}</div>
                <div className="reader-note-list" ref={noteList}>{entries.length ? entries.map(entry =>
                    <NoteCard note={entry} refresh={refreshNotes} spotlight={entry.id === spotlight} key={entry.id}/>) :
                    <p className="panel-empty">{panelMode === "bookmarks" ? "点上方书签图标，记下现在的阅读位置。" :
                        panelMode === "own" && !session.user ? "登录以后，你的笔记会在这里汇总。" :
                        "选中一段正文，可以划线，也可以写下你的想法。"}</p>}</div>
            </aside>
        </div>
        {selection && <div className="selection-toolbar" style={{left: selection.left, top: selection.top}}
            onPointerDown={event => { if (event.pointerType === "mouse") event.preventDefault(); }}>
            <button type="button" onClick={() => selectedAction("highlight")}><Icon name="note" size={17}/> 划线</button>
            <button type="button" onClick={() => selectedAction("note")}><Icon name="feed" size={17}/> 写想法</button>
        </div>}
    </div>;
}

function ReaderButton({icon, label, expanded, run}) {
    return <button type="button" className="icon-button" aria-label={label} aria-expanded={expanded} onClick={run}><Icon name={icon}/></button>;
}

function Settings({initial, update}) {
    const [settings, setSettings] = useState(initial);
    function set(key, value) {
        const changed = {...settings, [key]: value};
        setSettings(changed);
        update(changed);
    }
    return <div className="dialog-form">
        <label>纸张<select name="theme" value={settings.theme} onChange={event => set("theme", event.target.value)}>
            <option value="paper">米纸</option><option value="plain">白纸</option><option value="night">夜读</option></select></label>
        <label>字号 <output>{settings.size} px</output><input type="range" name="size" min={16} max={28}
            value={settings.size} onChange={event => set("size", Number(event.target.value))}/></label>
        <label>行距<select name="spacing" value={settings.spacing} onChange={event => set("spacing", Number(event.target.value))}>
            <option value="1.65">紧凑</option><option value="1.95">舒展</option><option value="2.25">宽松</option></select></label>
        <label className="checkbox-label"><input type="checkbox" name="showMarks" checked={settings.showMarks}
            onChange={event => set("showMarks", event.target.checked)}/>显示书友划线</label>
    </div>;
}

function BookSearch({path, bookId}) {
    const [matches, setMatches] = useState(null);
    const {busy, error, submit} = useForm(async data => {
        const result = await api(path + "search/?" + new URLSearchParams({q: data.get("query")}));
        setMatches(result.matches);
    });
    return <>
        <form className="dialog-form" onSubmit={submit}>
            <label className="search-field"><Icon name="search"/><input name="query" type="search" placeholder="输入正文关键词"
                aria-label="正文关键词" maxLength={100} required autoFocus/></label>
            <button className="button primary" disabled={busy}>搜索</button><p className="form-error" role="alert">{error}</p>
        </form>
        {matches && <div className="search-results">{matches.length ? matches.map(match =>
            <Link className="search-result" href={urlFor(bookId, match.chapter, match.start)} key={`${match.chapter}:${match.start}`}>
                <span><strong>{match.title}</strong><small>{match.snippet}</small></span><Icon name="arrow" size={17}/></Link>) :
            <p className="muted">正文里没有找到。</p>}</div>}
    </>;
}

function Sharing({path}) {
    const endpoint = path + "invite/";
    const {openModal, toast} = useApp();
    const [members, setMembers] = useState([]);
    const [invite, setInvite] = useState("");
    const [busy, setBusy] = useState(false);
    const input = useRef(null);
    useEffect(() => {
        const request = new AbortController();
        api(endpoint, {signal: request.signal}).then(data => setMembers(data.members)).catch(error => {
            if (error.name !== "AbortError") toast(message(error));
        });
        return () => request.abort();
    }, [endpoint, toast]);

    async function generate() {
        setBusy(true);
        try {
            const result = await api(endpoint, {method: "POST"});
            setInvite(new URL(result.path, location.origin).href);
        } catch (error) { toast(message(error)); }
        finally { setBusy(false); }
    }
    async function copy() {
        try { await navigator.clipboard.writeText(invite); toast("邀请链接已复制"); }
        catch { input.current.select(); toast("链接已选中，可以手动复制"); }
    }
    async function revoke() {
        setBusy(true);
        try { await api(endpoint, {method: "DELETE"}); setInvite(""); toast("邀请链接已停用"); }
        catch (error) { toast(message(error)); }
        finally { setBusy(false); }
    }
    function remove(member) {
        openModal("移除共读成员？", <RemoveMember path={path} member={member}/>);
    }
    return <div className="dialog-form">
        <p className="muted">链接七天内有效。加入后，书友可以在线阅读并查看共读笔记。</p>
        <button className="button primary" onClick={generate} disabled={busy}>生成邀请链接</button>
        {invite && <div className="invite-link"><input aria-label="邀请链接" ref={input} readOnly value={invite}/>
            <button className="button" onClick={copy}>复制链接</button></div>}
        <div className="member-list"><h3>共读成员 · {members.length}</h3>
            {members.length ? members.map(member => <div key={member.id}><span>{member.name}</span>
                <button className="link-button" onClick={() => remove(member)}>移除</button></div>) : <p className="muted">还没有其他成员。</p>}</div>
        <button className="link-button" onClick={revoke} disabled={busy}>停用所有已生成的邀请链接</button>
    </div>;
}

function RemoveMember({path, member}) {
    const {openModal, toast} = useApp();
    const [busy, setBusy] = useState(false);
    const back = () => openModal("邀请共读", <Sharing path={path}/>);
    async function remove() {
        setBusy(true);
        try {
            await api(path + `members/${member.id}/`, {method: "DELETE"});
            back();
            toast("成员已移除");
        } catch (error) { toast(message(error)); }
        finally { setBusy(false); }
    }
    return <>
        <p className="muted">{member.name}的阅读权限将被收回。仍有效的邀请链接可用于重新加入。</p>
        <div className="dialog-actions"><button className="button" onClick={back}>返回邀请设置</button>
            <button className="button danger" onClick={remove} disabled={busy}>移除</button></div>
    </>;
}
