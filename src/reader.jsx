import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {api, bookURL, urlFor} from "./api";
import {useAudiobook} from "./audiobook";
import {AudiobookDock, AudiobookSheet} from "./audiobook-player";
import {useBookPagination} from "./book-pagination";
import {AuthDialog, NoteEditor} from "./overlays";
import {BookSearch} from "./reader-book-actions";
import {cacheBook, loadBook, openChapter, peekBook, peekChapter, updateChapterNotes} from "./offline-books";
import {useReadingPages} from "./reader-pagination";
import {ReaderPanels} from "./reader-panels";
import {localReadingPosition, readingPercentage, useReadingProgress} from "./reader-progress";
import {ReadingSpread} from "./reader-spread";
import {locateEntry} from "./reader-toc";
import {useSpreadTurn} from "./reader-turn";
import {useResource} from "./resource";
import {ShareBookForm, ShareExcerptForm} from "./sharing";
import {Modal} from "./surfaces";
import {PageError, message, useApp} from "./ui";

const preferenceKey = "pagora-reader-settings";
const defaults = {theme: "system", size: 19, spacing: 1.95, showMarks: true, cornerQuotes: true};

function preferences() {
    try {
        const stored = JSON.parse(localStorage.getItem(preferenceKey) || "{}");
        return {
            theme: stored.theme === "plain" ? "paper" :
                ["system", "paper", "night"].includes(stored.theme) ? stored.theme : defaults.theme,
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

function leaveReader(navigate, source, bookId) {
    if (source?.back) history.back();
    else navigate(source?.path || bookURL(bookId), {replace: true});
}

export function Reader(props) {
    const {session, navigate} = useApp();
    if (!session.user) {
        return <Modal title="登录后阅读" close={() => leaveReader(navigate, props.source, props.bookId)}>
            <AuthDialog reading/>
        </Modal>;
    }
    return <AuthenticatedReader {...props}/>;
}

function AuthenticatedReader({bookId, params, source}) {
    const {session} = useApp();
    const owner = session.user?.id;
    const path = `/api/books/${bookId}/`;
    const load = useCallback((key, options) => loadBook(owner, key, options), [owner]);
    const {data, error} = useResource(path, load, peekBook(owner, path));
    const turnHost = useRef(null);
    const turn = useSpreadTurn(turnHost);
    if (error) return <PageError error={error}/>;
    if (!data) return <p className="boot">正在打开电子书…</p>;
    return <ReadingBook {...{path, bookId, owner, params, data, turn, turnHost, source}}/>;
}

function ReadingBook({path, bookId, owner, params, data, turn, turnHost, source}) {
    const {navigate} = useApp();
    const audiobook = useAudiobook(path, data.book, owner);
    const [audioPanel, setAudioPanel] = useState(null);
    const followed = useRef(null);
    const [bookUpdate, setBookUpdate] = useState(null);
    const [fallbackFont, setFallbackFont] = useState(false);
    const activateSystemFont = useCallback(() => setFallbackFont(true), []);
    const {chapters} = data;
    const currentBook = bookUpdate || data.book;
    const book = useMemo(() => ({...currentBook, progress: localReadingPosition(owner, bookId, currentBook.progress)}),
        [currentBook, owner, bookId, params]);
    const readable = useMemo(() => chapters.filter(row => !row.navigation), [chapters]);
    const toc = useMemo(() => data.toc?.length ? data.toc : readable.map(row => ({
        title: row.title, chapter: row.number, offset: 0, children: [],
    })), [data.toc, readable]);
    const requested = queryNumber(params, "c", book.progress?.chapter ?? null);
    const chapter = chapters.find(row => row.number === requested);
    const useRequested = chapter && (!chapter.navigation || params.has("at") || params.has("note"));
    const start = data.readingStart;
    const chapterNo = useRequested ? chapter.number : start?.chapter ?? readable[0]?.number;
    const spoken = audiobook.state === "playing" ? audiobook.position : null;
    useEffect(() => {
        if (!spoken) return;
        const key = `${spoken.chapter}:${spoken.offset}`;
        if (key === followed.current) return;
        followed.current = key;
        if (spoken.chapter !== chapterNo) navigate(urlFor(bookId, spoken.chapter, spoken.offset));
    }, [spoken?.chapter, spoken?.offset, chapterNo, bookId, navigate]);
    if (chapterNo === undefined) return <PageError error={new Error("这本书还没有可读的章节。")}/>;
    const startOffset = !useRequested && chapterNo === start?.chapter ? start.offset : 0;
    return <>
        <ReadingChapter key={params.toString()} path={path} book={book} chapters={readable} toc={toc} chapterNo={chapterNo}
            data={data} params={params} startOffset={startOffset} turn={turn} audiobook={audiobook}
            source={source} updateBook={setBookUpdate} fallbackFont={fallbackFont} activateSystemFont={activateSystemFont}
            spoken={spoken} audioPanel={audioPanel} setAudioPanel={setAudioPanel}/>
        <audio {...audiobook.audioProps}/>
        <div ref={turnHost} aria-hidden="true"/>
    </>;
}

function ReadingChapter({path, book, chapters, toc, chapterNo, params, startOffset, turn, audiobook, source, updateBook, fallbackFont,
    activateSystemFont, spoken, audioPanel, setAudioPanel, data: bookData}) {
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
    useEffect(() => {
        function start() { cacheBook(owner, path, bookData, chapterNo); }
        window.addEventListener("online", start);
        if (data) {
            // Keep the current chapter's foreground request ahead of the rest of the book.
            const neighbors = [chapters.find(row => row.number > chapterNo), chapters.findLast(row => row.number < chapterNo)];
            for (const next of neighbors) if (next) openChapter(owner, path + `chapters/${next.number}/`).catch(() => {});
            start();
        }
        return () => window.removeEventListener("online", start);
    }, [owner, path, bookData, chapterNo, chapters, data]);
    if (error) return <PageError error={error}/>;
    if (!data) return <p className="boot">正在读取正文…</p>;
    return <ReadingView path={path} book={book} chapters={chapters} toc={toc} chapter={data}
        params={params} startOffset={startOffset} turn={turn} audiobook={audiobook} source={source} updateBook={updateBook}
        fallbackFont={fallbackFont} activateSystemFont={activateSystemFont} spoken={spoken} audioPanel={audioPanel}
        setAudioPanel={setAudioPanel}/>;
}

function ReadingView({path, book, chapters, toc, chapter, params, startOffset, turn, audiobook, source, updateBook, fallbackFont,
    activateSystemFont, spoken, audioPanel, setAudioPanel}) {
    const {session, askLogin, openModal, navigate, toast, readerPreferences} = useApp();
    const {settings, theme, update: updateSettings} = readerPreferences;
    const [annotations, setAnnotations] = useState({rows: chapter.notes, marks: chapter.marks});
    const {rows, marks} = annotations;
    const [revision, setRevision] = useState(0);
    const spotlight = queryNumber(params, "note", null);
    const [panel, setPanel] = useState(() => spotlight === null ? null : "notes");
    const [passage, setPassage] = useState(null);
    const [savingBook, setSavingBook] = useState(false);
    const viewport = useRef(null), columns = useRef(null), content = useRef(null);

    const chapterIndex = chapters.findIndex(row => row.number === chapter.number);
    const previous = chapterIndex < 0 ? chapters.findLast(row => row.number < chapter.number) : chapters[chapterIndex - 1];
    const next = chapterIndex < 0 ? chapters.find(row => row.number > chapter.number) : chapters[chapterIndex + 1];
    const explicitOffset = params.has("at");
    const resume = !params.has("c") && book.progress?.chapter === chapter.number;
    const textLength = Array.from(chapter.text).length;
    const chapterEnd = params.has("end") && !explicitOffset;
    const originOffset = queryNumber(params, "at", chapterEnd ? textLength :
        resume ? book.progress.offset : startOffset);
    const originIllustration = chapterEnd && !textLength && chapter.images.length ? chapter.images.length - 1 :
        resume ? book.progress.illustration ?? null : null;
    const anchor = useRef({offset: originOffset, illustration: originIllustration, end: chapterEnd});
    const initialPositionSaved = useRef(false);
    const [visibleOffset, setVisibleOffset] = useState(originOffset);
    const {move, pageStart, followSentence, ...status} = useReadingPages(viewport, columns, content, anchor, settings, annotations, turn,
        {fallbackFont, activateSystemFont});
    const {page, breadth, ready} = status;
    const {folio, probe} = useBookPagination({owner: session.user?.id, path, chapters, toc, chapter: chapter.number, status, settings,
        fallbackFont, activateSystemFont});
    const tracking = book.saved || !book.progress;
    const {save, schedule} = useReadingProgress(path, book.id, chapter.number, anchor, tracking);
    const activePath = locateEntry(toc, chapter.number, visibleOffset)?.path ?? [];
    const finalSpread = ready && chapterIndex >= 0 && !next && page + breadth >= status.total;
    const activeSentence = spoken?.chapter === chapter.number ? spoken : null;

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
        if (!ready) return;
        anchor.current.page = folio.first ?? undefined;
        if (!tracking || initialPositionSaved.current) return;
        initialPositionSaved.current = true;
        anchor.current.percentage = readingPercentage(chapters, chapter.number, anchor.current);
        const progress = book.progress;
        if (!progress || !explicitOffset && (!progress.readingAt || (params.has("c") &&
            (progress.chapter !== chapter.number || progress.offset !== originOffset || progress.illustration !== originIllustration)))) {
            save().then(() => {
                if (!book.saved) updateBook({...book, saved: true});
            }).catch(error => toast(message(error)));
        }
    }, [ready, folio.first, book, params, explicitOffset, chapters, chapter.number, originOffset, originIllustration, tracking, updateBook, save, toast]);

    const goToPage = useCallback(position => {
        if (!position) return;
        anchor.current = {...position,
            page: folio.first === null ? undefined : folio.first + position.page - (page + 1),
            percentage: readingPercentage(chapters, chapter.number, position)};
        setVisibleOffset(position.offset);
        schedule();
    }, [folio.first, page, chapters, chapter.number, schedule]);

    useLayoutEffect(() => {
        if (ready && activeSentence) goToPage(followSentence(activeSentence));
    }, [ready, activeSentence?.offset, activeSentence?.end, status.geometry?.key]);

    const flip = useCallback(direction => {
        if (!ready || turn.busy()) return;
        const position = move(direction);
        if (position) {
            goToPage(position);
            return;
        }
        const destination = direction > 0 ? next : previous;
        if (destination) {
            const link = urlFor(book.id, destination.number);
            turn.begin(viewport.current, direction);
            navigate(direction < 0 ? `${link}&end=1` : link);
        }
    }, [ready, turn, move, goToPage, next, previous, book.id, navigate]);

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
        if (kind === "listen") return startAudio(start);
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

    function shareBook() {
        closePanel();
        openModal("分享书籍", <ShareBookForm book={book}/>);
    }

    function exitReader() {
        leaveReader(navigate, source, book.id);
    }

    async function changeReadingState(action) {
        if (!session.user) {
            closePanel();
            return askLogin(undefined, action === "complete" ? urlFor(book.id, chapter.number) + "&end=1" : undefined);
        }
        if (savingBook) return;
        setSavingBook(true);
        try {
            if (action === "shelf") {
                const {book: changed} = await api(path + "shelf/", {method: book.saved ? "DELETE" : "POST"});
                updateBook(changed);
                toast(changed.saved ? "已加入书架" : "已移出书架");
            } else {
                await save();
                const finished = action === "complete";
                const position = {chapter: chapter.number, offset: finished ? textLength : anchor.current.offset,
                    illustration: finished && !textLength && chapter.images.length ? chapter.images.length - 1 : anchor.current.illustration,
                    page: (finished ? folio.last : folio.first) ?? null, finished};
                await api(path + "progress/", {method: "POST", data: position});
                const percentage = finished ? 100 : readingPercentage(chapters, chapter.number, position);
                updateBook({...book, saved: true, progress: {...position, percentage, readingAt: new Date().toISOString()}});
                toast(finished ? "已标记读完" : "已移回在读");
                if (finished) navigate(bookURL(book.id) + "?review=write", {replace: true});
            }
            closePanel();
        } catch (failure) { toast(message(failure)); }
        finally { setSavingBook(false); }
    }

    function startAudio(offset) {
        if (!ready) return;
        if (chapter.offline || session.offline || !navigator.onLine) return toast("联网后可以听书");
        if (chapterIndex < 0 || !textLength) return toast("此页没有可朗读的正文");
        const from = offset ?? pageStart();
        if (from === null) return toast("此页没有可朗读的正文");
        closePanel();
        audiobook.start({chapter: chapter.number, offset: Math.max(0, Math.min(from, textLength - 1))}, true);
    }

    const tools = {
        search: () => { closePanel(); openModal("搜索书内", <BookSearch path={path} bookId={book.id}/>); },
        bookmark: () => { closePanel(); bookmark(); },
        shareBook,
        toggleShelf: () => changeReadingState("shelf"),
        toggleFinished: book.progress?.finished ? () => changeReadingState("reading") : null,
        shelfDisabled: chapter.offline || session.offline || savingBook,
    };

    return <div className="reader" id="reader" data-theme={theme} data-font={fallbackFont ? "system" : "web"}
        style={{"--reading-size": `${settings.size}px`, "--reading-spacing": settings.spacing}}>
        <ReadingSpread book={book} chapter={chapter} toc={toc} folio={folio} probe={probe} activateSystemFont={activateSystemFont}
            activeSentence={activeSentence}
            status={status} viewport={viewport} columns={columns} content={content} rows={rows} marks={marks} settings={settings}
            path={path} owner={session.user?.id} focusPassage={focusPassage} flip={flip} showMenu={showMenu}
            select={selectedAction} previous={previous} next={next} listeningActive={audiobook.state !== "idle"}
            finish={finalSpread ? {disabled: tools.shelfDisabled, label: book.progress?.finished ? "书评" : "读完",
                action: () => book.progress?.finished ? navigate(bookURL(book.id) + "?review=write", {replace: true}) :
                    changeReadingState("complete")} : null}
            exitReader={exitReader} showContents={() => setPanel("toc")} showSettings={() => setPanel("settings")}
            listening={<AudiobookDock player={audiobook} onStart={() => startAudio()} onOpen={() => setAudioPanel("main")}/>}/>
        <ReaderPanels panel={panel} open={setPanel} close={closePanel} book={book} toc={toc} activePath={activePath}
            chapterCount={chapters.length} settings={settings} update={updateSettings} tools={tools}
            discussion={passage && {path, chapter: chapter.number, selection: passage, revision, refresh: refreshNotes, select: selectedAction,
                offline: chapter.offline || session.offline}}
            notes={{path, chapter: chapter.number, rows, spotlight, refresh: refreshNotes, revision, bookmark}}/>
        {audioPanel && <AudiobookSheet player={audiobook} book={book} chapter={chapter} menu={audioPanel} setMenu={setAudioPanel}
            wide={breadth === 2} close={() => setAudioPanel(null)}
            navigateTo={position => {
                if (position.chapter === chapter.number) goToPage(followSentence(position));
                else navigate(urlFor(book.id, position.chapter, position.offset));
            }}/>}
    </div>;
}
