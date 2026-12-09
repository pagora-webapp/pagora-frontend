import {useState} from "react";
import {urlFor} from "./api";
import {localReadingPosition} from "./reader-progress";
import {ShareBookForm} from "./sharing";
import {BookEditForm} from "./book-edit";
import {BookCover, Empty, Icon, Link, useApp} from "./ui";

export function BookTiles({books, manage}) {
    const {openModal} = useApp();
    if (!books.length) return null;
    return <div className="books-grid">{books.map(book => <article className="book-tile" key={book.id}>
        <Link href={urlFor(book.id)}>
            <div className={`cover-stage cover-stage-${book.cover}${book.coverImage ? " cover-stage-custom" : ""}`}
                style={book.coverImage ? {"--cover-color": book.coverImage.representativeColor} : undefined}>
                <BookCover book={book}/>
                {book.progress?.finished && <span className="read-tag">已读完</span>}</div>
            <h3>{book.title}</h3><p>{book.author}</p>
        </Link>
        <div className="book-tile-meta">
            {book.progress && !book.progress.finished && <span className="tile-progress">第 {book.progress.chapter + 1} / {book.chapterCount} 节</span>}
            {(book.visibility === "public" || book.featured) && <button type="button" className="book-privacy-trigger"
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

export function Shelf({library, imported}) {
    const {session, askLogin, openModal} = useApp();
    const [filter, setFilter] = useState(imported ? "uploads" : "reading");
    const [updates, setUpdates] = useState({});
    const {catalog} = library;
    const shelf = library.offline ? library.shelf.map(book =>
        ({...book, progress: localReadingPosition(session.user?.id, book.id, book.progress)})) : library.shelf;
    const choices = [
        ["reading", "在读", shelf.filter(book => book.progress && !book.progress.finished)],
        ["finished", "已读完", shelf.filter(book => book.progress?.finished)],
        ["uploads", "我的上传", catalog.filter(book => book.owned)],
        ["all", "全部", shelf],
    ];
    const visible = choices.find(([id]) => id === filter)[2].map(book => updates[book.id] || book);

    function manage(book) {
        openModal("编辑书籍", <BookEditForm book={book}
            update={changed => setUpdates(current => ({...current, [changed.id]: changed}))}/>);
    }

    return <div className="page narrow-top">
        <div className="section-head page-heading"><div><h1>{library.offline ? "离线书架" : "我的书架"}</h1>
            <p>{library.offline ? "正在显示已缓存在这台设备上的书籍。" : "在读、读完，以及想留到下次的书。"}</p></div></div>
        <div className="filters" aria-label="书架筛选">{choices.map(([id, label]) =>
            <button className={`filter ${id === filter ? "selected" : ""}`} key={id}
                aria-pressed={id === filter} onClick={() => setFilter(id)}>{label}</button>)}</div>
        {filter === "uploads" && session.user && !library.offline && visible.length > 0 &&
            <p className="shelf-management-note muted">点书籍下方的「编辑」管理书名、作者和可见范围。</p>}
        {visible.length ? <BookTiles books={visible} manage={filter === "uploads" && !library.offline ? manage : undefined}/> : <Empty icon="shelf"
            title={!session.user ? "登录即可使用你的书架" : filter === "reading" ? "暂无在读书籍" : "这里还没有书"}>
            <p>{!session.user ? "在线保存阅读进度、划线和想法。" : filter === "reading"
                ? "开始阅读后，书籍会显示在这里。" : filter === "uploads"
                    ? "从「我的账户」导入的书会显示在这里。" : "把喜欢的书加入书架，留到下次阅读。"}</p>
            {session.user ? <Link href="/" className="button">去发现书籍</Link> : <button className="button" onClick={() => askLogin()}>登录页间</button>}
        </Empty>}
    </div>;
}
