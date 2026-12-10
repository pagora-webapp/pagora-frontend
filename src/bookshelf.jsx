import {useState} from "react";
import {urlFor} from "./api";
import {viewLink} from "./navigation";
import {ShareBookForm} from "./sharing";
import {BookEditForm} from "./book-edit";
import {BookCover, Empty, Icon, Link, useApp} from "./ui";

export function BookTiles({books, manage, share = false, highlight}) {
    const {openModal} = useApp();
    if (!books.length) return null;
    return <div className="books-grid">{books.map(book => <article className="book-tile" key={book.id} data-imported={book.id === highlight || undefined}>
        <Link href={urlFor(book.id)} aria-label={`阅读《${book.title}》`}>
            <div className={`cover-stage cover-stage-${book.cover}${book.coverImage ? " cover-stage-custom" : ""}`}
                style={book.coverImage ? {"--cover-color": book.coverImage.representativeColor} : undefined}>
                <BookCover book={book}/>
                {book.progress?.finished && <span className="read-tag">已读完</span>}</div>
            <h3>{book.title}</h3><p>{book.author}</p>
        </Link>
        <div className="book-tile-meta">
            {book.progress && !book.progress.finished && <span className="tile-progress">第 {book.progress.chapter + 1} / {book.chapterCount} 节</span>}
            {share && (book.visibility === "public" || book.featured) && <button type="button" className="book-privacy-trigger"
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

export function Shelf({library, view, imported}) {
    const {session, askLogin, openModal, openAccount} = useApp();
    const [updates, setUpdates] = useState({});
    const {catalog, shelf, offline} = library;
    const choices = [
        ["reading", "在读", shelf.filter(book => book.progress && !book.progress.finished)],
        ["finished", "已读完", shelf.filter(book => book.progress?.finished)],
        ["uploads", "我的上传", catalog.filter(book => book.owned)],
        ["all", "全部", shelf],
    ];
    const [filter, , books] = choices.find(([id]) => id === view) || choices[0];
    const visible = books.map(book => updates[book.id] || book);
    const emptyCopy = {
        reading: ["还没有在读书籍", "将书加入书架并开始阅读，进度会留在这里。"],
        finished: ["还没有读完的书", "在阅读器中标记读完后，书籍会显示在这里。"],
        uploads: ["你还没有上传过书籍", "导入的电子书默认仅自己可见。"],
        all: ["书架还是空的", "在阅读器的「更多」里，可以把书加入书架。"],
    };

    function manage(book) {
        openModal("编辑书籍", <BookEditForm book={book}
            update={changed => setUpdates(current => ({...current, [changed.id]: changed}))}/>);
    }

    return <div className="page collection-page">
        <header className="section-head page-heading"><h1>{offline ? "离线书架" : "我的书架"}</h1></header>
        {!session.user ? <Empty icon="shelf" title="登录后打开你的书架">
            <p>阅读进度、划线和笔记会随账号同步。</p>
            <button type="button" className="button primary" onClick={() => askLogin()}>登录页间</button>
        </Empty> : <>
            <nav className="view-tabs" aria-label="书架分类">{choices.map(([id, label, items]) =>
                <Link key={id} href={viewLink("/shelf/", id, "reading")} aria-current={id === filter ? "page" : undefined}>
                    {label}<span>{items.length}</span>
                </Link>)}</nav>
            {offline && <p className="offline-library" role="status">当前显示此设备已缓存的书籍。</p>}
            {visible.length ? <BookTiles books={visible} share={!offline} highlight={imported}
                manage={filter === "uploads" && !offline ? manage : undefined}/> :
                <Empty icon="shelf" title={emptyCopy[filter][0]}>
                    <p>{emptyCopy[filter][1]}</p>
                    {filter === "uploads" && !offline ?
                        <button className="button" onClick={() => openAccount()}>打开我的账户</button> :
                        filter === "reading" && shelf.length ?
                            <Link className="button" href="/shelf/?view=all">查看全部书籍</Link> :
                            !offline && <Link href="/" className="button">发现书籍</Link>}
                </Empty>}
        </>}
    </div>;
}
