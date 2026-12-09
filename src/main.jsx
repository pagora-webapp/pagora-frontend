import {useCallback, useEffect, useRef, useState} from "react";
import {createRoot} from "react-dom/client";
import {api, urlFor} from "./api";
import {AccountDialog, AuthDialog, ImportForm, ModalHost, NoteCard, SearchDialog} from "./overlays";
import {Reader} from "./reader";
import {useResource} from "./resource";
import {AppContext, Avatar, BookCover, Empty, Icon, Link, PageError, message, useApp} from "./ui";
import "@fontsource-variable/noto-serif-sc";
import "./app.css";

const navigation = [["/", "explore", "发现"], ["/shelf/", "shelf", "书架"], ["/feed/", "feed", "读者笔记"]];
const authMessages = {
    unconfigured: "Frienden 登录尚未配置。",
    failed: "授权未完成，请重新登录。",
    provider: "暂时无法连接 Frienden，请稍后再试。",
};

function App() {
    const [route, setRoute] = useState(() => location.pathname + location.search);
    const [session, setSession] = useState(null);
    const [sessionError, setSessionError] = useState(null);
    const [modal, setModal] = useState(null);
    const [notice, showNotice] = useState("");
    const toastTimer = useRef();
    const closeModal = useCallback(() => setModal(null), []);
    const openModal = useCallback((title, content) => setModal({title, content}), []);
    const toast = useCallback(text => {
        clearTimeout(toastTimer.current);
        showNotice(text);
        toastTimer.current = setTimeout(() => showNotice(""), 3000);
    }, []);
    const navigate = useCallback((href, {replace = false} = {}) => {
        const url = new URL(href, location.origin);
        if (url.origin !== location.origin) return;
        const path = url.pathname + url.search;
        if (path !== location.pathname + location.search) history[replace ? "replaceState" : "pushState"]({}, "", path);
        closeModal();
        setRoute(path);
    }, [closeModal]);
    const askLogin = useCallback((afterLogin, invite) =>
        openModal("登录页间", <AuthDialog afterLogin={afterLogin} invite={invite}/>), [openModal]);
    const startImport = () => {
        const show = () => openModal("导入电子书", <ImportForm/>);
        session.user ? show() : askLogin(show);
    };
    useEffect(() => {
        const pending = new AbortController();
        api("/api/session/", {signal: pending.signal}).then(setSession).catch(error => {
            if (error.name !== "AbortError") setSessionError(error);
        });
        return () => { pending.abort(); clearTimeout(toastTimer.current); };
    }, []);
    useEffect(() => {
        const url = new URL(location.href);
        const authMessage = authMessages[url.searchParams.get("auth")];
        if (authMessage) {
            url.searchParams.delete("auth");
            navigate(url, {replace: true});
            toast(authMessage);
        }
        const pop = () => { closeModal(); setRoute(location.pathname + location.search); };
        window.addEventListener("popstate", pop);
        return () => window.removeEventListener("popstate", pop);
    }, [closeModal, navigate, toast]);

    const url = new URL(route, location.origin);
    const [section, key] = url.pathname.split("/").filter(Boolean);
    useEffect(() => {
        const reading = section === "read";
        document.body.classList.toggle("reading-mode", reading);
        if (!reading) {
            document.title = "Pagora · 页间";
            window.scrollTo(0, 0);
        }
    }, [section, route]);
    return <AppContext.Provider value={{session, setSession, navigate, askLogin, openModal, closeModal, toast, startImport}}>
        <a className="skip" href="#app">进入主要内容</a>
        {session && <Header path={url.pathname}/>}
        <main id="app" tabIndex={-1} aria-busy={!session && !sessionError}>
            {sessionError ? <PageError error={sessionError}/> :
                !session ? <p className="boot">正在打开页间…</p> :
                section === "read" ? <Reader key={`${route}:${session.user?.id || ""}`} bookId={key} params={url.searchParams}/> :
                section === "join" ? <JoinPage key={key} code={key}/> :
                section === "feed" ? <FeedPage key={session.user?.id || "guest"}/> :
                <LibraryPage key={`${section || "home"}:${session.user?.id || ""}`} page={section}/>}
        </main>
        <ModalHost modal={modal} close={closeModal}/>
        <div id="toast" role="status" aria-live="polite" className={notice ? "visible" : ""}>{notice}</div>
    </AppContext.Provider>;
}

function Header({path}) {
    const {session, askLogin, openModal, startImport, toast} = useApp();
    async function search() {
        try {
            const {catalog, featured} = await api("/api/library/");
            openModal("搜索书籍", <SearchDialog books={[...catalog, ...featured]}/>);
        } catch (error) { toast(message(error)); }
    }
    return <header className="topbar"><div className="top-inner">
        <Link href="/" className="brand" aria-label="页间首页">
            <span className="brand-mark"><Icon name="brand" size={22}/></span>
            <span className="brand-name">Pagora<span className="brand-divider"/><span>页间</span></span>
        </Link>
        <nav aria-label="主导航">{navigation.map(([url, glyph, label]) =>
            <Link key={url} href={url} aria-current={path === url ? "page" : undefined}>
                <Icon name={glyph} size={18}/><span>{label}</span></Link>)}</nav>
        <div className="top-actions">
            <button className="icon-button search-top" onClick={search} aria-label="搜索书籍"><Icon name="search" size={22}/></button>
            <button className="button primary import-button" onClick={startImport} aria-label="导入书籍"><Icon name="upload" size={17}/><span>导入书籍</span></button>
            <button className="account icon-button" onClick={() => session.user ? openModal("我的账户", <AccountDialog/>) : askLogin()}
                aria-label={session.user ? "我的账户" : "登录"}><Avatar user={session.user}/></button>
        </div>
    </div></header>;
}

function LibraryPage({page}) {
    const {data, error} = useResource("/api/library/");
    if (error) return <PageError error={error}/>;
    if (!data) return <p className="boot">正在读取书架…</p>;
    return page === "shelf" ? <Shelf books={data.shelf}/> : <Discover library={data}/>;
}

function Discover({library}) {
    const {startImport} = useApp();
    const hero = library.featured.find(book => book.cover === "sage") || library.featured[0];
    const inProgress = library.shelf.find(book => book.progress && !book.progress.finished &&
        (book.progress.chapter > 0 || book.progress.offset > 0));
    const selection = library.featured.filter(book => book.id !== hero?.id);
    const {data, error} = useResource("/api/feed/");
    const editorial = data?.notes.filter(item => item.user.name === "页间编辑部") || [];
    const note = editorial.find(item => item.book.id === hero?.id) || editorial[0] || data?.notes[0];
    return <div className="page">
        <section className="hero-grid" aria-label="发现书籍">
            <div className="hero">
                <div className="hero-copy">
                    <p className="hero-kicker"><span/>共读图书馆</p>
                    <h1>在字里行间，<br/>与思想相遇。</h1>
                    <p className="hero-en" lang="en">Meet between the lines.</p>
                    {inProgress || hero ? <Link className="button primary" href={urlFor((inProgress || hero).id)}>
                        {inProgress ? "继续阅读" : "翻开第一本书"} <Icon name="arrow" size={18}/></Link> :
                        <button className="button primary" onClick={startImport}>导入一本书</button>}
                </div>
                {hero && <Link href={urlFor(hero.id)} className="hero-art" aria-label={`阅读${hero.title}`}>
                    <span className="hero-halo"/><span className="hero-fold"/><span className="hero-rings"/>
                    <BookCover book={hero} extra="hero-cover"/></Link>}
            </div>
            <aside className="editor-note" aria-label="页间笔记">
                <div className="editor-label"><Icon name="quote" size={25}/><span>页间摘记</span></div>
                {note ? <>
                    <blockquote>“{note.quote || note.body}”</blockquote>
                    <p>《{note.book.title}》 <span>·</span> {note.user.name}</p>
                    <Link href={urlFor(note.book.id, note.chapter, note.start, note.id)} className="text-link">
                        读这一段 <Icon name="arrow" size={17}/></Link>
                </> : <p>{error ? "暂时无法加载摘记。" : data ? "翻开一本书，选中一段文字，记下你的想法。" : ""}</p>}
            </aside>
        </section>
        <section className="book-section"><div className="section-head"><div><h2>页间选读</h2>
            <p>从一篇短读开始，看看这一页留下了什么。</p></div>
            <Link className="text-link" href="/shelf/">我的书架 <Icon name="arrow" size={17}/></Link></div>
            <Tiles books={selection.length ? selection : library.featured}/>
        </section>
        {!!library.shelf.length && <section className="book-section shelf-preview">
            <div className="section-head"><h2>接着读</h2><Link className="text-link" href="/shelf/">
                全部书籍 <Icon name="arrow" size={17}/></Link></div><Tiles books={library.shelf.slice(0, 4)}/>
        </section>}
        <footer>Pagora · 页间</footer>
    </div>;
}

function Tiles({books}) {
    if (!books.length) return null;
    return <div className="books-grid">{books.map(book => <Link className="book-tile" href={urlFor(book.id)} key={book.id}>
        <div className={`cover-stage cover-stage-${book.cover}`}><BookCover book={book}/>
            {book.progress?.finished && <span className="read-tag">已读完</span>}</div>
        <h3>{book.title}</h3><p>{book.author}{book.format !== "sample" ? ` · ${book.format.toUpperCase()}` : ""}</p>
        {book.progress && !book.progress.finished && <span className="tile-progress">第 {book.progress.chapter + 1} / {book.chapterCount} 节</span>}
    </Link>)}</div>;
}

const shelfFilters = [
    ["全部", () => true], ["在读", book => !book.progress?.finished],
    ["已读完", book => book.progress?.finished], ["本地导入", book => book.owned],
];

function Shelf({books}) {
    const {session, startImport, askLogin} = useApp();
    const [filter, setFilter] = useState(0);
    const visible = books.filter(shelfFilters[filter][1]);
    return <div className="page narrow-top">
        <div className="section-head page-heading"><div><h1>我的书架</h1><p>在读、读完，以及想留到下次的书。</p></div>
            <button className="button primary" onClick={startImport}><Icon name="upload" size={18}/> 导入书籍</button></div>
        <div className="filters" aria-label="书架筛选">{shelfFilters.map(([label], index) =>
            <button className={`filter ${index === filter ? "selected" : ""}`} key={label}
                aria-pressed={index === filter} onClick={() => setFilter(index)}>{label}</button>)}</div>
        {visible.length ? <Tiles books={visible}/> : <Empty icon="shelf" title={session.user ? "这里还没有书" : "登录即可使用你的书架"}>
            <p>{session.user ? "把喜欢的书加入书架，或导入你已有的电子书。" : "在线保存阅读进度、划线和想法。"}</p>
            {session.user ? <Link href="/" className="button">去发现书籍</Link> : <button className="button primary" onClick={() => askLogin()}>登录页间</button>}
        </Empty>}
    </div>;
}

function FeedPage() {
    const {session, askLogin, toast} = useApp();
    const [scope, setScope] = useState("all");
    const [result, setResult] = useState({});
    const [busy, setBusy] = useState(false);
    const latest = useRef(0);
    const load = useCallback(async before => {
        const count = ++latest.current;
        setBusy(true);
        try {
            const fetched = await api(`/api/feed/?scope=${scope}${before ? `&before=${before}` : ""}`);
            if (latest.current === count) setResult(previous => ({scope, ...fetched,
                notes: before ? [...previous.notes, ...fetched.notes] : fetched.notes}));
        } catch (error) {
            if (latest.current === count) setResult({scope, error});
        } finally {
            if (latest.current === count) setBusy(false);
        }
    }, [scope]);
    useEffect(() => { load(); return () => { latest.current++; }; }, [load]);
    return <div className="page narrow-top">
        <div className="section-head page-heading"><div><h1>读者笔记</h1><p>从书里的同一句话，读到不同的想法。</p></div></div>
        <div className="filters" aria-label="读者笔记筛选">{[["all", "全部笔记"], ["following", "关注的人"]].map(([id, label]) =>
            <button key={id} className={`filter ${id === scope ? "selected" : ""}`} aria-pressed={id === scope}
                onClick={() => id === "following" && !session.user ? askLogin() : setScope(id)}>{label}</button>)}</div>
        <div className="feed-layout">
            <div>{result.scope !== scope ? <p className="muted">正在打开读者笔记…</p> : result.error ?
                <Empty title="无法读取笔记"><p>{message(result.error)}</p></Empty> :
                result.notes.length ? result.notes.map(note => <NoteCard note={note} refresh={() => load()} feed key={note.id}/>) :
                <Empty title="暂时没有笔记"><p>遇到喜欢的想法时，可以关注它的作者。</p></Empty>}
                {result.more && result.scope === scope && <button className="button" disabled={busy}
                    onClick={() => load(result.more).catch(error => toast(message(error)))}>加载更多</button>}</div>
            <aside className="feed-aside"><Icon name="quote" size={27}/><h2>共读从一句话开始</h2>
                <p>在书里选中一段文字。将想法设为共读可见，能读这本书的人就能看到。</p>
                <Link href="/" className="text-link">去翻一本书 <Icon name="arrow" size={17}/></Link></aside>
        </div>
    </div>;
}

function JoinPage({code}) {
    const {session, askLogin, navigate, toast} = useApp();
    const endpoint = `/api/join/${code}/`;
    const {data, error} = useResource(endpoint);
    const [busy, setBusy] = useState(false);
    if (error) return <PageError error={error}/>;
    if (!data) return <p className="boot">正在读取邀请…</p>;
    async function join() {
        if (!session.user) return askLogin(undefined, code);
        setBusy(true);
        try {
            const {book} = await api(endpoint, {method: "POST"});
            navigate(urlFor(book));
            toast("已加入共读");
        } catch (failure) { toast(message(failure)); }
        finally { setBusy(false); }
    }
    return <div className="page join-page"><Empty icon="users" title={`一起读《${data.title}》`}>
        <p>{data.author ? `${data.author} · ` : ""}加入共读，书友可以在同一段原文下交流。</p>
        <button className="button primary" onClick={join} disabled={busy}>{session.user ? "加入共读" : "登录并加入"}</button>
    </Empty></div>;
}

createRoot(document.getElementById("root")).render(<App/>);
