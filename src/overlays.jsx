import {useEffect, useRef, useState} from "react";
import {DiaryImport} from "./diary";
import {activityTime, activityTimestamp} from "./activity-time";
import {api, apiUrl, urlFor} from "./api";
import {rememberSession} from "./offline-books";
import {Modal} from "./surfaces";
import {Avatar, Icon, Link, message, useApp} from "./ui";

export function ModalHost({modal, close}) {
    return <Modal title={modal?.title} open={Boolean(modal)} close={close} className={modal?.className}>{modal?.content}</Modal>;
}

export function AuthDialog({afterLogin, next}) {
    const {session, setSession, closeModal, toast} = useApp();
    const [busy, setBusy] = useState(false);
    const loginURL = new URL(apiUrl("/auth/frienden/"));
    loginURL.searchParams.set("next", next || location.pathname + location.search);
    async function demo() {
        setBusy(true);
        try {
            const {user} = await api("/api/session/demo/", {method: "POST"});
            rememberSession({...session, user});
            setSession(previous => ({...previous, user}));
            closeModal();
            await afterLogin?.();
        } catch (error) { toast(message(error)); }
        finally { setBusy(false); }
    }
    return <>
        <p className="muted">{session.offline ? "联网后可以登录。" :
            session.frienden ? "使用 Frienden 同步书架、进度和笔记。" :
                session.demo ? "在这台设备上体验页间。" : "登录服务暂时不可用。"}</p>
        <div className="dialog-actions">
            {session.frienden && !session.offline && <a className="button primary" href={loginURL.href}>
                使用 Frienden 登录 <Icon name="arrow" size={17}/></a>}
            {session.demo && !session.offline && <button className={session.frienden ? "button" : "button primary"}
                disabled={busy} onClick={demo}>本地体验</button>}
        </div>
    </>;
}

export function useForm(action) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function submit(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const submitter = event.nativeEvent.submitter;
        setError("");
        setBusy(true);
        try { await action(new FormData(form), form, submitter); }
        catch (failure) { setError(message(failure)); }
        finally { setBusy(false); }
    }
    return {busy, error, submit};
}

function UploadStep({onParsed}) {
    const fileInput = useRef(null);
    const [file, setFile] = useState(null);
    const [dragging, setDragging] = useState(false);
    const [fileError, setFileError] = useState("");
    function choose(next) {
        if (!next) return;
        if (!/\.(epub|mobi|azw3?|txt|pdf)$/i.test(next.name) || next.size > 25 * 1024 * 1024 || !next.size) {
            setFileError("请选择不超过 25 MB 的 PDF、EPUB、MOBI、AZW、AZW3 或 TXT 文件。");
            return;
        }
        setFileError("");
        setFile(next);
    }

    const {busy, error, submit} = useForm(async data => {
        if (!file || fileError) return;
        data.set("file", file);
        const preview = await api("/api/books/upload/preview/", {method: "POST", data});
        onParsed({...preview, fileName: file.name});
    });

    return <form className="dialog-form import-form" onSubmit={submit} aria-busy={busy}>
        <div className="import-file" data-dragging={dragging} onDragOver={event => {
            event.preventDefault();
            if (!busy) setDragging(true);
        }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
            onDrop={event => {
                event.preventDefault();
                setDragging(false);
                if (!busy) choose(event.dataTransfer.files[0]);
            }}>
            <Icon name={file ? "book" : "upload"} size={30}/>
            <div className="import-file-copy"><strong>{file?.name || "选择一本电子书"}</strong>
                <p>{file ? new Intl.NumberFormat("zh-CN", {style: "unit", unit: file.size < 1048576 ? "kilobyte" : "megabyte",
                    maximumFractionDigits: 1}).format(file.size / (file.size < 1048576 ? 1024 : 1048576)) : "PDF、EPUB、MOBI、AZW、AZW3、TXT"}</p>
                {!file && <p className="import-file-limit">单个文件不超过 25 MB<span>，也可拖到这里</span></p>}
            </div>
            <button type="button" className="button" disabled={busy} onClick={() => fileInput.current.click()}>
                {file ? "更换文件" : "选择文件"}</button>
            <input ref={fileInput} type="file" accept=".pdf,.epub,.mobi,.azw,.azw3,.txt" hidden onChange={event => {
                choose(event.target.files[0]);
                event.target.value = "";
            }}/>
        </div>
        {busy && <p className="muted" role="status">正在上传并解析电子书…</p>}
        <p className="form-error" role="alert">{fileError || error}</p>
        <div className="dialog-actions"><button className="button primary" type="submit" disabled={busy || !file || Boolean(fileError)}>
            {busy ? "正在解析…" : "上传并解析"} <Icon name="arrow" size={17}/></button></div>
    </form>;
}

function ConfirmImport({preview, restart, onImported}) {
    const heading = useRef(null);
    useEffect(() => { heading.current?.focus({preventScroll: true}); }, []);

    const {busy, error, submit} = useForm(async data => {
        const title = preview.duplicate ? preview.title : data.get("title").trim();
        if (!title) throw new Error("请输入书名。");
        const author = preview.duplicate ? preview.author : data.get("author").trim();
        onImported(await api("/api/books/upload/confirm/", {method: "POST", data: {draft: preview.draft, title, author}}));
    });

    return <form className="dialog-form import-form" onSubmit={submit} aria-busy={busy}>
        <div className="import-parsed"><Icon name="check" size={21}/>
            <div><h3 tabIndex={-1} ref={heading}>解析完成</h3><p>{preview.fileName}</p></div>
        </div>
        <div className="import-fields">
            <label>书名<input name="title" maxLength={160} disabled={busy} readOnly={preview.duplicate}
                defaultValue={preview.title} required/></label>
            <label>作者<input name="author" maxLength={120} disabled={busy} readOnly={preview.duplicate}
                defaultValue={preview.author} placeholder="选填"/></label>
        </div>
        <p className="import-privacy muted"><Icon name={preview.duplicate ? "shelf" : "lock"} size={16}/><span>
            {preview.duplicate ? "这本书已导入。确认后会使用书架中已有的信息。" : "导入的书籍默认私密，可在书架的「我的上传」中编辑。"}
        </span></p>
        <p className="form-error" role="alert">{error}</p>
        <div className="dialog-actions">
            <button type="button" className="button" disabled={busy} onClick={restart}>重新选文件</button>
            <button className="button primary" type="submit" disabled={busy}>{busy ? "正在导入…" : "确认导入"}</button>
        </div>
    </form>;
}

export function ImportForm() {
    const [diary, setDiary] = useState(false);
    const [preview, setPreview] = useState(null);
    const [imported, setImported] = useState(null);
    if (imported) return <div className="import-result">
        <p className="import-status" role="status"><Icon name="check" size={18}/>
            {imported.duplicate ? "这本书已在书架中" : "导入成功"}</p>
        <h3>《{imported.book.title}》</h3>
        <div className="dialog-actions">
            <Link href={urlFor(imported.book.id)} className="button primary">开始阅读 <Icon name="arrow" size={17}/></Link>
            <Link href={`/shelf/?view=${diary ? "diary" : "uploads"}&imported=${imported.book.id}`} className="button">{diary ? "查看日记" : "查看我的上传"}</Link>
        </div>
    </div>;
    return <>
        {!preview && <div className="import-source" role="group" aria-label="导入来源">
            <button type="button" aria-pressed={!diary} onClick={() => setDiary(false)}>本地文件</button>
            <button type="button" aria-pressed={diary} onClick={() => setDiary(true)}>一滴日记</button>
        </div>}
        {diary ? <DiaryImport onImported={setImported}/> : <>
        <ol className="import-steps" aria-label="导入步骤">
            <li aria-current={!preview ? "step" : undefined}><span>{preview ? <Icon name="check" size={14}/> : "1"}</span>上传文件</li>
            <li aria-current={preview ? "step" : undefined}><span>2</span>确认书籍信息</li>
        </ol>
        {preview ? <ConfirmImport preview={preview} restart={() => setPreview(null)} onImported={setImported}/> :
            <UploadStep onParsed={setPreview}/>}
        </>}
    </>;
}

export function NoteEditor({note, save}) {
    const {closeModal, toast} = useApp();
    const {busy, error, submit} = useForm(async (data, _form, submitter) => {
        const visibility = submitter?.value === "shared" ? "shared" : "private";
        await save({body: data.get("body") ?? "", visibility});
        closeModal();
        toast(visibility === "shared" ? "已保存，读者可见" : "已私密保存");
    });
    return <form className="dialog-form thought-form" onSubmit={submit}>
        <blockquote className="thought-quote">{note.quote}</blockquote>
        {note.kind === "note" && <label>我的想法<textarea name="body" maxLength={3000} rows={5}
            placeholder="读到这里，你想到了什么？" defaultValue={note.body} required/></label>}
        <p className="form-error" role="alert">{error}</p>
        <div className="dialog-actions thought-actions">
            <button className="button thought-private" type="submit" value="private" disabled={busy}>
                <Icon name="lock" size={16}/> 私密保存</button>
            <button className="button primary thought-save" type="submit" value="shared" title="读者可见" disabled={busy}>保存</button>
        </div>
    </form>;
}

export function Comments({endpoint, initial, refresh, unread = 0}) {
    const {session, alerts} = useApp();
    const [thread, setThread] = useState(initial);
    const [older, setOlder] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [failure, setFailure] = useState("");
    const [readError, setReadError] = useState(false);
    const [acknowledged, setAcknowledged] = useState(null);
    const [attempt, retry] = useState(0);
    const list = useRef(null);
    const {comments, more} = thread;
    const {busy, error, submit} = useForm(async (data, form) => {
        const update = await api(endpoint, {method: "POST", data: {body: data.get("body")}});
        setThread(update);
        form.reset();
        await refresh?.(update.replies);
    });
    useEffect(() => {
        const root = list.current;
        const first = root.querySelector("[data-new]");
        root.scrollTop = first ? first.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop : root.scrollHeight;
    }, [comments]);
    useEffect(() => {
        if (!session.user) return;
        const ids = comments.filter(row => row.unread).map(row => row.id);
        if (!ids.length) {
            setAcknowledged(comments);
            return;
        }
        let sent = false;
        function acknowledge() {
            if (sent || document.hidden) return;
            sent = true;
            setReadError(false);
            alerts.acknowledge(endpoint, ids).then(() => setAcknowledged(comments)).catch(() => setReadError(true));
        }
        acknowledge();
        document.addEventListener("visibilitychange", acknowledge);
        return () => document.removeEventListener("visibilitychange", acknowledge);
    }, [comments, endpoint, session.user?.id, alerts.acknowledge, attempt]);

    async function latest() {
        setSyncing(true);
        setFailure("");
        try { setThread(await api(endpoint)); }
        catch (reason) { setFailure(message(reason)); }
        finally { setSyncing(false); }
    }
    async function earlier() {
        setOlder(true);
        setFailure("");
        try {
            const page = await api(endpoint + "?before=" + more);
            setThread({...page, comments: [...page.comments, ...comments.map(row => ({...row, unread: false}))]});
        } catch (reason) { setFailure(message(reason)); }
        finally { setOlder(false); }
    }
    return <>
        {unread > 0 && !more && acknowledged === comments &&
            <button type="button" className="text-link earlier-comments" onClick={latest} disabled={syncing || busy}>查看最新回复</button>}
        {more && <button type="button" className="text-link earlier-comments" disabled={busy || older || readError}
            onClick={earlier}>{older ? "正在加载…" : "查看更早的评论"}</button>}
        {failure && <p className="form-error" role="alert">{failure}</p>}
        {readError && <p className="form-error" role="alert">已读状态未同步。 <button className="text-link"
            onClick={() => retry(value => value + 1)}>重试</button></p>}
        <div ref={list} className="comments">{comments.length ? comments.map(row =>
            <div className="comment" data-new={row.unread || undefined} key={row.id}><Avatar user={row.user}/><div>
                <div className="comment-by"><strong>{row.user.name}</strong>
                    {row.unread && <small>新</small>}
                    <time dateTime={row.created} title={activityTimestamp(row.created)}>{activityTime(row.created)}</time>
                </div>
                <p>{row.body}</p></div></div>) : <p className="muted">还没有回应。</p>}</div>
        {session.user && <form className="dialog-form" onSubmit={submit}>
            <label>写回应<textarea name="body" rows={3} required maxLength={1000}/></label>
            <p className="form-error" role="alert">{error}</p><button className="button primary" disabled={busy || older || syncing}>发送回应</button>
        </form>}
    </>;
}

function DeleteNote({note, endpoint, refresh}) {
    const {closeModal, toast, alerts} = useApp();
    const [busy, setBusy] = useState(false);
    async function remove() {
        setBusy(true);
        try {
            await api(endpoint, {method: "DELETE"});
            closeModal();
            alerts.refresh();
            await refresh({id: note.id, deleted: true});
            toast("已删除");
        } catch (error) { toast(message(error)); }
        finally { setBusy(false); }
    }
    return <><p className="muted">这条{note.kind === "bookmark" ? "书签" : "笔记"}及其评论将从页间移除。</p>
        <div className="dialog-actions"><button className="button" onClick={closeModal}>取消</button>
            <button className="button danger" onClick={remove} disabled={busy}>删除</button></div></>;
}

export function NoteCard({note, refresh, feed = false, spotlight = false, discussion = false}) {
    const {session, openModal, toast, alerts} = useApp();
    const unread = alerts.counts[note.id] || 0;
    const [busy, setBusy] = useState(false);
    const [inlineComments, setInlineComments] = useState(null);
    const endpoint = `/api/notes/${note.id}/`;
    const label = {bookmark: "书签", highlight: "划线", note: "想法"}[note.kind];
    const jump = urlFor(note.book.id, note.chapter, note.start, note.id);
    async function interact(action) {
        if (!session.user && action !== "comments") return;
        setBusy(true);
        try {
            switch (action) {
                case "like": {
                    const {likes} = await api(endpoint + "reaction/", {method: note.liked ? "DELETE" : "POST"});
                    await refresh({id: note.id, likes, liked: !note.liked});
                    break;
                }
                case "follow":
                    await api(`/api/readers/${note.user.id}/follow/`, {method: note.followed ? "DELETE" : "POST"});
                    await refresh();
                    break;
                case "comments": {
                    if (discussion && inlineComments) {
                        setInlineComments(null);
                        break;
                    }
                    const path = endpoint + "comments/";
                    const comments = await api(path);
                    if (discussion) setInlineComments(comments);
                    else openModal("笔记回应", <Comments endpoint={path} initial={comments} refresh={replies => refresh({id: note.id, replies})}/>);
                    break;
                }
                case "edit":
                    openModal(note.kind === "highlight" ? "设置划线" : "写下想法",
                        <NoteEditor note={note} save={async data => {
                            const result = await api(endpoint, {method: "PATCH", data});
                            alerts.refresh();
                            await refresh(result.note);
                        }}/>);
                    break;
                case "delete":
                    openModal("删除这条笔记？", <DeleteNote note={note} endpoint={endpoint} refresh={refresh}/>);
                    break;
            }
        } catch (error) { toast(message(error)); }
        finally { setBusy(false); }
    }
    return <article className={`note-card${spotlight ? " spotlight" : ""}${discussion ? " discussion-card" : ""}`} data-note-id={note.id}>
        <div className="note-by"><Avatar user={note.user}/><div><strong>{note.user.name}</strong>
            {!discussion && <small>{feed ? note.book.title : note.chapterTitle} · {label}</small>}</div>
            {session.user && !note.own && feed && <button className="link-button note-follow" disabled={busy}
                onClick={() => interact("follow")}>{note.followed ? "已关注" : "关注"}</button>}
            {note.own && <span className="note-scope">{note.visibility === "private" ?
                <><Icon name="lock" size={14}/> 私密</> : "读者可见"}</span>}
        </div>
        {!discussion && (note.quote ? <blockquote><Link href={jump}>{note.quote}</Link></blockquote> :
            <Link href={jump} className="link-button">定位书签 <Icon name="arrow" size={14}/></Link>)}
        {note.body && <p>{note.body}</p>}
        <div className="note-actions">
            {note.visibility === "shared" && <>
                {session.user ? <button className={`icon-button ${note.liked ? "liked" : ""}`} aria-label={note.liked ? "取消喜欢" : "喜欢"}
                    aria-pressed={note.liked} disabled={busy} onClick={() => interact("like")}><Icon name="heart" size={17}/> {note.likes}</button> :
                    <span className="icon-button" aria-label={`${note.likes} 个喜欢`}><Icon name="heart" size={17}/> {note.likes}</span>}
                <button className="icon-button" aria-label={unread ? "评论，" + unread + " 条未读" : "评论"} disabled={busy}
                    aria-expanded={discussion ? Boolean(inlineComments) : undefined}
                    onClick={() => interact("comments")}><Icon name="feed" size={17}/> {note.replies}
                    {unread > 0 && <span className="unread-count">{unread}</span>}</button>
            </>}
            {note.own && <>
                {note.kind !== "bookmark" && <button className="link-button" disabled={busy} onClick={() => interact("edit")}>编辑</button>}
                <button className="link-button" disabled={busy} onClick={() => interact("delete")}>删除</button>
            </>}
        </div>
        {inlineComments && note.visibility === "shared" && <div className="discussion-replies">
            <Comments endpoint={endpoint + "comments/"} initial={inlineComments} unread={unread}
                refresh={replies => refresh({id: note.id, replies})}/></div>}
    </article>;
}
