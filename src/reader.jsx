import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {api, bookURL, urlFor} from "./api";
import {useAudioCoverage} from "./audio-coverage";
import {useAudiobook} from "./audiobook";
import {AudiobookControl} from "./audiobook-player";
import {useBookPagination} from "./book-pagination";
import {NoteEditor} from "./overlays";
import {BookSearch} from "./reader-book-actions";
import {cacheBook, loadBook, openChapter, peekBook, peekChapter, updateChapterNotes} from "./offline-books";
import {useReadingPages} from "./reader-pagination";
import {ReaderPanels} from "./reader-panels";
import {localReadingPosition, readingPercentage, useReadingProgress} from "./reader-progress";
import {readDevicePosition, rememberDevicePosition} from "./reading-session";
import {ReadingSpread} from "./reader-spread";
import {sentenceAt} from "./reader-text";
import {locateEntry} from "./reader-toc";
import {useSpreadTurn} from "./reader-turn";
import {useResource} from "./resource";
import {ShareBookForm, ShareExcerptForm} from "./sharing";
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

export function Reader({bookId, params, source, resumeDevice}) {
    const {session} = useApp();
    const owner = session.user?.id;
    const path = `/api/books/${bookId}/`;
    const load = useCallback((key, options) => loadBook(owner, key, options), [owner]);
    const {data, error, retry} = useResource(path, load, peekBook(owner, path));
    const turnHost = useRef(null);
    const turn = useSpreadTurn(turnHost);
    if (error) return <PageError error={error} retry={retry} back={source?.path}/>;
    if (!data) return <p className="boot">正在打开电子书…</p>;
    return <ReadingBook {...{path, bookId, owner, params, data, turn, turnHost, source, resumeDevice}}/>;
}

function ReadingBook({path, bookId, owner, params, data, turn, turnHost, source, resumeDevice}) {
    const {navigate, toast} = useApp();
    const audiobook = useAudiobook(path, data.book, owner, resumeDevice);
    const [initialDevice] = useState(() => resumeDevice || (owner == null && !params.size) ? readDevicePosition(owner, bookId) : null);
    const initialQuery = useRef(params.toString());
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
    const query = params.toString();
    const device = query === initialQuery.current && chapters.some(row => row.number === initialDevice?.chapter) ? initialDevice : null;
    useEffect(() => {
        if (query !== initialQuery.current) initialQuery.current = null;
    }, [query]);
    const requested = device?.chapter ?? queryNumber(params, "c", book.progress?.chapter ?? null);
    const chapter = chapters.find(row => row.number === requested);
    const useRequested = chapter && (device || !chapter.navigation || params.has("at") || params.has("note"));
    const start = data.readingStart;
    const chapterNo = useRequested ? chapter.number : start?.chapter ?? readable[0]?.number;
    const spoken = audiobook.state === "playing" && !audiobook.waiting ? audiobook.position : null;
    const listeningPosition = spoken ?? audiobook.waiting;
    useEffect(() => {
        if (audiobook.error) toast(audiobook.error);
    }, [audiobook.error, toast]);
    useEffect(() => {
        if (!listeningPosition) return;
        const key = `${listeningPosition.chapter}:${listeningPosition.offset}`;
        if (key === followed.current) return;
        followed.current = key;
        if (listeningPosition.chapter !== chapterNo) navigate(urlFor(bookId, listeningPosition.chapter, listeningPosition.offset));
    }, [listeningPosition, chapterNo, bookId, navigate]);
    if (chapterNo === undefined) return <PageError error={new Error("这本书还没有可读的章节。")}/>;
    const startOffset = !useRequested && chapterNo === start?.chapter ? start.offset : 0;
    return <>
        <ReadingChapter key={query} path={path} book={book} chapters={readable} toc={toc} chapterNo={chapterNo}
            data={data} params={params} device={device} startOffset={startOffset} turn={turn} audiobook={audiobook}
            source={source} updateBook={setBookUpdate} fallbackFont={fallbackFont} activateSystemFont={activateSystemFont}
            spoken={spoken}/>
        <audio {...audiobook.audioProps}/>
        <div ref={turnHost} aria-hidden="true"/>
    </>;
}

function ReadingChapter({path, book, chapters, toc, chapterNo, params, device, startOffset, turn, audiobook, source, updateBook, fallbackFont,
    activateSystemFont, spoken, data: bookData}) {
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
    const {data, error, retry} = useResource(chapterPath, load, peekChapter(owner, chapterPath));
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
    if (error) return <PageError error={error} retry={retry} back={bookURL(book.id)} backLabel="返回书籍"/>;
    if (!data) return <p className="boot">正在读取正文…</p>;
    return <ReadingView path={path} book={book} chapters={chapters} toc={toc} chapter={data}
        params={params} device={device} startOffset={startOffset} turn={turn} audiobook={audiobook} source={source} updateBook={updateBook}
        fallbackFont={fallbackFont} activateSystemFont={activateSystemFont} spoken={spoken}/>;
}

function ReadingView({path, book, chapters, toc, chapter, params, device, startOffset, turn, audiobook, source, updateBook, fallbackFont,
    activateSystemFont, spoken}) {
    const {session, openModal, navigate, toast, readerPreferences} = useApp();
    const owner = session.user?.id;
    const signedIn = Boolean(session.user);
    const {settings, theme, update: updateSettings} = readerPreferences;
    const [annotations, setAnnotations] = useState({rows: chapter.notes, marks: chapter.marks});
    const {rows, marks} = annotations;
    const [revision, setRevision] = useState(0);
    const spotlight = device ? null : queryNumber(params, "note", null);
    const [passage, setPassage] = useState(() => {
        const start = queryNumber(params, "at", -1), end = queryNumber(params, "discussion", -1);
        if (start < 0 || end <= start || end - start > 800 || end > chapter.textLength) return null;
        const quote = Array.from(chapter.text).slice(start, end).join("");
        return quote ? {start, end, quote} : null;
    });
    const [panel, setPanel] = useState(() => passage ? "discussion" : spotlight === null ? null : "notes");
    const [savingBook, setSavingBook] = useState(false);
    const viewport = useRef(null), columns = useRef(null), content = useRef(null);

    const chapterIndex = chapters.findIndex(row => row.number === chapter.number);
    const previous = chapterIndex < 0 ? chapters.findLast(row => row.number < chapter.number) : chapters[chapterIndex - 1];
    const next = chapterIndex < 0 ? chapters.find(row => row.number > chapter.number) : chapters[chapterIndex + 1];
    const explicitOffset = params.has("at");
    const jumpColumn = !device && !explicitOffset ? queryNumber(params, "leaf", null) : null;
    const resume = !params.has("c") && book.progress?.chapter === chapter.number;
    const textLength = Array.from(chapter.text).length;
    const chapterEnd = !device && params.has("end") && !explicitOffset;
    const originOffset = device ? Math.min(device.offset, textLength) : queryNumber(params, "at", chapterEnd ? textLength :
        resume ? book.progress.offset : startOffset);
    const originIllustration = device ? device.illustration ?? null :
        chapterEnd && !textLength && chapter.images.length ? chapter.images.length - 1 :
            resume ? book.progress.illustration ?? null : null;
    const anchor = useRef({offset: originOffset, illustration: originIllustration, end: chapterEnd, column: jumpColumn});
    const initialPositionSaved = useRef(false);
    const followingAudio = useRef(false);
    const [visibleOffset, setVisibleOffset] = useState(originOffset);
    const {move, jump, pageStart, followSentence, ...status} = useReadingPages(viewport, columns, content, anchor, settings, annotations, turn,
        {fallbackFont, activateSystemFont});
    const {page, breadth, ready} = status;
    const {folio, probe, locationFor} = useBookPagination({owner: session.user?.id, path, chapters, toc, chapter: chapter.number, status, settings,
        fallbackFont, activateSystemFont});
    const tracking = signedIn && (book.saved || !book.progress || audiobook.state !== "idle");
    const {save, schedule} = useReadingProgress(path, book.id, chapter.number, anchor, tracking);
    const activePath = locateEntry(toc, chapter.number, visibleOffset)?.path ?? [];
    const finalSpread = ready && chapterIndex >= 0 && !next && page + breadth >= status.total;
    const activeSentence = spoken?.chapter === chapter.number ? spoken : null;
    const listening = audiobook.state === "playing" || Boolean(audiobook.waiting);
    const audioRanges = useAudioCoverage(path, owner, book.id, chapter.number, audiobook.readyRanges[chapter.number], listening);
    const upcoming = audiobook.waiting ?? (listening ? audiobook.pendingAhead : null);
    const waitingOffset = upcoming?.chapter === chapter.number ? upcoming.offset : null;
    const foregroundWait = Boolean(audiobook.waiting);
    const bufferingCue = foregroundWait && audiobook.state === "playing" && waitingOffset !== null ? audiobook.waiting : null;
    const bufferingCursor = bufferingCue ? audiobook.cursor : null;
    const waitingSentence = useMemo(() => {
        if (waitingOffset === null) return null;
        if (bufferingCue) return {...bufferingCue, cursor: bufferingCursor ?? waitingOffset};
        const letters = Array.from(chapter.text);
        let cursor = waitingOffset;
        while (cursor < letters.length && !letters[cursor].trim()) cursor++;
        if (cursor === letters.length) return null;
        if (!foregroundWait && audioRanges.some(range => range.start <= cursor && cursor < range.end)) return null;
        const sentence = sentenceAt(chapter.text, cursor);
        return sentence && {offset: foregroundWait ? sentence.start : Math.max(sentence.start, cursor), end: sentence.end, cursor};
    }, [chapter.text, waitingOffset, foregroundWait, audioRanges, bufferingCue, bufferingCursor]);

    useLayoutEffect(() => {
        if (ready && foregroundWait && waitingSentence) followSentence(waitingSentence, waitingSentence.cursor);
    }, [ready, foregroundWait, waitingSentence, status.geometry?.key]);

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
        if (!ready || foregroundWait) return;
        anchor.current.page = folio.first ?? undefined;
        if (initialPositionSaved.current) return;
        initialPositionSaved.current = true;
        anchor.current.percentage = readingPercentage(chapters, chapter.number, anchor.current);
        if (jumpColumn !== null) setVisibleOffset(anchor.current.offset);
        rememberDevicePosition(owner, book.id, chapter.number, anchor.current);
        if (device || activeSentence || !tracking) return;
        const progress = book.progress;
        if (jumpColumn !== null || !progress || !explicitOffset && (!progress.readingAt || (params.has("c") &&
            (progress.chapter !== chapter.number || progress.offset !== originOffset || progress.illustration !== originIllustration)))) {
            save().then(() => {
                if (!book.saved) updateBook({...book, saved: true});
            }).catch(error => toast(message(error)));
        }
    }, [ready, folio.first, book, params, explicitOffset, chapters, chapter.number, originOffset, originIllustration,
        tracking, updateBook, save, toast, owner, device, activeSentence, foregroundWait, jumpColumn]);

    const goToPage = useCallback(position => {
        if (!position) return;
        anchor.current = {...position,
            page: folio.first === null ? undefined : folio.first + position.page - (page + 1),
            percentage: readingPercentage(chapters, chapter.number, position)};
        setVisibleOffset(position.offset);
        rememberDevicePosition(owner, book.id, chapter.number, anchor.current);
        schedule();
    }, [folio.first, page, chapters, chapter.number, schedule, owner, book.id]);

    useLayoutEffect(() => {
        if (!activeSentence) {
            followingAudio.current = false;
            return;
        }
        if (!ready) return;
        const offset = audiobook.cursor ?? activeSentence.offset;
        const destination = followSentence(activeSentence, offset);
        if (destination || !followingAudio.current) {
            goToPage({page: destination?.page ?? page + 1, offset, illustration: null});
            followingAudio.current = true;
        }
    }, [ready, activeSentence, audiobook.cursor, status.geometry?.key, page, followSentence, goToPage]);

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

    function jumpToPage(number) {
        const destination = locationFor(number);
        if (!destination) return false;
        if (listening) audiobook.pause();
        closePanel();
        if (destination.chapter === chapter.number) goToPage(jump(destination.column));
        else navigate(`${urlFor(book.id, destination.chapter)}&leaf=${destination.column}`);
        return true;
    }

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
        if (!signedIn) return;
        if (kind === "listen") return startAudio(start);
        if (chapter.offline || !navigator.onLine) return toast(kind === "share" ? "联网后可以生成书摘链接" : "联网后可以保存划线和想法");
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
        if (!signedIn) return;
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
        if (!signedIn || savingBook) return;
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
        if (!signedIn || !ready) return;
        if (chapterIndex < 0 || !textLength) return toast("此页没有可朗读的正文");
        const from = offset ?? pageStart();
        if (from === null) return toast("此页没有可朗读的正文");
        closePanel();
        audiobook.start({chapter: chapter.number, offset: Math.max(0, Math.min(from, textLength - 1))}, true);
    }

    const tools = {
        search: () => { closePanel(); openModal("搜索书内", <BookSearch path={path} bookId={book.id}/>); },
        bookmark: signedIn ? () => { closePanel(); bookmark(); } : null,
        shareBook,
        toggleShelf: signedIn ? () => changeReadingState("shelf") : null,
        toggleFinished: signedIn && book.progress?.finished ? () => changeReadingState("reading") : null,
        shelfDisabled: chapter.offline || session.offline || savingBook,
        listening: audiobook.state !== "idle" && audiobook.state !== "finished" ? {
            sleep: audiobook.sleep, chooseSleep: audiobook.chooseSleep,
            stop: () => { audiobook.stop(); closePanel(); },
        } : null,
    };

    return <div className="reader" id="reader" data-theme={theme} data-font={fallbackFont ? "system" : "web"}
        style={{"--reading-size": `${settings.size}px`, "--reading-spacing": settings.spacing}}>
        <ReadingSpread book={book} chapter={chapter} toc={toc} folio={folio} probe={probe} activateSystemFont={activateSystemFont}
            signedIn={signedIn}
            activeSentence={activeSentence} waitingSentence={waitingSentence} audioRanges={audioRanges} listeningText={listening}
            status={status} viewport={viewport} columns={columns} content={content} rows={rows} marks={marks} settings={settings}
            path={path} owner={session.user?.id} focusPassage={focusPassage} flip={flip} showMenu={showMenu}
            select={selectedAction} previous={previous} next={next}
            finish={signedIn && finalSpread ? {disabled: tools.shelfDisabled, label: book.progress?.finished ? "书评" : "读完",
                action: () => book.progress?.finished ? navigate(bookURL(book.id) + "?review=write", {replace: true}) :
                    changeReadingState("complete")} : null}
            exitReader={exitReader} showContents={() => setPanel("toc")} showSettings={() => setPanel("settings")}
            showJump={() => setPanel("jump")}
            listening={signedIn && <AudiobookControl player={audiobook} onStart={() => startAudio()}/>}/>
        <ReaderPanels panel={panel} open={setPanel} close={closePanel} book={book} toc={toc} activePath={activePath}
            chapterCount={chapters.length} settings={settings} update={updateSettings} tools={tools} folio={folio} jump={jumpToPage}
            discussion={passage && {path, chapter: chapter.number, selection: passage, revision, refresh: refreshNotes, select: selectedAction,
                offline: chapter.offline || session.offline}}
            notes={{path, chapter: chapter.number, rows, spotlight, refresh: refreshNotes, revision, bookmark}}/>
    </div>;
}
