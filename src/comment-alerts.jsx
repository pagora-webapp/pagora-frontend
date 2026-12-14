import {useCallback, useEffect, useRef, useState} from "react";
import {api, urlFor} from "./api";
import {activityTime, activityTimestamp} from "./activity-time";
import {Comments} from "./overlays";
import {useResource} from "./resource";
import {Drawer} from "./surfaces";
import {Avatar, Icon, Link, message, useApp} from "./ui";

const inbox = "/api/comment-alerts/";

export function useCommentAlerts(owner, offline) {
    const [state, setState] = useState(null);
    const pending = useRef(null);
    const apply = useCallback(({counts}) => {
        setState(current => {
            if (current?.owner === owner && JSON.stringify(current.counts) === JSON.stringify(counts)) return current;
            return {owner, counts};
        });
    }, [owner]);
    const refresh = useCallback(async () => {
        if (!owner || offline || document.hidden || !navigator.onLine) return;
        pending.current?.abort();
        const request = new AbortController();
        pending.current = request;
        try {
            const {counts} = await api(inbox + "?summary=1", {signal: request.signal});
            if (!request.signal.aborted) apply({counts});
        } catch { /* The next foreground refresh will retry. */ }
    }, [owner, offline, apply]);
    const acknowledge = useCallback(async (endpoint, ids) => {
        const result = await api(endpoint + "read/", {method: "POST", data: {ids}});
        pending.current?.abort();
        apply(result);
    }, [apply]);
    useEffect(() => {
        if (!owner || offline) return;
        refresh();
        const timer = setInterval(refresh, 45000);
        document.addEventListener("visibilitychange", refresh);
        window.addEventListener("focus", refresh);
        window.addEventListener("online", refresh);
        return () => {
            pending.current?.abort();
            clearInterval(timer);
            document.removeEventListener("visibilitychange", refresh);
            window.removeEventListener("focus", refresh);
            window.removeEventListener("online", refresh);
        };
    }, [owner, offline, refresh]);
    const counts = state && state.owner === owner ? state.counts : {};
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    return {counts, total, refresh, acknowledge};
}

function ThreadList({unreadOnly, select}) {
    const {alerts} = useApp();
    const path = inbox + (unreadOnly ? "?unread=1" : "?unread=0");
    const {data, error, retry} = useResource(path);
    const [extra, setExtra] = useState(null);
    const [loading, setLoading] = useState(false);
    const [failure, setFailure] = useState("");
    const more = extra ? extra.more : data?.more;
    const previousCounts = useRef(alerts.counts);
    useEffect(() => {
        if (previousCounts.current === alerts.counts) return;
        previousCounts.current = alerts.counts;
        setExtra(null);
        retry();
    }, [alerts.counts, retry]);
    async function loadMore() {
        setFailure("");
        setLoading(true);
        try {
            const next = await api(path + "&before=" + more);
            setExtra({threads: [...(extra?.threads ?? []), ...next.threads], more: next.more});
        } catch (reason) { setFailure(message(reason)); }
        finally { setLoading(false); }
    }
    if (error) return <p role="alert">{message(error)} <button className="text-link" onClick={retry}>重试</button></p>;
    if (!data) return <p className="muted" role="status">正在读取评论…</p>;
    const threads = [...data.threads, ...(extra?.threads ?? [])];
    if (!threads.length) return <div className="inbox-empty">
        <Icon name="feed" size={28}/>
        <p>{unreadOnly ? "没有未读评论" : "还没有收到评论"}</p>
        {!unreadOnly && <small>划线、想法和你参与的讨论有新回复时，会在这里提醒你。</small>}
    </div>;
    return <>
        {threads.map(({note, latest, kind, book, own, preview}) => {
            const count = alerts.counts[note] || 0;
            const relation = own ? kind === "highlight" ? "评论了你的划线" : "评论了你的想法" : "回复了你参与的讨论";
            return <button key={note} type="button" className="inbox-row" onClick={() => select(note)}>
                <Avatar user={latest.user}/>
                <span className="inbox-copy">
                    <span className="inbox-by"><strong>{latest.user.name}</strong>
                        <time dateTime={latest.created} title={activityTimestamp(latest.created)}>{activityTime(latest.created)}</time>
                        {count > 0 && <span className="unread-count" aria-label={count + " 条未读"}>{count}</span>}
                    </span>
                    <small>{relation} · 《{book}》</small>
                    <span className="inbox-text">{latest.body}</span>
                    <span className="inbox-origin">{preview}</span>
                </span>
            </button>;
        })}
        {more && <button type="button" className="text-link inbox-more" onClick={loadMore} disabled={loading}>
            {loading ? "正在加载…" : "更早的消息"}</button>}
        {failure && <p role="alert" className="form-error">{failure}</p>}
    </>;
}

function CommentThread({id, close}) {
    const endpoint = "/api/notes/" + id + "/comments/";
    const {data, error, retry} = useResource(endpoint + "?context=1");
    const {alerts} = useApp();
    const unread = alerts.counts[id] || 0;
    if (error) return <p role="alert">{message(error)} <button className="text-link" onClick={retry}>重试</button></p>;
    if (!data) return <p className="muted" role="status">正在读取讨论…</p>;
    const {note} = data;
    return <>
        <div className="inbox-context">
            <Link href={urlFor(note.book.id, note.chapter, note.start)} onClick={close}>
                <span>《{note.book.title}》 · {note.chapterTitle}</span><Icon name="arrow" size={16}/>
            </Link>
            <blockquote>{note.quote}</blockquote>
            {note.body && <p><strong>{note.user.name}</strong>　{note.body}</p>}
        </div>
        <Comments endpoint={endpoint} initial={data} unread={unread}/>
    </>;
}

export function CommentInbox({close}) {
    const {alerts} = useApp();
    const [selected, select] = useState(null);
    const [unreadOnly, filter] = useState(false);
    useEffect(() => { alerts.refresh(); }, [alerts.refresh, selected]);
    const back = selected && <button type="button" className="icon-button" aria-label="返回评论消息"
        onClick={() => select(null)}><Icon name="back"/></button>;
    return <Drawer title={selected ? "评论详情" : "评论消息"} className="comment-inbox" leading={back} close={close}>
        {!selected && <div className="inbox-filters">
            <button aria-pressed={!unreadOnly} onClick={() => filter(false)}>全部</button>
            <button aria-pressed={unreadOnly} onClick={() => filter(true)}>未读{alerts.total > 0 && " " + alerts.total}</button>
        </div>}
        <div className="inbox-scroll" key={selected ?? String(unreadOnly)}>
            {selected ? <CommentThread id={selected} close={close}/> :
                <ThreadList unreadOnly={unreadOnly} select={select}/>}
        </div>
    </Drawer>;
}
