import {useEffect, useState} from "react";
import {api, bookURL} from "./api";
import {Icon, Link, message, useApp} from "./ui";

export function DiaryImport({onImported}) {
    const [url, setUrl] = useState("");
    const [draft, setDraft] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function submit(event) {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            const data = draft ? {url, title: draft.title, author: draft.author, digest: draft.digest} : {url, preview: true};
            const result = await api("/api/diaries/", {method: "POST", data});
            if (result.book) onImported(result);
            else setDraft(result);
        } catch (failure) { setError(message(failure)); }
        finally { setBusy(false); }
    }
    return <form className="dialog-form diary-import" onSubmit={submit}>
        {!draft ? <>
            <label>一滴日记分享链接<input type="url" required autoComplete="off" inputMode="url" maxLength={2048}
                placeholder="https://drop.jyonn.space/?share=…" disabled={busy} value={url}
                onChange={e => setUrl(e.target.value)}/></label>
            <p className="muted">在一滴中分享一篇或多篇日记，勾选正文后复制链接。页间只导入正文和已分享的时间。</p>
        </> : <>
            <div className="diary-sample"><strong>正文预览 · 共 {draft.chapterCount} 节</strong>
                <p>{draft.sample}</p></div>
            <label>日记名称<input required disabled={busy} maxLength={160} value={draft.title}
                onChange={e => setDraft({...draft, title: e.target.value})}/></label>
            <label>作者<input disabled={busy} maxLength={120} value={draft.author}
                onChange={e => setDraft({...draft, author: e.target.value})}/></label>
            <p className="muted">默认私密，保存在「书架 · 日记」。原链接有效时可手动同步，链接过期后仍可阅读已保存的版本。请确认你有权保存和分享这些内容。</p>
        </>}
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="dialog-actions">
            {draft && <button type="button" disabled={busy} className="button" onClick={() => { setDraft(null); setError(""); }}>上一步</button>}
            <button className="button primary" disabled={busy || !(draft ? draft.title : url).trim()}>
                {draft ? busy ? "正在导入…" : "导入日记" : busy ? "正在读取…" : "预览日记"}</button>
        </div>
    </form>;
}

function Versions({book, versions}) {
    return <div className="diary-versions">
        <p className="muted">每个版本分别保存阅读进度、划线和点评。</p>
        {versions.map(item => <Link key={item.id} href={bookURL(item.id)} aria-current={item.id === book.id ? "page" : undefined}>
            <span>第 {item.version} 版 {item.version === book.latest && <small>最新</small>}
                <time dateTime={item.created}>{new Date(item.created).toLocaleString("zh-CN", {dateStyle: "medium", timeStyle: "short"})}</time>
            </span>{item.id === book.id ? <span>当前版本</span> : <Icon name="next" size={18}/>}
        </Link>)}
    </div>;
}

export function DiarySync({book, onSync}) {
    const {toast} = useApp();
    const [busy, setBusy] = useState(false);
    async function sync() {
        if (busy) return;
        setBusy(true);
        try {
            const result = await api("/api/books/" + book.id + "/sync/", {method: "POST"});
            toast(result.changed ? "已同步至第 " + result.book.version + " 版，旧版已保留" :
                "已是最新内容 · 第 " + result.book.version + " 版");
            onSync(result.book);
        } catch (failure) { toast(message(failure)); }
        finally { setBusy(false); }
    }
    return <button className="text-link diary-sync" type="button" disabled={busy} onClick={sync}
        aria-label={"同步日记《" + book.title + "》"} aria-busy={busy}>
        <Icon name="refresh" size={15}/>{busy ? "同步中…" : "同步日记"}</button>;
}

export function DiaryControls({book, versions}) {
    const {openModal, navigate, session} = useApp();
    useEffect(() => {
        if (new URLSearchParams(location.search).get("versions") === "1") {
            history.replaceState(history.state, "", bookURL(book.id));
            openModal("日记版本", <Versions book={book} versions={versions}/>);
        }
    }, [book, versions, openModal]);
    return <div className="diary-controls">
        <button className="text-link" onClick={() => openModal("日记版本", <Versions book={book} versions={versions}/>)}>
            一滴日记 · 第 {book.version} 版{book.latest > book.version && " · 有新版"}<Icon name="down" size={14}/></button>
        {book.owned && !session.offline && <DiarySync book={book} onSync={current => {
            if (current.id !== book.id) navigate(bookURL(current.id));
        }}/>}
    </div>;
}
