import {useEffect, useState} from "react";
import {activityTime, activityTimestamp, groupActivity} from "./activity-time";
import {bookURL, urlFor} from "./api";
import {viewLink} from "./navigation";
import {useResource} from "./resource";
import {Avatar, BookCover, BookProgress, Empty, Icon, Link, useApp} from "./ui";

const activityLabels = {started: "开始阅读", finished: "已读完", note: "提交笔记", review: "读后总结"};

function ReadingActivity({entry, friend, now}) {
    const {book, progress, note, review} = entry;
    const action = activityLabels[entry.kind] || (entry.finished ? "已读完" : "正在读");
    const href = note ? urlFor(book.id, note.chapter, note.start, note.id) : bookURL(book.id) + (review ? "?review=read" : "");
    const kind = entry.kind || (entry.finished ? "finished" : "progress");
    return <article className="friend-reading" data-kind={kind}>
        <div className="friend-byline"><Avatar user={friend} size="small"/>
            <span className="friend-activity-actor"><strong>{entry.own ? "我" : friend.name}</strong><span>{action}</span></span>
            {entry.readingAt && <time dateTime={entry.readingAt} title={activityTimestamp(entry.readingAt)}>
                {activityTime(entry.readingAt, now)}</time>}</div>
        <Link href={href} className="friend-book">
            <BookCover book={book}/>
            <div><h3>{book.title}</h3><p className="muted">{book.author}</p>
                {note && <p className="friend-note-preview">{note.body}</p>}
                {review && <blockquote className="friend-summary-preview">{review.body}</blockquote>}
                {!note && !review && progress && <BookProgress progress={progress}/>}</div>
            <Icon name="arrow" size={17}/>
        </Link>
    </article>;
}

const views = [["activity", "阅读动态"], ["together", "同读"], ["people", "好友"]];

export function FriendsPage({view}) {
    const {session, openAccount, askLogin} = useApp();
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(timer);
    }, []);
    const filter = views.some(([id]) => id === view) ? view : "activity";
    const {data, error, retry} = useResource(session.user && !session.offline ? "/api/friends/" : null);
    const canLogin = session.frienden || session.demo;
    const hasConnections = data?.spaces.some(space => space.status === "connected");
    const unavailable = data?.available && data.spaces.some(space => space.status === "unavailable");
    const needsAttention = data?.available && data.spaces.some(space =>
        ["rebind", "expired", "permission"].includes(space.status));
    const spaceNames = new Map(data?.spaces.map(space => [space.space, space.name || space.space]));
    const activity = data?.activity.filter(item => filter !== "together" || !item.own && item.sameBook);
    const friends = new Map(data?.friends.map(friend => [friend.id, friend]));
    const people = data?.friends ?? [];
    return <div className="page collection-page friends-page catalog-page">
        <header className="section-head page-heading"><h1>好友圈</h1></header>
        {!session.user ? <Empty icon="users" title="登录后查看好友的阅读动态">
            {canLogin && <button type="button" className="button primary" onClick={() => askLogin()}>登录页间</button>}
        </Empty> : session.offline ? <Empty icon="users" title="联网后可查看好友动态">
            <Link className="button primary" href="/shelf/?view=all">打开离线书架</Link>
        </Empty> : error ? <Empty icon="users" title="暂时无法读取好友圈"><p>连接恢复后可以重新同步。</p>
            <button className="button" onClick={retry}>重试</button></Empty> :
            !data ? <p className="muted" role="status">正在同步好友圈…</p> : <>
                <nav className="view-tabs" aria-label="好友圈视图">{views.map(([id, label]) =>
                    <Link key={id} href={viewLink("/friends/", id, "activity")} aria-current={id === filter ? "page" : undefined}>
                        {label}{id === "people" && (!unavailable || people.length > 0) && <span>{people.length}</span>}
                    </Link>)}</nav>
                {unavailable && (hasConnections || filter === "activity") && <p className="friends-sync" role="status">
                    <span>{hasConnections ? "部分空间暂时无法同步好友" : "暂时无法同步好友"}</span>
                    <button className="text-link" onClick={retry}>重试</button>
                </p>}
                {needsAttention && (hasConnections || filter === "activity") && <p className="friends-sync">
                    <span>{hasConnections ? "部分空间需要检查授权" : "好友空间需要检查授权"}</span>
                    <button className="text-link" onClick={() => openAccount("frienden")}>管理连接 <Icon name="next" size={15}/></button>
                </p>}
                <section aria-label={views.find(([id]) => id === filter)[1]}>
                    {filter !== "activity" && unavailable && !hasConnections ?
                        <Empty icon="users" title="暂时无法同步好友">
                            <button className="button primary" onClick={retry}>重试</button>
                        </Empty> : filter !== "activity" && data.available && !hasConnections && !people.length ?
                        <Empty icon="users" title={needsAttention ? "检查空间授权后即可查看好友" : "连接 Frienden 空间后即可查看好友"}>
                            <button className="button primary" onClick={() => openAccount("frienden")}>前往好友与空间</button>
                        </Empty> :
                    filter === "people" ? people.length ? <ul className="friends-roster">{people.map(friend =>
                        <li key={friend.id}><Avatar user={friend}/><div><strong>{friend.name}</strong>
                            <p className="muted">{friend.spaces.map(slug => spaceNames.get(slug) || slug).join(" · ")}</p></div></li>)}</ul> :
                        <Empty icon="users" title="暂无使用页间的好友"/> :
                        activity.length ? <div className="friends-timeline">{groupActivity(activity, now).map(group =>
                            <section className="activity-day" key={group.key} aria-label={group.label}>
                                <h2 className="activity-date">{group.label}</h2>
                                <div>{group.entries.map(entry => <ReadingActivity key={entry.id || `${entry.reader}:${entry.book.id}`}
                                    entry={entry} now={now} friend={entry.own ? session.user : friends.get(entry.reader) || {name: "页间读者"}}/>)}</div>
                            </section>)}</div> :
                        <Empty icon="book" title={filter === "together" ? "暂时没有同读动态" : "暂时没有阅读动态"}>
                            {filter === "together" && <p>你和好友开始读同一本书后，这里会显示同读进度。</p>}
                            {filter === "together" && <Link className="button" href="/friends/">查看阅读动态</Link>}
                            {filter === "activity" && <Link className="button" href="/">发现书籍</Link>}
                        </Empty>}
                </section>
            </>}
    </div>;
}
