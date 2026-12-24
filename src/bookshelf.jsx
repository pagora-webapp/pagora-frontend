import {useEffect, useState} from "react";
import {bookURL, urlFor} from "./api";
import {lastRead} from "./book-catalog";
import {viewLink} from "./navigation";
import {listDownloadedBooks, offlineBooksEvent} from "./offline-books";
import {dropLoginURL, ShareBookForm} from "./sharing";
import {BookEditForm} from "./book-edit";
import {BookCover, BookProgress, Empty, Icon, Link, useApp} from "./ui";

export function BookTiles({books, manage, share = false, highlight, downloaded, showPrivacy}) {
    const {openModal} = useApp();
    if (!books.length) return null;
    return <div className="books-grid">{books.map(book => <article className="book-tile" key={book.id} data-imported={book.id === highlight || undefined}>
        <Link href={bookURL(book.id)} aria-label={`查看《${book.title}》`}>
            <div className={`cover-stage cover-stage-${book.cover}${book.coverImage ? " cover-stage-custom" : ""}`}
                style={book.coverImage ? {"--cover-color": book.coverImage.representativeColor} : undefined}>
                <BookCover book={book}/>
                {book.progress?.finished && <span className="read-tag">已读完</span>}</div>
            <h3>{book.title}</h3><p>{book.author}</p>
        </Link>
        {book.progress && !book.progress.finished && <BookProgress progress={book.progress}/>}
        <div className="book-tile-meta">
            {book.diary && <span className="book-device-label">第 {book.version} 版{book.version < book.latest && " · 有新版"}</span>}
            {downloaded?.has(book.id) && <span className="book-device-label"><Icon name="download" size={14}/> 已下载</span>}
            {showPrivacy && book.visibility === "private" && <span className="book-device-label"><Icon name="lock" size={14}/> 私密</span>}
            {share && <button type="button" className="book-privacy-trigger"
                aria-label={`分享《${book.title}》`} onClick={() => openModal("分享书籍", <ShareBookForm book={book}/>)}>
                <Icon name="share" size={15}/> 分享
            </button>}
            {manage && book.owned && !book.featured && <button type="button" className="book-privacy-trigger"
                aria-label={`编辑《${book.title}》`}
                onClick={() => manage(book)}>
                <Icon name={book.visibility === "public" ? "globe" : "lock"} size={15}/> 编辑 · {book.visibility === "public" ? "公开" : "私密"}
            </button>}
        </div>
    </article>)}</div>;
}

function ReadingList({books, downloaded}) {
    return <div className="shelf-reading-list">{books.map(book => <article className="shelf-reading-row" key={book.id}>
        <Link href={bookURL(book.id)} className="shelf-reading-cover" aria-label={`查看《${book.title}》`}><BookCover book={book}/></Link>
        <div className="shelf-reading-copy">
            <h2><Link href={bookURL(book.id)}>{book.title}</Link></h2>
            <p>{book.author}</p>
            <BookProgress progress={book.progress}/>
            {downloaded.has(book.id) && <span className="book-device-label"><Icon name="download" size={13}/> 已下载</span>}
        </div>
        <Link href={urlFor(book.id)} className="button shelf-resume" aria-label={`继续阅读《${book.title}》`}>
            <span>继续阅读</span><Icon name="arrow" size={18}/></Link>
    </article>)}</div>;
}

export function Shelf({library, view, imported}) {
    const {session, askLogin, openModal, openAccount} = useApp();
    const [updates, setUpdates] = useState({});
    const [downloaded, setDownloaded] = useState(() => new Set());
    const owner = session.user?.id;
    const {catalog, shelf, offline} = library;
    useEffect(() => {
        let active = true;
        const read = () => listDownloadedBooks(owner).then(ids => { if (active) setDownloaded(new Set(ids)); }).catch(() => {});
        function refresh(event) {
            if (event.detail.owner === owner && event.detail.state === "ready") read();
        }
        read();
        window.addEventListener(offlineBooksEvent, refresh);
        return () => { active = false; window.removeEventListener(offlineBooksEvent, refresh); };
    }, [owner]);
    const choices = [
        ["reading", "在读", shelf.filter(book => book.progress && !book.progress.finished).sort(lastRead)],
        ["finished", "已读完", shelf.filter(book => book.progress?.finished).sort(lastRead)],
        ["diary", "日记", shelf.filter(book => book.diary)],
        ["uploads", "我的上传", catalog.filter(book => book.owned).reverse()],
        ["all", "全部", shelf],
    ];
    const [filter, , books] = choices.find(([id]) => id === view) || choices[0];
    const visible = books.map(book => updates[book.id] || book);
    const emptyCopy = {
        reading: ["还没有在读书籍", "将书加入书架并开始阅读，进度会留在这里。"],
        finished: ["还没有读完的书", "在阅读器中标记读完后，书籍会显示在这里。"],
        diary: ["还没有日记", "从我的账户导入一滴日记，或通过分享链接收藏。"],
        uploads: ["你还没有上传过书籍", "导入的电子书默认仅自己可见。"],
        all: ["书架还是空的", "打开一本书，从书籍详情加入书架。"],
    };

    function manage(book) {
        openModal("编辑书籍", <BookEditForm book={book}
            update={changed => setUpdates(current => ({...current, [changed.id]: changed}))}/>);
    }

    return <div className="page collection-page catalog-page shelf-page">
        <header className="section-head page-heading"><h1>{offline ? "离线书架" : "我的书架"}</h1>
            {!session.user && !offline && Boolean(shelf.length) && <button className="text-link" onClick={() => askLogin()}>登录页间</button>}
        </header>
        {!session.user ? shelf.length ? <>
            <div className="section-head shelf-local-head"><h2>{offline ? "已下载" : "此设备上的阅读"}</h2></div>
            {offline ? <BookTiles books={shelf} downloaded={downloaded}/> : <ReadingList books={shelf.slice().sort(lastRead)} downloaded={downloaded}/>}
        </> : <Empty icon="shelf" title={offline ? "此设备还没有下载书籍" : "还没有在此设备阅读"}>
            {!offline && <><p>先找一本书读。登录后可以同步书架、划线和笔记。</p>
                <div className="problem-actions"><Link href="/" className="button primary">发现书籍</Link>
                    <button type="button" className="button" onClick={() => askLogin()}>登录页间</button></div></>}
        </Empty> : <>
            <nav className="view-tabs" aria-label="书架分类">{choices.map(([id, label, items]) =>
                <Link key={id} href={viewLink("/shelf/", id, "reading")} aria-current={id === filter ? "page" : undefined}>
                    {label}<span>{items.length}</span>
                </Link>)}</nav>
            {library.dropRequired && !offline && <a className="drop-shelf" href={dropLoginURL()}>
                <Icon name="lock" size={16}/>登录一滴，查看收到的私密书籍 <Icon name="next" size={16}/></a>}
            {offline && <p className="offline-library" role="status">当前显示此设备已缓存的书籍。</p>}
            {visible.length ? filter === "reading" ? <ReadingList books={visible} downloaded={downloaded}/> :
                <BookTiles books={visible} share={!offline && filter !== "uploads"} highlight={imported} downloaded={downloaded}
                    manage={filter === "uploads" && !offline ? manage : undefined}/> :
                <Empty icon="shelf" title={emptyCopy[filter][0]}>
                    <p>{emptyCopy[filter][1]}</p>
                    {(filter === "diary" || filter === "uploads") && !offline ?
                        <button className="button" onClick={() => openAccount()}>打开我的账户</button> :
                        filter === "reading" && shelf.length ?
                            <Link className="button" href="/shelf/?view=all">查看全部书籍</Link> :
                            !offline && <Link href="/" className="button">发现书籍</Link>}
                </Empty>}
        </>}
    </div>;
}
