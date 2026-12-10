import {useEffect, useRef} from "react";
import {bookURL} from "./api";
import {BookTiles} from "./bookshelf";
import {BookCover, Empty, Icon, Link, useApp} from "./ui";

export function Discover({library, params}) {
    const {navigate} = useApp();
    const search = useRef(null);
    const searchFocus = params.has("search");
    const query = params.get("q") || "";
    const term = query.trim().toLocaleLowerCase();
    const books = [...new Map([...library.featured, ...library.catalog, ...library.shelf].map(book => [book.id, book])).values()];
    const matches = books.filter(book => `${book.title} ${book.author}`.toLocaleLowerCase().includes(term));
    const latest = library.shelf.filter(book => book.progress && !book.progress.finished)
        .sort((a, b) => (Date.parse(b.progress.readingAt) || 0) - (Date.parse(a.progress.readingAt) || 0))[0];
    const browsingBooks = library.offline ? library.catalog : library.catalog.filter(book => book.visibility === "public");
    useEffect(() => { if (searchFocus) search.current?.focus(); }, [searchFocus]);

    function filter(value) {
        const next = new URLSearchParams();
        if (searchFocus) next.set("search", "1");
        if (value) next.set("q", value);
        navigate(next.size ? `/?${next}` : "/", {replace: true});
    }

    function clearSearch() {
        filter("");
        search.current?.focus();
    }

    return <div className="page discovery-page">
        <header className="discovery-head">
            <h1>发现书籍</h1>
            <form className="discovery-search" role="search" onSubmit={event => event.preventDefault()}>
                <Icon name="search" size={20}/>
                <input ref={search} type="search" aria-label="搜索书名或作者" placeholder="搜索书名或作者"
                    value={query} onChange={event => filter(event.target.value)}/>
                {query && <button type="button" className="icon-button" aria-label="清空搜索" onClick={clearSearch}>
                    <Icon name="close" size={18}/></button>}
            </form>
        </header>
        {term ? <section className="book-section">
            <div className="section-head"><h2>搜索结果</h2><span className="muted" role="status">{matches.length} 本</span></div>
            {matches.length ? <BookTiles books={matches}/> : <Empty title="没有找到匹配的书籍">
                <button type="button" className="button" onClick={clearSearch}>清空搜索</button>
            </Empty>}
        </section> : <>
            {latest && <section className="resume-section" aria-label="继续阅读">
                <Link href={bookURL(latest.id)} className="resume-cover" aria-label={`查看《${latest.title}》`}><BookCover book={latest}/></Link>
                <div className="resume-copy">
                    <span className="resume-kicker">继续阅读</span>
                    <h2>{latest.title}</h2>
                    <p>{latest.author}{Number.isInteger(latest.progress.percentage) && <> · 已读 {latest.progress.percentage}%</>}</p>
                    <Link href={bookURL(latest.id)} className="button primary">查看书籍 <Icon name="arrow" size={17}/></Link>
                </div>
                <Link href="/shelf/" className="text-link resume-shelf">查看书架 <Icon name="next" size={16}/></Link>
            </section>}
            {!!library.featured.length && <section className="book-section">
                <div className="section-head"><h2>页间选读</h2></div><BookTiles books={library.featured}/>
            </section>}
            {!!browsingBooks.length && <section className="book-section">
                <div className="section-head"><h2>{library.offline ? "已缓存书籍" : "读者公开书籍"}</h2></div><BookTiles books={browsingBooks}/>
            </section>}
            {!library.featured.length && !browsingBooks.length && !latest &&
                <Empty title={library.offline ? "暂无可搜索的离线书籍" : "暂时没有公开书籍"}>
                    <Link href="/shelf/" className="button">打开书架</Link>
                </Empty>}
        </>}
    </div>;
}
