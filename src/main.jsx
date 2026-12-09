import {useCallback, useEffect, useRef, useState} from "react";
import {createRoot} from "react-dom/client";
import {api, urlFor} from "./api";
import {BookTiles, Shelf} from "./bookshelf";
import {InstallNotice, UpdateNotice, useInstallation} from "./install";
import {installMobileInteractions} from "./mobile-interactions";
import {AuthDialog, ImportForm, ModalHost, SearchDialog} from "./overlays";
import {AccountDrawer} from "./account";
import {useAppearance, usePageTheme} from "./appearance";
import {FriendsPage} from "./friends";
import {Reader, useReaderPreferences} from "./reader";
import {useResource} from "./resource";
import {SharedContent} from "./sharing";
import {canUseOffline, libraryPath, loadLibrary, rememberSession, restoreOfflineSession} from "./offline-books";
import {Toast} from "./surfaces";
import {AppContext, Avatar, BookCover, Empty, Icon, Link, PageError, message, useApp} from "./ui";
import pagoraLogo from "./assets/pagora-logo.svg";
import "@fontsource-variable/noto-serif-sc";
import "./app.css";
import "./reader.css";

const navigation = [["/", "explore", "发现"], ["/shelf/", "shelf", "书架"], ["/friends/", "users", "好友圈"]];
const authMessages = {
    unconfigured: "Frienden 登录尚未配置。",
    failed: "授权未完成，请重新登录。",
    provider: "暂时无法连接 Frienden，请稍后再试。",
    phone: "请先在 Frienden 验证手机号，再重新授权。",
    conflict: "空间未绑定。请选择使用同一已验证手机号的 Frienden 账号。",
    linked: "已连接 Frienden 空间。",
    frienden_sync: "已登录页间，好友绑定暂未确认，可到账户重新连接。",
};

function App() {
    const [route, setRoute] = useState(() => location.pathname + location.search);
    const [session, setSession] = useState(null);
    const [sessionError, setSessionError] = useState(null);
    const [modal, setModal] = useState(null);
    const [account, setAccount] = useState(null);
    const [notice, showNotice] = useState("");
    const toastTimer = useRef();
    const installation = useInstallation();
    const appearance = useAppearance();
    const readerPreferences = useReaderPreferences(appearance.dark);
    const openAccount = useCallback(section => {
        setModal(null);
        setAccount(section || "main");
    }, []);
    const closeAccount = useCallback(() => setAccount(null), []);
    const closeModal = useCallback(() => setModal(null), []);
    const openModal = useCallback((title, content) => {
        setAccount(null);
        setModal({title, content});
    }, []);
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
        setAccount(null);
        setRoute(path);
    }, [closeModal]);
    const askLogin = useCallback(afterLogin => openModal("登录页间", <AuthDialog afterLogin={afterLogin}/>), [openModal]);
    const startImport = () => openModal("导入电子书", <ImportForm/>);
    useEffect(installMobileInteractions, []);
    useEffect(() => {
        const pending = new AbortController();
        const recover = () => api("/api/session/", {signal: pending.signal}).then(result => {
            setSession(result);
            setSessionError(null);
            rememberSession(result);
        }).catch(async error => {
            if (pending.signal.aborted) return;
            const saved = canUseOffline(error) && await restoreOfflineSession();
            if (saved) setSession(saved);
            else setSessionError(error);
        });
        recover();
        window.addEventListener("online", recover);
        return () => {
            pending.abort();
            window.removeEventListener("online", recover);
            clearTimeout(toastTimer.current);
        };
    }, []);
    useEffect(() => {
        const url = new URL(location.href);
        const authMessage = authMessages[url.searchParams.get("auth")];
        const authorization = url.searchParams.get("account") === "frienden";
        if (authMessage || authorization) {
            url.searchParams.delete("auth");
            url.searchParams.delete("account");
            navigate(url, {replace: true});
            if (authMessage) toast(authMessage);
            if (authorization) openAccount("frienden");
        }
        const pop = () => { closeModal(); setAccount(null); setRoute(location.pathname + location.search); };
        window.addEventListener("popstate", pop);
        return () => window.removeEventListener("popstate", pop);
    }, [closeModal, navigate, openAccount, toast]);

    const url = new URL(route, location.origin);
    const [section, key] = url.pathname.split("/").filter(Boolean);
    usePageTheme(appearance.dark, section === "read" ? readerPreferences.theme : null);
    const shareType = url.searchParams.has("excerpt") ? "excerpt" : url.searchParams.has("book") ? "book" : null;
    const shareId = !section && shareType ? url.searchParams.get(shareType) : null;
    const creditId = shareType === "book" ? url.searchParams.get("share") : null;
    useEffect(() => {
        const reading = section === "read";
        if (!reading) {
            document.title = "Pagora · 页间";
            window.scrollTo(0, 0);
        }
    }, [section, route]);
    return <AppContext.Provider value={{session, setSession, navigate, askLogin, openModal, closeModal, toast,
        startImport, installation, appearance, readerPreferences, openAccount, closeAccount}}>
        <a className="skip" href="#app">进入主要内容</a>
        {session && section !== "read" && <Header path={section === "feed" ? "/friends/" : url.pathname}/>}
        <main id="app" tabIndex={-1} aria-busy={!session && !sessionError}>
            {sessionError ? <PageError error={sessionError}/> :
                !session ? <p className="boot">正在打开页间…</p> :
                section === "read" ? <Reader key={`${route}:${session.user?.id || ""}`} bookId={key} params={url.searchParams}/> :
                (section === "friends" || section === "feed") ? <FriendsPage key={session.user?.id || "guest"}/> :
                <LibraryPage key={`${route}:${session.user?.id || ""}`} page={section}
                    imported={url.searchParams.has("imported") || url.searchParams.has("uploads")}/>}
        </main>
        {session && <AccountDrawer section={account}/>}
        {session && shareId !== null && <SharedContent key={`${shareType}:${shareId}:${creditId}`} type={shareType}
            id={shareId} creditId={creditId} close={() => navigate("/", {replace: true})}/>}
        <ModalHost modal={modal} close={closeModal}/>
        <Toast message={notice}/>
        <UpdateNotice/>
    </AppContext.Provider>;
}

function Header({path}) {
    const {session, openAccount, openModal, toast} = useApp();
    async function search() {
        try {
            const {catalog, featured} = await loadLibrary(session.user?.id, libraryPath, {});
            openModal("搜索书籍", <SearchDialog books={[...catalog, ...featured]}/>);
        } catch (error) { toast(message(error)); }
    }
    return <header className="topbar"><div className="top-inner">
        <Link href="/" className="brand" aria-label="页间首页">
            <img className="brand-logo" src={pagoraLogo} width="1024" height="320" alt=""/>
            <span className="brand-name">页间</span>
        </Link>
        <nav aria-label="主导航">{navigation.map(([url, glyph, label]) =>
            <Link key={url} href={url} aria-current={path === url ? "page" : undefined}>
                <Icon name={glyph} size={18}/><span>{label}</span></Link>)}</nav>
        <div className="top-actions">
            <button className="icon-button search-top" onClick={search} aria-label="搜索书籍"><Icon name="search" size={22}/></button>
            <button className="account icon-button" onClick={() => openAccount()} aria-label="我的账户"
                aria-haspopup="dialog"><Avatar user={session.user}/></button>
        </div>
    </div></header>;
}

function LibraryPage({page, imported}) {
    const {session} = useApp();
    const owner = session.user?.id;
    const load = useCallback((path, options) => loadLibrary(owner, path, options), [owner]);
    const {data, error} = useResource(libraryPath, load);
    if (error) return <PageError error={error}/>;
    if (!data) return <p className="boot">正在读取书架…</p>;
    return data.offline || page === "shelf" ? <Shelf library={data} imported={imported}/> : <Discover library={data}/>;
}

function Discover({library}) {
    const hero = library.featured.find(book => book.cover === "sage") || library.featured[0];
    const reading = library.shelf.filter(book => book.progress && !book.progress.finished);
    const inProgress = reading[0];
    const selection = library.featured.filter(book => book.id !== hero?.id);
    const publicBooks = library.catalog.filter(book => book.visibility === "public");
    const displayBook = inProgress || hero || publicBooks[0];
    const {data} = useResource("/api/feed/");
    const editorial = data?.notes.filter(item => item.user.name === "页间编辑部") || [];
    const note = editorial.find(item => item.book.id === hero?.id) || editorial[0] || data?.notes[0];
    return <div className="page">
        <section className={`hero-grid${note ? "" : " hero-grid-single"}`} aria-label="发现书籍">
            <div className="hero">
                <div className="hero-copy">
                    <p className="hero-kicker"><span/>共读图书馆</p>
                    <h1>在字里行间，<br/>与思想相遇。</h1>
                    <p className="hero-en" lang="en">Meet between the lines.</p>
                    {displayBook && <Link className="button primary" href={urlFor(displayBook.id)}>
                        {inProgress ? "继续阅读" : "翻开第一本书"} <Icon name="arrow" size={18}/></Link>}
                </div>
                {displayBook && <Link href={urlFor(displayBook.id)} className="hero-art" aria-label={`阅读${displayBook.title}`}>
                    <span className="hero-halo"/><span className="hero-fold"/><span className="hero-rings"/>
                    <BookCover book={displayBook} extra="hero-cover"/></Link>}
            </div>
            {note && <aside className="editor-note" aria-label="页间笔记">
                <div className="editor-label"><Icon name="quote" size={25}/><span>页间摘记</span></div>
                <blockquote>“{note.quote || note.body}”</blockquote>
                <p>《{note.book.title}》 <span>·</span> {note.user.name}</p>
                <Link href={urlFor(note.book.id, note.chapter, note.start, note.id)} className="text-link">
                    读这一段 <Icon name="arrow" size={17}/></Link>
            </aside>}
        </section>
        <InstallNotice/>
        {!!library.featured.length && <section className="book-section"><div className="section-head"><div><h2>页间选读</h2>
            <p>从一篇短读开始，看看这一页留下了什么。</p></div>
            <Link className="text-link" href="/shelf/">我的书架 <Icon name="arrow" size={17}/></Link></div>
            <BookTiles books={selection.length ? selection : library.featured}/>
        </section>}
        {!!publicBooks.length && <section className="book-section">
            <div className="section-head"><h2>读者公开书籍</h2></div><BookTiles books={publicBooks}/>
        </section>}
        {!!reading.length && <section className="book-section shelf-preview">
            <div className="section-head"><h2>接着读</h2><Link className="text-link" href="/shelf/">
                全部书籍 <Icon name="arrow" size={17}/></Link></div><BookTiles books={reading.slice(0, 4)}/>
        </section>}
        <footer>Pagora · 页间</footer>
    </div>;
}

createRoot(document.getElementById("root")).render(<App/>);
