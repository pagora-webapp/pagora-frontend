import {useCallback, useEffect, useLayoutEffect, useRef, useState} from "react";
import {api, apiUrl, urlFor} from "./api";
import {NoteEditor} from "./overlays";
import {BookSearch} from "./reader-book-actions";
import {cacheBook, loadBook, offlineStatus, openChapter, peekBook, peekChapter, updateChapterNotes} from "./offline-books";
import {useReadingPages} from "./reader-pagination";
import {ReaderPanels} from "./reader-panels";
import {localReadingPosition, useReadingProgress} from "./reader-progress";
import {ReadingSpread} from "./reader-spread";
import {locateEntry} from "./reader-toc";
import {useResource} from "./resource";
import {Icon, PageError, message, useApp} from "./ui";

const preferenceKey = "pagora-reader-settings";
const defaults = {theme: "system", size: 19, spacing: 1.95, showMarks: true};

function preferences() {
    try {
        const stored = JSON.parse(localStorage.getItem(preferenceKey) || "{}");
        return {
            theme: ["system", "paper", "plain", "night"].includes(stored.theme) ? stored.theme : defaults.theme,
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

export function Reader({bookId, params}) {
    const {session} = useApp();
    const owner = session.user?.id;
    const path = `/api/books/${bookId}/`;
    const load = useCallback((key, options) => loadBook(owner, key, options), [owner]);
    const {data, error} = useResource(path, load, peekBook(owner, path));
    if (error) return <PageError error={error}/>;
    if (!data) return <p className="boot">正在打开电子书…</p>;
    const {chapters} = data;
    const book = {...data.book, progress: localReadingPosition(owner, bookId, data.book.progress)};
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
    return <ReadingChapter path={path} book={book} chapters={readable} toc={toc} chapterNo={chapterNo} data={data}
        params={params} startOffset={startOffset}/>;
}

function ReadingChapter({path, book, chapters, toc, chapterNo, params, startOffset, data: bookData}) {
    const {session} = useApp();
    const owner = session.user?.id;
    const chapterPath = path + `chapters/${chapterNo}/`;
    const [networkRevision, recheckConnection] = useState(0);
    useEffect(() => {
        const recheck = () => recheckConnection(value => value + 1);
        window.addEventListener("online", recheck);
        return () => window.removeEventListener("online", recheck);
    }, []);
    const load = useCallback(key => openChapter(owner, key), [owner, networkRevision]);
    const {data, error} = useResource(chapterPath, load, peekChapter(owner, chapterPath));
    const [cacheState, setCacheState] = useState("");
    useEffect(() => {
        let active = true;
        const status = event => {
            if (event.detail.owner === owner && event.detail.path === path) setCacheState(event.detail.state);
        };
        function start() { cacheBook(owner, path, bookData, chapterNo); }
        window.addEventListener("pagora-book-cache", status);
        window.addEventListener("online", start);
        offlineStatus(owner, path).then(state => { if (active) setCacheState(current => current || state); }).catch(() => {});
        if (data) {
            // Keep the current chapter's foreground request ahead of the rest of the book.
            const neighbors = [chapters.find(row => row.number > chapterNo), chapters.findLast(row => row.number < chapterNo)];
            for (const next of neighbors) if (next) openChapter(owner, path + `chapters/${next.number}/`).catch(() => {});
            start();
        }
        return () => {
            active = false;
            window.removeEventListener("pagora-book-cache", status);
            window.removeEventListener("online", start);
        };
    }, [owner, path, bookData, chapterNo, chapters, data]);
    if (error) return <PageError error={error}/>;
    if (!data) return <p className="boot">正在读取正文…</p>;
    return <ReadingView path={path} initialBook={book} chapters={chapters} toc={toc} chapter={data} cacheState={cacheState}
        retryCache={() => cacheBook(owner, path, bookData, chapterNo)} params={params} startOffset={startOffset}/>;
}

function ReadingView({path, initialBook, chapters, toc, chapter, params, startOffset, cacheState, retryCache}) {
    const {session, askLogin, openModal, closeModal, navigate, toast, appearance} = useApp();
    const [book, setBook] = useState(initialBook);
    const [rows, setRows] = useState(chapter.notes);
    const [revision, setRevision] = useState(0);
    const [spotlight, setSpotlight] = useState(() => queryNumber(params, "note", null));
    const [panel, setPanel] = useState(() => spotlight === null ? null : "notes");
    const [settings, setSettings] = useState(preferences);
    const viewport = useRef(null), columns = useRef(null), content = useRef(null);
    const saved = useRef(initialBook.saved);

    const chapterIndex = chapters.findIndex(row => row.number === chapter.number);
    const previous = chapterIndex < 0 ? chapters.findLast(row => row.number < chapter.number) : chapters[chapterIndex - 1];
    const next = chapterIndex < 0 ? chapters.find(row => row.number > chapter.number) : chapters[chapterIndex + 1];
    const explicitOffset = params.has("at");
    const resume = !params.has("c") && initialBook.progress?.chapter === chapter.number;
    const textLength = Array.from(chapter.text).length;
    const chapterEnd = params.has("end") && !explicitOffset;
    const originOffset = queryNumber(params, "at", chapterEnd ? textLength :
        resume ? initialBook.progress.offset : startOffset);
    const originIllustration = chapterEnd && !textLength && chapter.images.length ? chapter.images.length - 1 :
        resume ? initialBook.progress.illustration ?? null : null;
    const anchor = useRef({offset: originOffset, illustration: originIllustration, end: chapterEnd});
    const initialPositionSaved = useRef(false);
    const [visibleOffset, setVisibleOffset] = useState(originOffset);
    const {move, ...status} = useReadingPages(viewport, columns, content, anchor, settings, rows);
    const {page, total, breadth, ready} = status;
    const {save, schedule, pause} = useReadingProgress(path, initialBook.id, chapter.number, anchor, saved);
    const activePath = locateEntry(toc, chapter.number, visibleOffset)?.path ?? [];
    const sectionPath = locateEntry(toc, chapter.number, 0)?.path ?? [];
    const parent = sectionPath.slice(0, -1).reduce((item, index) =>
        item.children[index], {children: toc});
    const leading = chapter.headings?.[0];
    const sourceTitle = leading?.start === 0 ? Array.from(chapter.text).slice(0, leading.end).join("").trim() : "";
    const sectionContext = parent.title && parent.title !== sourceTitle && parent.title !== chapter.title ? parent.title : "";

    useLayoutEffect(() => {
        window.scrollTo(0, 0);
    }, []);

    useEffect(() => {
        document.title = `${book.title} · 页间`;
    }, [book.title]);

    useEffect(() => {
        if (!ready || initialPositionSaved.current) return;
        initialPositionSaved.current = true;
        anchor.current.page = page + 1;
        const progress = initialBook.progress;
        if (initialBook.saved && !explicitOffset && (!progress?.readingAt || (params.has("c") &&
            (progress.chapter !== chapter.number || progress.offset !== originOffset || progress.illustration !== originIllustration)))) {
            save().catch(error => toast(message(error)));
        }
    }, [ready, page, initialBook, params, explicitOffset, chapter.number, originOffset, originIllustration, save, toast]);

    const flip = useCallback(direction => {
        if (!ready) return;
        const position = move(direction);
        if (position) {
            anchor.current = position;
            setVisibleOffset(position.offset);
            schedule();
            return;
        }
        const destination = direction > 0 ? next : previous;
        if (destination) {
            const link = urlFor(initialBook.id, destination.number);
            navigate(direction < 0 ? `${link}&end=1` : link);
        }
    }, [ready, move, schedule, next, previous, initialBook.id, navigate]);

    const closePanel = useCallback(() => setPanel(null), []);
    const showMenu = useCallback(() => setPanel("menu"), []);
    const focusNote = useCallback(id => {
        setSpotlight(id);
        setPanel("notes");
    }, []);

    async function refreshNotes() {
        const updated = await api(path + `chapters/${chapter.number}/`);
        updateChapterNotes(session.user?.id, path + `chapters/${chapter.number}/`, updated.notes);
        setRows(updated.notes);
        setRevision(value => value + 1);
    }

    async function note(fields) {
        await api(path + "notes/", {method: "POST", data: {...fields, chapter: chapter.number}});
        await refreshNotes();
    }

    async function selectedAction({start, end, quote}, kind) {
        if (kind === "copy" || kind === "share") {
            const text = kind === "share" ? `“${quote.trim()}”\n——《${book.title}》 · ${book.author}` : quote;
            const share = {title: `《${book.title}》书摘`, text};
            if (kind === "share" && (book.featured || book.visibility === "public")) {
                share.url = new URL(urlFor(book.id, chapter.number, start), location.origin).href;
            }
            try {
                if (kind === "share" && navigator.share && (!navigator.canShare || navigator.canShare(share))) {
                    await navigator.share(share);
                } else {
                    await navigator.clipboard.writeText([text, share.url].filter(Boolean).join("\n"));
                    toast(kind === "copy" ? "已复制所选文字" : "书摘已复制");
                }
            } catch (error) {
                if (error.name !== "AbortError") openModal(kind === "copy" ? "复制所选文字" : share.title,
                    <textarea className="quote-copy" aria-label="可复制文字" value={[text, share.url].filter(Boolean).join("\n")}
                        rows={5} readOnly onFocus={event => event.target.select()}/>);
            }
            return;
        }
        if (chapter.offline || !navigator.onLine) return toast("联网后可以保存划线和想法");
        if (!session.user) return askLogin();
        const selection = {kind, start, end, quote, visibility: "private", clientId: crypto.randomUUID()};
        if (kind === "note") {
            openModal("写下想法", <NoteEditor note={selection} save={changes => note({...selection, ...changes})}/>);
            return;
        }
        try { await note(selection); toast("已划线"); }
        catch (error) { toast(message(error)); }
    }

    async function bookmark() {
        if (!session.user) {
            closePanel();
            return askLogin();
        }
        const start = anchor.current.offset;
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
        await pause();
        try {
            const result = await api(path + "shelf/", {method: remove ? "DELETE" : "POST"});
            setBook(result.book);
            saved.current = result.book.saved;
            if (!remove) await save();
            toast(remove ? "已移出书架" : "已加入书架");
        } catch (error) { toast(message(error)); }
    }

    async function toggleFinished() {
        if (!session.user) return askLogin();
        const finished = !book.progress?.finished;
        try {
            await pause();
            await save({finished, ...(finished && {at: textLength, illustration: null, page: null})});
            saved.current = true;
            setBook(current => ({...current, saved: true, progress: {...current.progress, finished}}));
            closeModal();
            toast(finished ? "已标记读完" : "已恢复为在读");
        } catch (error) { toast(message(error)); }
    }

    function updateSettings(value) {
        setSettings(value);
        try { localStorage.setItem(preferenceKey, JSON.stringify(value)); } catch { /* optional */ }
    }

    function bookActions() {
        closePanel();
        openModal(book.title, <>
            <p className="muted">{book.author}{book.description ? ` · ${book.description}` : ""}</p>
            <div className="dialog-actions">
                <button className="button" onClick={changeShelf}>{book.saved ? "移出书架" : "加入书架"}</button>
                <button className="button" onClick={toggleFinished}>{book.progress?.finished ? "恢复为在读" : "标记读完"}</button>
                {book.owned && !book.featured && !chapter.offline &&
                    <a className="button" href={apiUrl(path + "source/")}><Icon name="download" size={17}/> 下载原文件</a>}
            </div>
        </>);
    }

    const tools = {
        search: () => { closePanel(); openModal("搜索书内", <BookSearch path={path} bookId={book.id}/>); },
        bookmark: () => { closePanel(); bookmark(); },
        actions: bookActions,
        turn: direction => { closePanel(); flip(direction); },
        canGoBack: ready && Boolean(previous || page > 0),
        canGoForward: ready && Boolean(next || page + breadth < total),
    };

    const theme = settings.theme === "system" ? appearance.dark ? "night" : "paper" : settings.theme;
    return <div className="reader" id="reader" data-theme={theme}
        style={{"--reading-size": `${settings.size}px`, "--reading-spacing": settings.spacing}}>
        <ReadingSpread book={book} chapter={chapter} toc={toc} sectionContext={sectionContext} leadWithSourceHeading={Boolean(sourceTitle)}
            status={status} viewport={viewport} columns={columns} content={content} rows={rows} settings={settings}
            path={path} owner={session.user?.id} focusNote={focusNote} flip={flip} showMenu={showMenu}
            select={selectedAction} previous={previous} next={next} cacheState={cacheState} retryCache={retryCache}/>
        <ReaderPanels panel={panel} open={setPanel} close={closePanel} book={book} toc={toc} activePath={activePath}
            chapterCount={chapters.length} settings={settings} update={updateSettings} tools={tools}
            notes={{path, chapter: chapter.number, rows, spotlight, refresh: refreshNotes, revision, bookmark}}/>
    </div>;
}
