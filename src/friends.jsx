import {useState} from "react";
import {api, urlFor} from "./api";
import {useResource} from "./resource";
import {Avatar, BookCover, Empty, Icon, Link, message, useApp} from "./ui";

const dateFormat = new Intl.DateTimeFormat("zh-CN", {
    month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Shanghai",
});
const statusLabels = {connected: "已连接", expired: "授权已过期", unavailable: "暂时无法同步"};

function ReadingActivity({entry, friend}) {
    const {book, progress} = entry;
    const place = progress && (entry.finished ? "已读完" : [
        progress.chapterTitle || `第 ${progress.chapter + 1} 节`,
        progress.page ? `第 ${progress.page} 页` : null,
    ].filter(Boolean).join(" · "));
    return <article className="friend-reading">
        <div className="friend-byline"><Avatar user={friend} size="small"/><strong>{friend.name}</strong>
            {entry.readingAt && <time dateTime={entry.readingAt}>{dateFormat.format(new Date(entry.readingAt))}</time>}</div>
        <Link href={urlFor(book.id)} className="friend-book">
            <BookCover book={book}/>
            <div><h2>{book.title}</h2><p className="muted">{book.author}</p>
                {place && <p className="friend-position"><Icon name="bookmark" size={16}/>{place}</p>}</div>
            <Icon name="arrow" size={17}/>
        </Link>
    </article>;
}

export function FriendsPage() {
    const {session, askLogin, toast} = useApp();
    const [refresh, setRefresh] = useState(0);
    const [filter, setFilter] = useState("all");
    const [working, setWorking] = useState(false);
    const [shareOverride, setShareOverride] = useState(null);
    const {data, error} = useResource(session.user ? `/api/friends/?refresh=${refresh}` : null);

    async function changeSpace(method, identity) {
        setWorking(true);
        try {
            const response = await api("/api/frienden/spaces/", {method, data: {identity}});
            if (method === "POST") window.location.assign(response.url);
            else setRefresh(value => value + 1);
        } catch (error) {
            toast(message(error));
        } finally {
            setWorking(false);
        }
    }

    async function shareReading(event) {
        setWorking(true);
        try {
            const result = await api("/api/friends/sharing/", {method: "PATCH", data: {shareReading: event.target.checked}});
            setShareOverride(result.shareReading);
        } catch (error) {
            toast(message(error));
        } finally {
            setWorking(false);
        }
    }

    const canLogin = session.frienden || session.demo;
    const activity = data?.activity.filter(item => filter !== "same" || item.sameBook);
    const friends = new Map(data?.friends.map(friend => [friend.id, friend]));
    return <div className="page narrow-top">
        <div className="section-head page-heading"><h1>好友圈</h1>
            {data?.available && <a className="text-link" href="#frienden-spaces">管理空间 <Icon name="next" size={16}/></a>}
        </div>
        {!session.user ? <Empty icon="users" title={canLogin ? "登录后查看好友的阅读动态" : "好友圈等待 Frienden 登录开通"}>
            {canLogin && <button className="button primary" onClick={() => askLogin()}>登录页间</button>}
        </Empty> : error ? <Empty title="无法读取好友圈"><p>{message(error)}</p>
            <button className="button" onClick={() => setRefresh(value => value + 1)}>重试</button></Empty> :
            !data ? <p className="muted" role="status">正在同步好友圈…</p> : <div className="friends-layout">
                <section aria-label="好友阅读动态">
                    <div className="filters" aria-label="好友圈筛选">{[["all", "阅读动态"], ["same", "正在同读"], ["people", "好友"]].map(([id,label]) =>
                        <button key={id} className={`filter ${id === filter ? "selected" : ""}`} aria-pressed={id === filter}
                            onClick={() => setFilter(id)}>{label}</button>)}</div>
                    {filter === "people" ? data.friends.length ? <ul className="friends-roster">{data.friends.map(friend =>
                        <li key={friend.id}><Avatar user={friend}/><div><strong>{friend.name}</strong>
                            <p className="muted">{friend.spaces.join(" · ")}</p></div></li>)}</ul> :
                        <Empty icon="users" title="暂无使用页间的好友"><p>授权更多 Frienden 空间后，页间会合并各空间中的好友。</p></Empty> :
                        activity.length ? activity.map(entry => <ReadingActivity key={`${entry.reader}:${entry.book.id}`}
                            entry={entry} friend={friends.get(entry.reader)}/>) :
                        <Empty icon="book" title={filter === "same" ? "暂时没有同读动态" : "暂时没有好友阅读动态"}>
                            <p>{filter === "same" ? "把好友正在读的书加入书架，就能在这里看到同读进度。" :
                                "好友开始阅读后，这里会显示他们读过的可见书籍。"}</p></Empty>}
                </section>
                <aside className="friends-settings" aria-labelledby="frienden-spaces">
                    <h2 id="frienden-spaces">Frienden 空间</h2>
                    {data.spaces.length ? <ul className="friend-spaces">{data.spaces.map(space => <li key={space.id}>
                        <div><strong>{space.space}</strong><p className="muted">{space.nickname} · {statusLabels[space.status]}</p></div>
                        <div className="friend-space-actions">
                            {space.status === "unavailable" && <button className="text-link" disabled={working}
                                onClick={() => setRefresh(value => value + 1)}>重试</button>}
                            {space.status === "expired" && <button className="text-link" disabled={working || !data.available}
                                onClick={() => changeSpace("POST", space.id)}>重新授权</button>}
                            {data.spaces.length > 1 && <button className="text-link" disabled={working}
                                onClick={() => changeSpace("DELETE", space.id)} aria-label={`移除 ${space.space} 空间`}>移除</button>}
                        </div>
                    </li>)}</ul> : <p className="muted">连接已验证同一手机号的 Frienden 空间，同步各空间里也在使用页间的好友。</p>}
                    {data.available && <button className="button" disabled={working} onClick={() => changeSpace("POST")}>
                        绑定空间 <Icon name="next" size={16}/></button>}
                    {data.available && <label className="friend-sharing">
                        <input type="checkbox" checked={shareOverride ?? data.shareReading} disabled={working} onChange={shareReading}/>
                        <span><strong>向好友共享阅读动态</strong><small>默认共享。好友可以看到公开书籍的动态。各自拥有同一版本时，也可以看到同读进度。</small></span>
                    </label>}
                </aside>
            </div>}
    </div>;
}
