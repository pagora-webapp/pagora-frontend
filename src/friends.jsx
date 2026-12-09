import {useState} from "react";
import {urlFor} from "./api";
import {useResource} from "./resource";
import {Avatar, BookCover, Empty, Icon, Link, message, useApp} from "./ui";

const dateFormat = new Intl.DateTimeFormat("zh-CN", {
    month: "long", day: "numeric", year: "numeric", timeZone: "Asia/Shanghai",
});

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
    const {session, openAccount} = useApp();
    const [refresh, setRefresh] = useState(0);
    const [filter, setFilter] = useState("all");
    const {data, error} = useResource(session.user ? `/api/friends/?refresh=${refresh}` : null);
    const canLogin = session.frienden || session.demo;
    const needsAttention = data?.available && (!data.spaces.length || data.spaces.some(space => space.status !== "connected"));
    const activity = data?.activity.filter(item => filter !== "same" || item.sameBook);
    const friends = new Map(data?.friends.map(friend => [friend.id, friend]));
    const people = data?.friends ?? [];
    return <div className="page narrow-top">
        <div className="section-head page-heading friends-heading">
            <div><h1>好友圈</h1><p>看看好友最近翻到了哪一页。</p></div>
        </div>
        {!session.user ? <Empty icon="users" title="登录后查看好友的阅读动态">
            {canLogin && <button className="button primary" onClick={() => openAccount()}>登录页间</button>}
        </Empty> : error ? <Empty title="暂时无法读取好友圈"><p>{message(error)}</p>
            <button className="button" onClick={() => setRefresh(value => value + 1)}>重试</button></Empty> :
            !data ? <p className="muted" role="status">正在同步好友圈…</p> : <div className="friends-layout">
                <section aria-label="好友阅读动态">
                    <div className="filters" aria-label="好友圈筛选">{[["all", "阅读动态"], ["same", "正在同读"], ["people", "好友"]].map(([id,label]) =>
                        <button key={id} className={`filter ${id === filter ? "selected" : ""}`} aria-pressed={id === filter}
                            onClick={() => setFilter(id)}>{label}</button>)}</div>
                    {needsAttention && <div className="friends-sync">
                        <span>部分好友动态可能还未同步。</span>
                        <button className="text-link" onClick={() => openAccount("frienden")}>查看账户设置 <Icon name="next" size={15}/></button>
                    </div>}
                    {filter === "people" ? people.length ? <ul className="friends-roster">{people.map(friend =>
                        <li key={friend.id}><Avatar user={friend}/><div><strong>{friend.name}</strong>
                            <p className="muted">{friend.spaces.join(" · ")}</p></div></li>)}</ul> :
                        <Empty icon="users" title="暂无使用页间的好友"/> :
                        activity.length ? activity.map(entry => <ReadingActivity key={`${entry.reader}:${entry.book.id}`}
                            entry={entry} friend={friends.get(entry.reader)}/>) :
                        <Empty icon="book" title={filter === "same" ? "暂时没有同读动态" : "暂时没有好友阅读动态"}>
                            {filter === "same" && <p>你和好友开始读同一本书后，这里会显示同读进度。</p>}
                        </Empty>}
                </section>
                {people.length > 0 && filter !== "people" && <aside className="friends-overview" aria-label="好友">
                    <h2>好友 <span>{people.length}</span></h2>
                    <ul className="friends-roster">{people.slice(0, 5).map(friend => <li key={friend.id}>
                        <Avatar user={friend} size="small"/><strong>{friend.name}</strong></li>)}</ul>
                    {people.length > 5 && <button className="text-link" onClick={() => setFilter("people")}>查看全部好友 <Icon name="next" size={15}/></button>}
                </aside>}
            </div>}
    </div>;
}
