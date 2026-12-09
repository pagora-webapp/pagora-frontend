import {useCallback, useEffect, useLayoutEffect, useRef, useState} from "react";
import {api, apiUrl, urlFor} from "./api";
import {NoteEditor} from "./overlays";
import {BookSearch} from "./reader-book-actions";
import {BookVisibilityForm} from "./book-visibility";
import {loadChapter} from "./reader-content";
import {useReadingPages} from "./reader-pagination";
import {ReaderPanels} from "./reader-panels";
import {useReadingProgress} from "./reader-progress";
import {ReadingSpread} from "./reader-spread";
import {locateEntry} from "./reader-toc";
import {useResource} from "./resource";
import {Icon, PageError, message, useApp} from "./ui";

const preferenceKey = "pagora-reader-settings";
const defaults = {theme: "paper", size: 19, spacing: 1.95, showMarks: true};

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
    const chapterPath = path + `chapters/${chapterNo}/`;
    const {data, error} = useResource(chapterPath);
    const contentUrl = data?.content ? new URL(data.content, apiUrl(chapterPath)).href : null;
    const payload = useResource(contentUrl, loadChapter);
    if (error || payload.error) return <PageError error={error || payload.error}/>;
    if (!data || !payload.data) return <p className="boot">正在读取正文…</p>;
    const images = payload.data.images.map(image => ({...image, ...data.imageMetadata?.[image.key]}));
    return <ReadingView path={path} initialBook={book} chapters={chapters} toc={toc} chapter={{...data, ...payload.data, images}}
        params={params} startOffset={startOffset}/>;
}

function ReadingView({path, initialBook, chapters, toc, chapter, params, startOffset}) {
    const {session, askLogin, openModal, closeModal, navigate, toast} = useApp();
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
        document.title = `${initialBook.title} · 页间`;
        window.scrollTo(0, 0);
    }, [initialBook.title]);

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
        setRows(updated.notes);
        setRevision(value => value + 1);
    }

    async function note(fields) {
        await api(path + "notes/", {method: "POST", data: {...fields, chapter: chapter.number}});
        await refreshNotes();
    }

    async function selectedAction({start, end, quote}, kind) {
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
                {book.owned && !book.featured && <>
                    <button className="button" onClick={() => openModal("书籍可见性", <BookVisibilityForm book={book} update={setBook}/>)}>
                        {book.visibility === "public" ? "公开" : "私密"} · 修改可见性</button>
                    <a className="button" href={apiUrl(path + "source/")}><Icon name="download" size={17}/> 下载原文件</a>
                </>}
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

    return <div className="reader" id="reader" data-theme={settings.theme}
        style={{"--reading-size": `${settings.size}px`, "--reading-spacing": settings.spacing}}>
        <ReadingSpread book={book} chapter={chapter} sectionContext={sectionContext} leadWithSourceHeading={Boolean(sourceTitle)}
            status={status} viewport={viewport} columns={columns} content={content} rows={rows} settings={settings}
            path={path} focusNote={focusNote} flip={flip} showMenu={showMenu} select={selectedAction} previous={previous} next={next}/>
        <ReaderPanels panel={panel} open={setPanel} close={closePanel} book={book} toc={toc} activePath={activePath}
            chapterCount={chapters.length} settings={settings} update={updateSettings} tools={tools}
            notes={{path, chapter: chapter.number, rows, spotlight, refresh: refreshNotes, revision, bookmark}}/>
    </div>;
}
