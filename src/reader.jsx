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
import {useSpreadTurn} from "./reader-turn";
import {useResource} from "./resource";
import {ShareBookForm, ShareExcerptForm} from "./sharing";
import {Icon, PageError, message, useApp} from "./ui";

const preferenceKey = "pagora-reader-settings";
const defaults = {theme: "system", size: 19, spacing: 1.95, showMarks: true, cornerQuotes: true};

function preferences() {
    try {
        const stored = JSON.parse(localStorage.getItem(preferenceKey) || "{}");
        return {
            theme: ["system", "paper", "plain", "night"].includes(stored.theme) ? stored.theme : defaults.theme,
            size: Math.min(28, Math.max(16, Number(stored.size) || defaults.size)),
            spacing: [1.65, 1.95, 2.25].includes(stored.spacing) ? stored.spacing : defaults.spacing,
            showMarks: stored.showMarks !== false,
            cornerQuotes: stored.cornerQuotes !== false,
        };
    } catch { return {...defaults}; }
}

export function useReaderPreferences(systemDark) {
    const [settings, setSettings] = useState(preferences);
    const theme = settings.theme === "system" ? systemDark ? "night" : "paper" : settings.theme;
    function update(value) {
        setSettings(value);
        try { localStorage.setItem(preferenceKey, JSON.stringify(value)); } catch { /* optional */ }
    }
    return {settings, theme, update};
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
    const turnHost = useRef(null);
    const turn = useSpreadTurn(turnHost);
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
    return <>
        <ReadingChapter key={params.toString()} path={path} book={book} chapters={readable} toc={toc} chapterNo={chapterNo}
            data={data} params={params} startOffset={startOffset} turn={turn}/>
        <div ref={turnHost} aria-hidden="true"/>
    </>;
}

function ReadingChapter({path, book, chapters, toc, chapterNo, params, startOffset, turn, data: bookData}) {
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
        retryCache={() => cacheBook(owner, path, bookData, chapterNo)} params={params} startOffset={startOffset} turn={turn}/>;
}

function ReadingView({path, initialBook, chapters, toc, chapter, params, startOffset, cacheState, retryCache, turn}) {
    const {session, askLogin, openModal, closeModal, navigate, toast, readerPreferences} = useApp();
    const {settings, theme, update: updateSettings} = readerPreferences;
    const [book, setBook] = useState(initialBook);
    const [annotations, setAnnotations] = useState({rows: chapter.notes, marks: chapter.marks});
    const {rows, marks} = annotations;
    const [revision, setRevision] = useState(0);
    const spotlight = queryNumber(params, "note", null);
    const [panel, setPanel] = useState(() => spotlight === null ? null : "notes");
    const [passage, setPassage] = useState(null);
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
    const {move, ...status} = useReadingPages(viewport, columns, content, anchor, settings, annotations, turn);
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

    useLayoutEffect(() => {
        if (ready) turn.finish(viewport.current);
    }, [ready, turn]);

    useEffect(() => {
        document.title = `${book.title} · 页间`;
    }, [book.title]);

    useEffect(() => {
        setAnnotations({rows: chapter.notes, marks: chapter.marks});
    }, [chapter]);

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
        if (!ready || turn.busy()) return;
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
            turn.begin(viewport.current, direction);
            navigate(direction < 0 ? `${link}&end=1` : link);
        }
    }, [ready, turn, move, schedule, next, previous, initialBook.id, navigate]);

    const closePanel = useCallback(() => setPanel(null), []);
    const showMenu = useCallback(() => setPanel("menu"), []);
    const focusPassage = useCallback(selection => {
        setPassage(selection);
        setPanel("discussion");
    }, []);

    async function refreshNotes({keepDiscussion = false} = {}) {
        const endpoint = path + `chapters/${chapter.number}/`;
        const updated = await api(endpoint);
        updateChapterNotes(session.user?.id, endpoint, updated);
        setAnnotations({rows: updated.notes, marks: updated.marks});
        if (!keepDiscussion) setRevision(value => value + 1);
    }

    async function note(fields) {
        await api(path + "notes/", {method: "POST", data: {...fields, chapter: chapter.number}});
        await refreshNotes();
    }

    async function selectedAction({start, end, quote}, kind) {
        if (kind === "copy") {
            try {
                await navigator.clipboard.writeText(quote);
                toast("已复制所选文字");
            } catch {
                openModal("复制所选文字", <textarea className="quote-copy" aria-label="可复制文字" value={quote}
                    rows={5} readOnly onFocus={event => event.target.select()}/>);
            }
            return;
        }
        if (chapter.offline || !navigator.onLine) return toast(kind === "share" ? "联网后可以生成书摘链接" : "联网后可以保存划线和想法");
        if (!session.user) return askLogin();
        if (end - start > 800) return toast("请选择 800 字以内的一段正文");
        if (kind === "share") return openModal("分享书摘", <ShareExcerptForm book={book} chapter={chapter.number}
            selection={{start, end, quote}}/>);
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

    function bookActions() {
        closePanel();
        openModal(book.title, <>
            <p className="muted">{book.author}{book.description ? ` · ${book.description}` : ""}</p>
            {cacheState === "error" && !chapter.offline && <p className="muted reader-offline-action">
                离线缓存暂未完成。 <button className="text-link" onClick={() => { retryCache(); closeModal(); }}>重试</button></p>}
            <div className="dialog-actions">
                <button className="button" onClick={shareBook}><Icon name="share" size={17}/> 分享书籍</button>
                <button className="button" onClick={changeShelf}>{book.saved ? "移出书架" : "加入书架"}</button>
                <button className="button" onClick={toggleFinished}>{book.progress?.finished ? "恢复为在读" : "标记读完"}</button>
                {book.owned && !book.featured && !chapter.offline &&
                    <a className="button" href={apiUrl(path + "source/")}><Icon name="download" size={17}/> 下载原文件</a>}
            </div>
        </>);
    }

    function shareBook() {
        closePanel();
        openModal("分享书籍", <ShareBookForm book={book}/>);
    }

    const tools = {
        search: () => { closePanel(); openModal("搜索书内", <BookSearch path={path} bookId={book.id}/>); },
        bookmark: () => { closePanel(); bookmark(); },
        actions: bookActions,
        shareBook,
        turn: direction => { closePanel(); flip(direction); },
        canGoBack: ready && Boolean(previous || page > 0),
        canGoForward: ready && Boolean(next || page + breadth < total),
    };

    return <div className="reader" id="reader" data-theme={theme}
        style={{"--reading-size": `${settings.size}px`, "--reading-spacing": settings.spacing}}>
        <ReadingSpread book={book} chapter={chapter} toc={toc} sectionContext={sectionContext} leadWithSourceHeading={Boolean(sourceTitle)}
            status={status} viewport={viewport} columns={columns} content={content} rows={rows} marks={marks} settings={settings}
            path={path} owner={session.user?.id} focusPassage={focusPassage} flip={flip} showMenu={showMenu}
            select={selectedAction} previous={previous} next={next}/>
        <ReaderPanels panel={panel} open={setPanel} close={closePanel} book={book} toc={toc} activePath={activePath}
            chapterCount={chapters.length} settings={settings} update={updateSettings} tools={tools}
            discussion={passage && {path, chapter: chapter.number, selection: passage, revision, refresh: refreshNotes, select: selectedAction,
                offline: chapter.offline || session.offline}}
            notes={{path, chapter: chapter.number, rows, spotlight, refresh: refreshNotes, revision, bookmark}}/>
    </div>;
}
