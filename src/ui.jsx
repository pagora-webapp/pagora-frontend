import {createContext, useContext, useEffect, useState} from "react";
import {apiUrl} from "./api";
import {percentRead} from "./book-catalog";
import {offlineImage} from "./offline-books";

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const glyphs = {
    trash: <path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7"/>,
    explore: (<><circle cx="12" cy="12" r="9"/><path d="m15.8 8.2-2.2 5.4-5.4 2.2 2.2-5.4z"/></>),
    shelf: (<><path d="M3 20h18M5 18V5h4v13m3 0V5h3v13m2-12 3 11"/></>),
    bell: <path d="M18.5 10a6.5 6.5 0 0 0-13 0C5.5 15 3 15 3 17h18c0-2-2.5-2-2.5-7ZM10 20a2.5 2.5 0 0 0 4 0M12 2v1.5"/>,
    feed: (<><path d="M21 11.5a8.3 8.3 0 0 1-8.7 8A9 9 0 0 1 9 19l-5 1 1.3-4.1A7.6 7.6 0 0 1 4 11.5a8.5 8.5 0 0 1 17 0Z"/><path d="M8 11.5h8"/></>),
    search: (<><circle cx="10.8" cy="10.8" r="5.8"/><path d="m15 15 5 5"/></>),
    upload: (<><path d="M12 16V4m-4 4 4-4 4 4M5 14v5h14v-5"/></>),
    arrow: (<><path d="M4 12h15m-5-5 5 5-5 5"/></>),
    back: (<><path d="M20 12H5m5-5-5 5 5 5"/></>),
    next: (<><path d="m9 5 7 7-7 7"/></>),
    down: <path d="m6 9 6 6 6-6"/>,
    prev: (<><path d="m15 5-7 7 7 7"/></>),
    bookmark: (<><path d="M6 4h12v17l-6-4-6 4z"/></>),
    list: (<><path d="M9 6h11M9 12h11M9 18h11M4 6h1m-1 6h1m-1 6h1"/></>),
    settings: (<><path d="m3 17 5-12 5 12M5 13h6m4 4v-5a2.5 2.5 0 1 1 5 0v5m0-2.5h-3a1.5 1.5 0 0 0 0 3h3"/></>),
    heart: (<><path d="M20.8 8.8c0 4.5-8.8 9.9-8.8 9.9s-8.8-5.4-8.8-9.9a4.7 4.7 0 0 1 8.8-2.3 4.7 4.7 0 0 1 8.8 2.3Z"/></>),
    note: (<><path d="M11 5H5v14h14v-6m-8 1 1-4 6-6 3 3-6 6z"/></>),
    quote: (<><path d="M10 6c-5 1-6 4-6 9h6v-5H6m14-4c-5 1-6 4-6 9h6v-5h-4"/></>),
    user: (<><circle cx="12" cy="8" r="3"/><path d="M5 20v-2c0-4 14-4 14 0v2"/></>),
    users: (<><circle cx="8.5" cy="8" r="3"/><path d="M2 19v-2c0-4 13-4 13 0v2m1-14a3 3 0 0 1 0 6m2 3c3 .5 4 1.5 4 3v2"/></>),
    close: (<><path d="m6 6 12 12M18 6 6 18"/></>),
    plus: (<><path d="M12 5v14M5 12h14"/></>),
    check: (<><path d="m4 12 5 5 11-11"/></>),
    lock: (<><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>),
    globe: (<><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></>),
    more: (<><path d="M5 12h.1m6.9 0h.1m6.9 0h.1" strokeWidth="3"/></>),
    download: (<><path d="M12 4v12m-4-4 4 4 4-4M5 17v3h14v-3"/></>),
    book: (<><path d="M6 3h13v18H6a3 3 0 0 1 0-6h13M3 18V6a3 3 0 0 1 3-3m2 4h7"/></>),
    moon: (<><path d="M20.7 15A9 9 0 0 1 9 3.3 9 9 0 1 0 20.7 15Z"/></>),
    copy: (<><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>),
    share: (<><path d="M12 15V3m-4 4 4-4 4 4M7 11H5v10h14V11h-2"/></>),
    refresh: (<><path d="M20 6v5h-5M4 18v-5h5M5.9 8a7 7 0 0 1 11.5-2L20 9M4 15l2.6 3A7 7 0 0 0 18 16"/></>),
    headphones: (<><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="4" y="13" width="4" height="7" rx="1.5"/><rect x="16" y="13" width="4" height="7" rx="1.5"/></>),
    play: <path d="m8 5 12 7-12 7Z"/>,
    pause: <path d="M9 5v14m6-14v14"/>,
    replay: <path d="M4 11a8 8 0 1 1 2.5 6M4 11V5m0 6h6"/>,
    forward: <path d="M20 11a8 8 0 1 0-2.5 6M20 11V5m0 6h-6"/>,
};

export function Icon({name, size = 20}) {
    return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
        strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{glyphs[name]}</svg>;
}

export function Link({href, children, onClick, ...props}) {
    const {navigate} = useApp();
    return <a href={href} {...props} onClick={event => {
        onClick?.(event);
        if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
            event.preventDefault();
            navigate(href);
        }
    }}>{children}</a>;
}

export function Avatar({user, size = ""}) {
    if (!user) return <Icon name="user" size={19}/>;
    return <span className={`avatar ${size}`} aria-hidden="true">{user.avatar ?
        <img src={user.avatar} referrerPolicy="no-referrer" alt=""/> : Array.from(user.name)[0] || "页"}</span>;
}

export function BookCover({book, extra = "", eager = false}) {
    const [failedUrl, setFailedUrl] = useState(null);
    const [loadedUrl, setLoadedUrl] = useState(null);
    const [cachedArt, setCachedArt] = useState(null);
    const owner = useApp()?.session?.user?.id;
    const theme = ["ink", "sage", "ochre", "blue", "rose"].includes(book.cover) ? book.cover : "sage";
    const url = book.coverUrl;
    useEffect(() => {
        if (!url || failedUrl !== url) return;
        let found, active = true;
        offlineImage(owner, url).then(blob => {
            if (!blob || !active) return;
            found = URL.createObjectURL(blob);
            setCachedArt({url, object: found, owner});
        }).catch(() => {});
        return () => { active = false; if (found) URL.revokeObjectURL(found); };
    }, [owner, url, failedUrl]);
    const art = !url ? null : url !== failedUrl ? apiUrl(url) :
        cachedArt?.url === url && cachedArt.owner === owner ? cachedArt.object : null;
    return <span className={`book-cover cover-${theme} ${book.featured && theme === "sage" ? "illustrated-cover" : ""} ${extra}`} aria-hidden="true">
        <span className="cover-frame"/><span className="cover-ornament"/>
        <span className="cover-title">{book.title}</span><span className="cover-author">{book.author}</span>
        {art && <img className="cover-art" data-loaded={loadedUrl === art || undefined}
            src={art} alt="" loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined}
            decoding="async" onLoad={() => setLoadedUrl(art)} onError={() => setFailedUrl(url)}/>}
    </span>;
}

export function Empty({title, children, icon}) {
    return <div className="empty-state">{icon && <Icon name={icon} size={38}/>}<h2>{title}</h2>{children}</div>;
}

export function BookProgress({progress}) {
    const percent = percentRead(progress);
    if (percent === null) return null;
    return <div className="reading-meter">
        <span className="reading-meter-track" aria-hidden="true"><span style={{width: `${percent}%`}}/></span>
        <span>{progress.finished ? "已读完" : `已读 ${percent}%`}</span>
    </div>;
}

export const message = error => error?.message || "无法连接，请重试。";

export function PageError({error, retry, back = "/", backLabel = "返回发现"}) {
    const unavailable = error?.status === 404 || error?.status === 403;
    const offline = !navigator.onLine;
    return <div className="page page-problem"><Empty icon={offline ? "download" : "book"}
        title={offline ? "当前处于离线状态" : unavailable ? "无法打开此内容" : "这一页暂时打不开"}>
        <p>{offline ? "可从书架打开已下载的书籍，或在联网后重试。" : unavailable ?
            "内容可能已被移除，或当前账号没有访问权限。" : error instanceof TypeError ? "连接中断，请重试。" : message(error)}</p>
        <div className="problem-actions">
            {retry && !unavailable && <button type="button" className="button primary" onClick={retry}>重试 <Icon name="refresh" size={16}/></button>}
            <Link href={offline ? "/shelf/?view=all" : back} className="button">{offline ? "打开离线书架" : backLabel}</Link>
        </div>
    </Empty></div>;
}
