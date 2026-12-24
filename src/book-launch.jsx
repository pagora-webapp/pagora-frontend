import {useCallback, useEffect, useRef, useState} from "react";
import {api, bookURL, urlFor} from "./api";
import {BookDownload} from "./book-download";
import {loadBook, peekBook} from "./offline-books";
import {localReadingPosition} from "./reader-progress";
import {readDevicePosition} from "./reading-session";
import {useResource} from "./resource";
import {DiaryControls} from "./diary";
import {ShareBookForm} from "./sharing";
import {Avatar, BookCover, BookProgress, Icon, Link, PageError, message, useApp} from "./ui";
import "./book-launch.css";

const dateFormat = new Intl.DateTimeFormat("zh-CN", {dateStyle: "medium", timeZone: "Asia/Shanghai"});

function Review({review, own = false}) {
    return <article className="book-review">
        <header><Avatar user={review.reader}/><strong>{own ? "我的书评" : review.reader.name}</strong>
            <time dateTime={review.updated}>{dateFormat.format(new Date(review.updated))}</time></header>
        <p>{review.body}</p>
    </article>;
}

function BookReviews({path, book, write, showReviews}) {
    const {session, toast, navigate} = useApp();
    const endpoint = path + "reviews/";
    const {data, error, retry} = useResource(session.offline ? null : endpoint);
    const [personal, setPersonal] = useState(undefined);
    const [more, setMore] = useState(null);
    const [editing, setEditing] = useState(write);
    const [body, setBody] = useState(null);
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState("");
    const heading = useRef(null);
    useEffect(() => {
        if (showReviews) heading.current?.scrollIntoView({block: "start"});
    }, [showReviews]);
    const own = personal === undefined ? data?.own : personal;
    const cursor = more ? more.next : data?.next;
    const content = body ?? own?.body ?? "";

    async function append() {
        setBusy(true);
        setFailure("");
        try {
            const next = await api(endpoint + "?before=" + cursor);
            setMore({reviews: [...(more?.reviews ?? []), ...next.reviews], next: next.next});
        } catch (error) { setFailure(message(error)); }
        finally { setBusy(false); }
    }

    async function publish(event) {
        event.preventDefault();
        if (busy || !content.trim()) return;
        setBusy(true);
        setFailure("");
        try {
            const result = await api(endpoint, {method: "PUT", data: {body: content}});
            setPersonal(result.review);
            setBody(null);
            setEditing(false);
            if (write) navigate(bookURL(book.id), {replace: true});
            toast(own ? "书评已更新" : "书评已发表");
        } catch (error) { setFailure(message(error)); }
        finally { setBusy(false); }
    }

    function edit(value) {
        setBody(null);
        setFailure("");
        setEditing(value);
        if (!value && write) navigate(bookURL(book.id), {replace: true});
    }

    return <section className="book-reviews" aria-labelledby="book-reviews-title">
        <header className="book-reviews-heading"><h2 id="book-reviews-title" ref={heading}>读者书评</h2>
            {data?.canReview && !editing && <button type="button" className="text-link" onClick={() => edit(true)}>
                <Icon name="note" size={18}/>{own ? "编辑我的书评" : "写书评"}</button>}
        </header>
        {session.offline ? <p className="muted">联网后可查看书评。</p> : error ? <div className="book-review-empty">
            <p className="muted">暂时无法读取书评。</p><button type="button" className="text-link" onClick={retry}>重试</button></div> :
            !data ? <p className="muted" role="status">正在读取书评…</p> : <>
                {editing && data.canReview ? <form className="book-review-form dialog-form" onSubmit={publish}>
                    <label>我的书评<textarea value={content} maxLength={3000} rows={5} autoFocus required
                        placeholder="读完整本之后，你最想聊些什么？"
                        disabled={busy} onChange={event => setBody(event.target.value)}/></label>
                    <div className="book-review-submit">
                        <small className="muted">{book.visibility === "public" ? "书评将显示在本书页面。" : "仅可访问本书的读者可以查看。"}</small>
                        <div className="dialog-actions">
                            <button type="button" className="button" disabled={busy} onClick={() => edit(false)}>取消</button>
                            <button type="submit" className="button primary" disabled={busy || !content.trim()}>{own ? "保存书评" : "发表书评"}</button>
                        </div>
                    </div>
                </form> : own && <Review review={own} own/>}
                {data.reviews.map(review => <Review key={review.id} review={review}/>)}
                {more?.reviews.map(review => <Review key={review.id} review={review}/>)}
                {!data.reviews.length && !own && !(editing && data.canReview) &&
                    <p className="book-review-empty muted">还没有书评。读完后，可以在这里留下感想。</p>}
                {failure && <p className="form-error" role="alert">{failure}</p>}
                {cursor && <button type="button" className="button" disabled={busy} onClick={append}>查看更多书评</button>}
            </>}
    </section>;
}

export function BookLaunch({bookId, params, source}) {
    const {session, openModal, toast} = useApp();
    const owner = session.user?.id;
    const path = `/api/books/${bookId}/`;
    const load = useCallback((key, options) => loadBook(owner, key, options), [owner]);
    const {data, error, retry} = useResource(path, load, peekBook(owner, path));
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const title = data?.book.title;
    useEffect(() => {
        if (title) document.title = `${title} · 页间`;
    }, [title]);
    const from = source?.startsWith("/shelf/") ? "书架" : /^\/(friends|feed)\//.test(source ?? "") ? "好友圈" : "发现";
    if (error) return <PageError error={error} retry={retry} back={source} backLabel={`返回${from}`}/>;
    if (!data) return <p className="boot" role="status">正在打开书籍…</p>;
    const book = data.book;
    const progress = owner == null ? readDevicePosition(null, book.id) : localReadingPosition(owner, book.id, book.progress);
    const start = data.readingStart;
    const href = progress?.finished ? urlFor(book.id, start?.chapter ?? data.chapters.find(chapter => !chapter.navigation)?.number,
        start?.offset) : urlFor(book.id);
    const label = progress?.finished ? "从头重读" : progress ? "继续阅读" : "开始阅读";

    async function addToShelf() {
        setSaving(true);
        try {
            await api(path + "shelf/", {method: "POST"});
            setSaved(true);
            toast("已加入书架");
        } catch (error) { toast(message(error)); }
        finally { setSaving(false); }
    }

    return <div className="page book-launch">
        <Link href={source || (book.saved ? "/shelf/" : "/")} className="text-link book-launch-back">
            <Icon name="back" size={17}/>{source ? from : book.saved ? "书架" : "发现"}</Link>
        <div className="book-launch-hero">
            <div className="book-launch-cover" style={book.coverImage ? {"--launch-cover": book.coverImage.representativeColor} : undefined}>
                <BookCover book={book} eager/>
            </div>
            <div className="book-launch-summary">
                {book.diary && <DiaryControls book={book} versions={data.versions}/>}
                <h1>{book.title}</h1>
                <p className="book-launch-author">{book.author}</p>
                {progress && <BookProgress progress={progress}/>}
                <div className="book-launch-actions">
                    <Link className="button primary" href={href}>{label}<Icon name="arrow" size={18}/></Link>
                    {session.user && !session.offline && (saved || book.saved ?
                        <Link className="button" href="/shelf/?view=all"><Icon name="check" size={17}/> 已在书架</Link> :
                        <button type="button" className="button" onClick={addToShelf} disabled={saving}>
                            <Icon name="plus" size={17}/>{saving ? "正在加入…" : "加入书架"}</button>)}
                    {(book.visibility === "public" || session.user) && <button type="button" className="button"
                        onClick={() => openModal("分享书籍", <ShareBookForm book={book}/>)}><Icon name="share" size={17}/> 分享</button>}
                </div>
            </div>
        </div>
        <div className="book-launch-details">
            {book.description && <section className="book-synopsis" aria-labelledby="synopsis-title">
                <h2 id="synopsis-title">内容简介</h2><p className="book-launch-description">{book.description}</p></section>}
            <BookDownload data={data} path={path}/>
        </div>
        <BookReviews path={path} book={book} write={params.get("review") === "write"} showReviews={params.get("review") === "read"}/>
    </div>;
}
