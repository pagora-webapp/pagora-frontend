import {useCallback, useEffect, useRef, useState} from "react";
import {createRoot} from "react-dom/client";
import {api} from "./api";
import {BookLaunch} from "./book-launch";
import {Shelf} from "./bookshelf";
import {Discover} from "./discover";
import {InstallPrompt, UpdateNotice, useInstallation} from "./install";
import {installMobileInteractions} from "./mobile-interactions";
import {AuthDialog, ModalHost} from "./overlays";
import {CommentInbox, useCommentAlerts} from "./comment-alerts";
import {AccountDrawer} from "./account";
import {useAppearance, usePageTheme} from "./appearance";
import {FriendsPage} from "./friends";
import {Reader, useReaderPreferences} from "./reader";
import {localReadingPosition} from "./reader-progress";
import {readingBook, readerHistory} from "./navigation";
import {lastAppRoute, readDevicePosition, rememberAppRoute} from "./reading-session";
import {useResource} from "./resource";
import {withDeadline} from "./request-deadline";
import {SharedContent} from "./sharing";
import {canUseOffline, libraryPath, loadLibrary, rememberSession, restoreOfflineSession} from "./offline-books";
import {Toast} from "./surfaces";
import {AppContext, Avatar, Icon, Link, PageError, useApp} from "./ui";
import pagoraLogo from "./assets/pagora-logo.svg";
import "virtual:pagora-fonts.css";
import "./app.css";
import "./catalog.css";
import "./reader.css";

const navigation = [["/", "explore", "发现"], ["/shelf/", "shelf", "书架"], ["/friends/", "users", "好友圈"]];
const authMessages = {
    drop_failed: "一滴登录未完成，请重试。",
    drop_conflict: "一滴与当前页间账户手机号不同，请切换账户后重试。",
    unconfigured: "Frienden 登录尚未配置。",
    failed: "授权未完成，请重新登录。",
    provider: "暂时无法连接 Frienden，请稍后再试。",
    phone: "请先在 Frienden 验证手机号，再重新授权。",
    frienden_scope: "Frienden 授权缺少必要权限，请重新授权四项权限。",
    conflict: "空间未绑定。请选择使用同一已验证手机号的 Frienden 账号。",
    linked: "已连接 Frienden 空间。",
    frienden_sync: "好友绑定暂未确认，请在「好友与空间」重新绑定。",
};

function App() {
    const [route, setRoute] = useState(() => location.pathname + location.search);
    const [initialRouteReady, setInitialRouteReady] = useState(false);
    const [resumeReader, setResumeReader] = useState(() =>
        history.state?.readerSession ? readingBook(location.pathname) : null);
    const startsAtHome = useRef(location.pathname === "/" && !location.search && !location.hash);
    const [session, setSession] = useState(null);
    const [sessionError, setSessionError] = useState(null);
    const [sessionAttempt, setSessionAttempt] = useState(0);
    const [modal, setModal] = useState(null);
    const [account, setAccount] = useState(null);
    const [notice, showNotice] = useState("");
    const [hasOpenedReader, setHasOpenedReader] = useState(false);
    const mainRegion = useRef(null);
    const previousPage = useRef(location.pathname);
    const toastTimer = useRef();
    const installation = useInstallation();
    const appearance = useAppearance();
    const readerPreferences = useReaderPreferences(appearance.dark);
    const openAccount = useCallback(section => {
        setModal(null);
        setAccount(section || "main");
    }, []);
    const closeAccount = useCallback(() => setAccount(null), []);
    async function installApp() {
        if (!await installation.prompt()) openAccount("install");
    }
    const closeModal = useCallback(() => setModal(null), []);
    const openModal = useCallback((title, content, className) => {
        setAccount(null);
        setModal({title, content, className});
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
        if (path !== location.pathname + location.search) {
            const changedPage = location.pathname !== url.pathname;
            const transition = readerHistory(location, url, history.state, replace);
            if (readingBook(url.pathname)) transition.state.readerSession = true;
            if (url.pathname.startsWith("/books/")) {
                const from = ["/", "/shelf/", "/friends/", "/feed/"].includes(location.pathname) &&
                    !new URLSearchParams(location.search).has("excerpt") && !new URLSearchParams(location.search).has("book");
                const source = from ? location.pathname + location.search : !changedPage ? history.state?.bookSource : null;
                if (source) transition.state.bookSource = source;
            }
            history[transition.replace ? "replaceState" : "pushState"](transition.state, "", path);
            if (changedPage) window.scrollTo(0, 0);
        }
        closeModal();
        setAccount(null);
        setRoute(path);
    }, [closeModal]);
    const askLogin = useCallback((afterLogin, next) => openModal("登录页间", <AuthDialog afterLogin={afterLogin} next={next}/>), [openModal]);
    useEffect(installMobileInteractions, []);
    useEffect(() => {
        const pending = new AbortController();
        const recover = () => withDeadline(signal => api("/api/session/", {signal}), pending.signal, 12000).then(result => {
            if (pending.signal.aborted) return;
            setSession(result);
            setSessionError(null);
            rememberSession(result);
        }).catch(async error => {
            if (pending.signal.aborted) return;
            const saved = canUseOffline(error) && await restoreOfflineSession();
            if (pending.signal.aborted) return;
            if (saved) setSession(current => ({...saved, user: current?.user?.id === saved.user?.id ? current?.user ?? null : saved.user}));
            else setSessionError(error);
        });
        const lostConnection = () => setSession(current => current && {...current, offline: true});
        recover();
        window.addEventListener("online", recover);
        window.addEventListener("offline", lostConnection);
        return () => {
            pending.abort();
            window.removeEventListener("online", recover);
            window.removeEventListener("offline", lostConnection);
            clearTimeout(toastTimer.current);
        };
    }, [sessionAttempt]);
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

    useEffect(() => {
        if (!session || initialRouteReady) return;
        if (startsAtHome.current && route === "/" && location.pathname === "/" && !location.search) {
            const saved = lastAppRoute(session.user?.id);
            if (saved && saved !== "/") {
                setResumeReader(readingBook(new URL(saved, location.origin).pathname));
                navigate(saved, {replace: true});
            }
        }
        setInitialRouteReady(true);
    }, [session, initialRouteReady, route, navigate]);

    const url = new URL(route, location.origin);
    const [section, key] = url.pathname.split("/").filter(Boolean);
    const owner = session?.user?.id;
    const alerts = useCommentAlerts(owner, session?.offline);
    useEffect(() => {
        if (previousPage.current !== url.pathname && initialRouteReady) mainRegion.current?.focus({preventScroll: true});
        previousPage.current = url.pathname;
    }, [initialRouteReady, url.pathname]);
    useEffect(() => {
        if (section === "read") setHasOpenedReader(true);
    }, [section]);
    useEffect(() => {
        if (initialRouteReady) rememberAppRoute(owner, new URL(route, location.origin));
    }, [initialRouteReady, owner, route]);
    useEffect(() => {
        if (initialRouteReady && resumeReader && (section !== "read" || key !== resumeReader)) setResumeReader(null);
    }, [initialRouteReady, resumeReader, section, key]);
    usePageTheme(appearance.dark, section === "read" ? readerPreferences.theme : null);
    const shareType = url.searchParams.has("excerpt") ? "excerpt" : url.searchParams.has("book") ? "book" : null;
    const shareId = !section && shareType ? url.searchParams.get(shareType) : null;
    const creditId = shareType === "book" ? url.searchParams.get("share") : null;
    const readerSource = section === "read" ? history.state?.readerSource : null;
    useEffect(() => {
        if (section !== "read" && section !== "books") document.title = "Pagora · 页间";
    }, [section]);
    return <AppContext.Provider value={{session, setSession, alerts, navigate, askLogin, openModal, closeModal, toast,
        installation, installApp, appearance, readerPreferences, openAccount, closeAccount}}>
        <a className="skip" href="#app">进入主要内容</a>
        {session && initialRouteReady && section !== "read" && <Header path={section === "feed" ? "/friends/" : url.pathname}/>}
        <main id="app" ref={mainRegion} tabIndex={-1} className={section !== "read" && session ? "library-app" : undefined}
            aria-busy={(!session || !initialRouteReady) && !sessionError}>
            {session?.user && !session.user.demo && session.friendenRebindRequired && !session.offline && section !== "read" &&
                <div className="page frienden-rebind-banner">
                <p>Frienden 权限已更新。重新绑定空间后可恢复好友同步。</p>
                <button type="button" className="text-link" onClick={() => openAccount("frienden")}>
                    重新绑定 <Icon name="next" size={16}/></button>
            </div>}
            {sessionError && !session ? <PageError error={sessionError} retry={() => { setSessionError(null); setSessionAttempt(value => value + 1); }}/> :
                !session || !initialRouteReady ? <p className="boot">正在打开页间…</p> :
                section === "read" ? <Reader key={`${key}:${session.user?.id || ""}`} bookId={key} params={url.searchParams}
                    source={readerSource} resumeDevice={resumeReader === key}/> :
                section === "books" ? <BookLaunch key={`${key}:${session.user?.id || ""}`} bookId={key} params={url.searchParams}
                    source={history.state?.bookSource}/> :
                (section === "friends" || section === "feed") ? <FriendsPage key={session.user?.id || "guest"} view={url.searchParams.get("view")}/> :
                <LibraryPage key={`${section}:${url.searchParams.get("imported")}:${session.user?.id || ""}`} page={section} params={url.searchParams}/>}
        </main>
        {session && <AccountDrawer section={account === "alerts" ? null : account}/>}
        {owner && account === "alerts" && <CommentInbox key={owner} close={closeAccount}/>}
        {session && shareId !== null && <SharedContent key={`${shareType}:${shareId}:${creditId}`} type={shareType}
            id={shareId} creditId={creditId} close={() => navigate("/", {replace: true})}/>}
        <InstallPrompt visible={installation.visible && initialRouteReady && session && !session.offline && !section &&
            !account && !modal && shareId === null && !url.searchParams.has("q") && !url.searchParams.has("search")}
            engaged={hasOpenedReader} install={installApp}/>
        <ModalHost modal={modal} close={closeModal}/>
        <Toast message={notice}/>
        <UpdateNotice/>
    </AppContext.Provider>;
}

function Header({path}) {
    const {session, openAccount, alerts} = useApp();
    return <header className="topbar"><div className="top-inner">
        <Link href="/" className="brand" aria-label="页间首页">
            <span className="brand-picture" aria-hidden="true">
                <img className="brand-logo" src={pagoraLogo} width="1024" height="320" alt=""/>
                <img className="brand-contrast" src={pagoraLogo} width="1024" height="320" alt=""/>
            </span>
            <span className="brand-name">页间</span>
        </Link>
        <nav aria-label="主导航">{navigation.map(([url, glyph, label]) =>
            <Link key={url} href={url} aria-current={path === url ? "page" : undefined}>
                <Icon name={glyph} size={18}/><span>{label}</span></Link>)}</nav>
        <div className="top-actions">
            {path !== "/" && <Link href="/?search=1" className="icon-button search-top" aria-label="搜索书籍"><Icon name="search" size={21}/></Link>}
            {session.user && <button className="icon-button inbox-trigger" onClick={() => openAccount("alerts")}
                aria-label={alerts.total ? "评论消息，" + alerts.total + " 条未读" : "评论消息"} aria-haspopup="dialog">
                <Icon name="bell" size={21}/>
                {alerts.total > 0 && <span className="unread-count">{alerts.total > 99 ? "99+" : alerts.total}</span>}
            </button>}
            <button className="account icon-button" onClick={() => openAccount()} aria-label="我的账户"
                aria-haspopup="dialog"><Avatar user={session.user}/></button>
        </div>
    </div></header>;
}

function LibraryPage({page, params}) {
    const {session} = useApp();
    const owner = session.user?.id;
    const path = session.offline ? `${libraryPath}?offline=1` : libraryPath;
    const load = useCallback((_path, options) => loadLibrary(owner, libraryPath, {...options, offline: session.offline}), [owner, session.offline]);
    const {data, error, retry} = useResource(path, load);
    if (error) return <PageError error={error} retry={retry}/>;
    if (!data) return <p className="boot" role="status">正在读取书籍…</p>;
    const shelf = data.shelf.map(book => ({...book, progress: owner == null ? readDevicePosition(null, book.id) ?? book.progress :
        localReadingPosition(owner, book.id, book.progress)}));
    if (owner == null && !data.offline) {
        for (const book of [...data.featured, ...data.catalog]) {
            const progress = readDevicePosition(null, book.id);
            if (progress) shelf.push({...book, progress});
        }
    }
    const library = {...data, shelf};
    const view = params.get("view") || (params.has("imported") || params.has("uploads") ? "uploads" : null);
    return page === "shelf" ?
        <Shelf library={library} view={view} imported={params.get("imported")}/> :
        <Discover library={library} params={params}/>;
}

createRoot(document.getElementById("root")).render(<App/>);
