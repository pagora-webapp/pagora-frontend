import {useRef, useState} from "react";
import {api, apiUrl, bookURL, urlFor} from "./api";
import {useResource} from "./resource";
import {asCornerQuotes} from "./reader-text";
import {Modal} from "./surfaces";
import {Avatar, BookCover, Icon, Link, message, useApp} from "./ui";

const identifier = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

function shareURL(key, id, shareId) {
    const url = new URL("/", location.origin);
    url.searchParams.set(key, id);
    if (shareId) url.searchParams.set("share", shareId);
    return url.href;
}

function ShareReader({reader}) {
    return <div className="share-reader"><Avatar user={reader}/><strong>{reader.name}</strong></div>;
}

function Quote({reader, book, text}) {
    return <div className="share-quote">
        <ShareReader reader={reader}/>
        <Icon name="quote" size={29}/>
        <blockquote>{text}</blockquote>
        <p>《{book.title}》 <span>·</span> {book.author}</p>
    </div>;
}

function ShareBookSummary({book}) {
    return <div className="share-book"><BookCover book={book}/><div>
        <h3>{book.title}</h3><p className="muted">{book.author}</p>
        {book.description && <p className="share-description">{book.description}</p>}
    </div></div>;
}

function ShareLink({url, title}) {
    const field = useRef(null);
    const {toast} = useApp();
    const nativeShare = typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare({title, url}));
    async function copy() {
        try {
            await navigator.clipboard.writeText(url);
            toast("已复制链接");
        } catch {
            field.current.focus();
            field.current.select();
            toast("链接已选中，可手动复制");
        }
    }
    async function share() {
        try { await navigator.share({title, url}); }
        catch (error) { if (error.name !== "AbortError") await copy(); }
    }
    return <div className="share-link-block">
        <label className="share-link-label">分享链接
            <input ref={field} readOnly value={url} onFocus={event => event.currentTarget.select()}/>
        </label>
        <div className="dialog-actions share-actions">
            {nativeShare && <button className="button" onClick={share}><Icon name="share" size={17}/> 分享</button>}
            <button className="button primary" onClick={copy}><Icon name="copy" size={17}/> 复制链接</button>
        </div>
    </div>;
}

function useShareLink(endpoint) {
    const [id, setId] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function generate(data) {
        setBusy(true);
        setError("");
        try {
            const response = await api(endpoint, {method: "POST", data});
            setId(response.id);
        } catch (failure) { setError(message(failure)); }
        finally { setBusy(false); }
    }
    return {id, busy, error, generate};
}

function loginURL() {
    const url = new URL(apiUrl("/auth/frienden/"));
    url.searchParams.set("next", location.pathname + location.search);
    return url.href;
}

function PrivateNotice({book, excerpt}) {
    return <div className="share-permission"><Icon name="lock" size={17}/><div>
        {excerpt && <p>任何拿到链接的人都可以看到这段书摘、书名、作者和你的昵称与头像。</p>}
        <p>持链人登录页间并接收后可以阅读全文、划线、评论和转分享。{book.diary && "包括历史版本和今后同步的内容。"}</p>
        <p className="muted">私密笔记不会分享。撤销链接无法收回已下载的副本。</p>
    </div></div>;
}

export function ShareBookForm({book}) {
    const {session} = useApp();
    const {id, busy, error, generate} = useShareLink(`/api/books/${book.id}/shares/`);
    const publicBook = book.featured || book.visibility === "public";
    const canCredit = session.user && !session.offline && navigator.onLine;
    return <div className="share-panel">
        <ShareBookSummary book={book}/>
        {!publicBook && <PrivateNotice book={book}/>}
        {canCredit && <div className="share-book-reader"><ShareReader reader={session.user}/>
            <p className="muted share-caption">分享卡片会显示你的昵称和头像。</p></div>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {publicBook || canCredit ? canCredit && !id ? <div className="dialog-actions share-actions">
            <button className="button primary" onClick={() => generate()} disabled={busy}>
                <Icon name="share" size={17}/> {busy ? "正在生成…" : "生成分享链接"}</button>
        </div> : <ShareLink title={`《${book.title}》 · 页间`} url={shareURL("book", book.id, id)}/> :
            <div className="share-permission"><Icon name="lock" size={17}/><div>
                <p>联网并登录后可以生成私密分享链接。</p>
            </div></div>}
    </div>;
}

export function ShareExcerptForm({book, chapter, selection}) {
    const {session} = useApp();
    const {id, busy, error, generate} = useShareLink(`/api/books/${book.id}/excerpts/`);
    return <div className="share-panel">
        <Quote book={book} reader={session.user} text={selection.quote}/>
        {book.visibility === "private" ? <PrivateNotice book={book} excerpt/> :
            <p className="muted share-caption">持有链接的人可以看到所选文字、你的昵称和头像。</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {id ? <ShareLink title={`《${book.title}》书摘 · 页间`} url={shareURL("excerpt", id)}/> :
            <div className="dialog-actions share-actions">
                <button className="button primary" onClick={() => generate({chapter, start: selection.start, end: selection.end})} disabled={busy}>
                    <Icon name="share" size={17}/> {busy ? "正在生成…" : "生成书摘链接"}</button>
            </div>}
    </div>;
}

export function SharedContent({type, id, creditId, close}) {
    const {toast} = useApp();
    const isExcerpt = type === "excerpt";
    const valid = identifier.test(id) && (creditId === null || identifier.test(creditId));
    const bookPath = `/api/books/${id.toLowerCase()}/`;
    const path = valid ? (isExcerpt ? `/api/excerpts/${id.toLowerCase()}/` :
        creditId === null ? bookPath : bookPath + `shares/${creditId.toLowerCase()}/`) : null;
    const {data: initial, error, retry} = useResource(path);
    const [accepted, setAccepted] = useState(null);
    const data = accepted || initial;
    const [busy, setBusy] = useState(false);
    const [revoked, setRevoked] = useState(false);
    const [revokeError, setRevokeError] = useState("");
    async function accept() {
        setBusy(true);
        setRevokeError("");
        try {
            const result = await api(path, {method: "POST"});
            setAccepted(result);
            if (result.book && !result.access) toast("已加入书架");
        } catch (failure) { setRevokeError(message(failure)); }
        finally { setBusy(false); }
    }
    async function revoke() {
        setBusy(true);
        try {
            await api(path, {method: "DELETE"});
            setRevoked(true);
            toast("分享链接已撤销");
        } catch (failure) { setRevokeError(message(failure)); }
        finally { setBusy(false); }
    }
    const book = data?.book;
    const unavailable = !valid || revoked || error?.status === 404;
    return <Modal title={isExcerpt ? "分享的书摘" : "分享的书籍"} close={close}>
        {unavailable ? <p className="muted" role="status">{isExcerpt ? "这条书摘链接已失效。" : "这本书暂时无法通过分享链接打开。"}</p> :
            error ? <div className="share-panel"><p className="form-error" role="alert">{message(error)}</p>
                <button type="button" className="button" onClick={retry}>重试 <Icon name="refresh" size={16}/></button></div> :
            !data ? <p className="muted" role="status">正在打开分享…</p> :
            data.access ? <div className="share-panel">
                {isExcerpt && data.quote ? <>
                    <Quote reader={data.reader} book={book} text={asCornerQuotes(data.quote)}/>
                    <p className="muted share-caption"><Icon name="lock" size={14}/> 这是私密书籍。{data.access === "login" ? "登录页间后可接收整本书，阅读原文和点评。" : "加入书架后可阅读原文和点评。"}</p>
                </> : <div className="share-permission"><Icon name="lock" size={20}/><div>
                    <strong>这是一份私密分享</strong>
                    <p>接收后，整本书会加入你的书架。你可以阅读原文、划线、参与点评。</p>
                </div></div>}
                {revokeError && <p className="form-error" role="alert">{revokeError}</p>}
                <div className="dialog-actions">{data.access !== "accept" ?
                    <a className="button primary" href={loginURL()}>{isExcerpt ? "登录页间查看全书" : "登录页间"} <Icon name="arrow" size={17}/></a> :
                    <button className="button primary" disabled={busy} onClick={accept}>{busy ? "正在接收…" : "接收并加入书架"}</button>}</div>
            </div> :
            <div className="share-panel">
                {!isExcerpt && data.reader && <div className="share-book-reader"><ShareReader reader={data.reader}/></div>}
                {isExcerpt ? <Quote reader={data.reader} book={book} text={asCornerQuotes(data.quote)}/> : <ShareBookSummary book={book}/>}
                <div className="dialog-actions share-actions">
                    {data.own && <button className="text-link" onClick={revoke} disabled={busy}>撤销链接</button>}
                    {isExcerpt && data.location?.end && <Link className="button"
                        href={urlFor(data.location.book, data.location.chapter, data.location.start) + "&discussion=" + data.location.end}>
                        查看点评</Link>}
                    {isExcerpt ? data.location &&
                        <Link className="button primary" href={urlFor(data.location.book, data.location.chapter, data.location.start)}>
                            打开原文 <Icon name="arrow" size={17}/></Link> :
                        <Link className="button primary" href={bookURL(book.id)}>查看书籍 <Icon name="arrow" size={17}/></Link>}
                </div>
                {revokeError && <p className="form-error" role="alert">{revokeError}</p>}
            </div>}
    </Modal>;
}
