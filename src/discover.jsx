import {useEffect, useRef} from "react";
import {bookURL, urlFor} from "./api";
import {lastRead, searchBooks} from "./book-catalog";
import {BookTiles} from "./bookshelf";
import {BookCover, BookProgress, Empty, Icon, Link, useApp} from "./ui";

function FeaturedBook({book, resume, offline}) {
    const detail = bookURL(book.id);
    return <section className="catalog-feature" data-resume={resume || undefined} aria-labelledby="featured-book-title"
        style={book.coverImage ? {"--feature-cover": book.coverImage.representativeColor} : undefined}>
        <div className="catalog-feature-copy">
            <p className="catalog-feature-label"><Icon name={resume ? "bookmark" : offline ? "download" : "book"} size={16}/>
                {resume ? "上次在读" : offline ? "已下载" : book.featured ? "页间选读" : "最近上架"}</p>
            <h2 id="featured-book-title"><Link href={detail}>{book.title}</Link></h2>
            <p className="catalog-feature-author">{book.author}</p>
            {resume ? <BookProgress progress={book.progress}/> : book.description &&
                <p className="catalog-feature-description">{book.description}</p>}
            <div className="catalog-feature-actions">
                <Link href={resume ? urlFor(book.id) : detail} className="button primary">
                    {resume ? "继续阅读" : "查看书籍"}<Icon name="arrow" size={17}/></Link>
                {resume && <Link href="/shelf/" className="text-link">我的书架 <Icon name="next" size={14}/></Link>}
            </div>
        </div>
        <Link href={detail} className="catalog-feature-cover" aria-label={`查看《${book.title}》`}>
            <BookCover book={book} eager/>
        </Link>
    </section>;
}

export function Discover({library, params}) {
    const {navigate} = useApp();
    const search = useRef(null);
    const searchFocus = params.has("search");
    const query = params.get("q") || "";
    const searching = Boolean(query.trim());
    const catalog = [...library.featured, ...library.catalog.slice().reverse().filter(book => library.offline || book.visibility === "public")];
    const all = [...new Map([...catalog, ...library.catalog.filter(book => book.owned), ...library.shelf].map(book => [book.id, book])).values()];
    const matches = searching ? searchBooks(all, query) : [];
    const latest = library.shelf.filter(book => book.progress && !book.progress.finished).sort(lastRead)[0];
    const featured = latest ?? catalog[0];
    const browsing = catalog.filter(book => book.id !== featured?.id);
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

    return <div className="page discovery-page catalog-page">
        <header className="discovery-head">
            <h1>发现书籍</h1>
            <form className="discovery-search" role="search" onSubmit={event => { event.preventDefault(); search.current?.blur(); }}>
                <Icon name="search" size={20}/>
                <input ref={search} type="search" aria-label="搜索书名或作者" placeholder="搜索书名或作者"
                    value={query} onChange={event => filter(event.target.value)} onKeyDown={event => {
                        if (event.key === "Escape" && query) { event.preventDefault(); clearSearch(); }
                    }}/>
                {query && <button type="button" className="icon-button" aria-label="清空搜索" onClick={clearSearch}>
                    <Icon name="close" size={18}/></button>}
            </form>
        </header>
        {searching ? <section className="book-section catalog-results" aria-labelledby="search-results-title">
            <div className="section-head"><h2 id="search-results-title">搜索结果</h2><span className="muted" role="status">{matches.length} 本</span></div>
            {matches.length ? <BookTiles books={matches} showPrivacy/> : <Empty icon="search" title="没有找到匹配的书籍">
                <p>试试书名中的几个字，或单独搜索作者。</p>
                <button type="button" className="button" onClick={clearSearch}>清空搜索</button>
            </Empty>}
        </section> : <>
            {featured && <FeaturedBook book={featured} resume={Boolean(latest)} offline={library.offline}/>}
            {!!browsing.length && <section className="book-section catalog-results" aria-labelledby="catalog-title">
                <div className="section-head"><h2 id="catalog-title">{library.offline ? "本机书库" : "公开书库"}</h2></div>
                <BookTiles books={browsing}/>
            </section>}
            {!featured && <Empty icon="book" title={library.offline ? "此设备还没有下载书籍" : "暂时没有公开书籍"}>
                <Link href="/shelf/" className="button">打开书架</Link>
            </Empty>}
        </>}
    </div>;
}
