import {useEffect, useRef, useState} from "react";
import {NoteCard} from "./overlays";
import {PassageDiscussion} from "./reader-discussion";
import {twoPageQuery} from "./reader-spread";
import {ReadingContents} from "./reader-toc";
import {useResource} from "./resource";
import {BottomSheet, Drawer} from "./surfaces";
import {Icon, Link, message, useApp} from "./ui";

function useWideReader() {
    const [wide, setWide] = useState(() => matchMedia(twoPageQuery).matches);
    useEffect(() => {
        const media = matchMedia(twoPageQuery);
        const change = event => setWide(event.matches);
        media.addEventListener("change", change);
        return () => media.removeEventListener("change", change);
    }, []);
    return wide;
}

function ReaderMenu({open, search, actions, bookmark, shareBook, turn, canGoBack, canGoForward}) {
    const items = [
        ["list", "目录", () => open("toc")], ["note", "读者笔记", () => open("notes")], ["settings", "阅读设置", () => open("settings")],
        ["search", "搜索书内", search], ["bookmark", "添加书签", bookmark], ["more", "书籍操作", actions],
    ];
    return <>
        <div className="reader-actions">{items.map(([icon, label, action]) =>
            <button key={icon} type="button" onClick={action}><Icon name={icon} size={22}/>{label}</button>)}</div>
        <div className="reader-menu-links">
            <Link href="/shelf/" className="link-button"><Icon name="back" size={16}/> 书架</Link>
            <button className="text-link reader-share-book" onClick={shareBook}><Icon name="share" size={16}/> 分享书籍</button>
            <div>
                <button type="button" className="icon-button" aria-label="上一页" disabled={!canGoBack} onClick={() => turn(-1)}>
                    <Icon name="prev" size={19}/></button>
                <button type="button" className="icon-button" aria-label="下一页" disabled={!canGoForward} onClick={() => turn(1)}>
                    <Icon name="next" size={19}/></button>
            </div>
        </div>
    </>;
}

function ReaderSettings({settings, update}) {
    const change = (key, value) => update({...settings, [key]: value});
    return <div className="reader-setting-list">
        <fieldset><legend>纸张</legend><div className="reader-paper-options">
            {[["system", "跟随外观"], ["paper", "米纸"], ["plain", "白纸"], ["night", "夜读"]].map(([theme, label]) =>
                <button type="button" key={theme} data-paper={theme} aria-pressed={settings.theme === theme}
                    onClick={() => change("theme", theme)}>{label}</button>)}
        </div></fieldset>
        <label>字号 <output>{settings.size} px</output><input type="range" name="size" min={16} max={28}
            value={settings.size} onChange={event => change("size", Number(event.target.value))}/></label>
        <label>行距<select name="spacing" value={settings.spacing} onChange={event => change("spacing", Number(event.target.value))}>
            <option value="1.65">紧凑</option><option value="1.95">舒展</option><option value="2.25">宽松</option></select></label>
        <label className="checkbox-label"><input type="checkbox" name="showMarks" checked={settings.showMarks}
            onChange={event => change("showMarks", event.target.checked)}/>显示书友划线</label>
        <label className="checkbox-label"><input type="checkbox" name="cornerQuotes" checked={settings.cornerQuotes}
            onChange={event => change("cornerQuotes", event.target.checked)}/>中文直角引号 『』「」</label>
    </div>;
}

function NotesPanel({path, chapter, rows, spotlight, refresh, revision, bookmark}) {
    const [tab, setTab] = useState("chapter");
    const {session} = useApp();
    const list = useRef(null);
    const personal = tab !== "chapter" && Boolean(session.user);
    const {data, error} = useResource(personal ? `${path}notes/?v=${revision}` : null);
    const entries = tab === "chapter" ? rows.filter(note => note.kind !== "bookmark") :
        (data?.notes || []).filter(note => tab === "bookmarks" ? note.kind === "bookmark" : note.kind !== "bookmark");

    useEffect(() => {
        if (spotlight === null || tab !== "chapter") return;
        const frame = requestAnimationFrame(() => {
            const root = list.current;
            const row = root.querySelector(`[data-note-id="${spotlight}"]`);
            if (row) root.scrollTop += row.getBoundingClientRect().top - root.getBoundingClientRect().top;
        });
        return () => cancelAnimationFrame(frame);
    }, [spotlight, tab]);

    function empty() {
        if (error) return message(error);
        if (personal && !data) return "正在读取…";
        if (tab === "bookmarks") return "还没有书签。";
        if (tab === "own" && !session.user) return "登录后，你的笔记会在这里汇总。";
        return "选中一段正文，即可划线或写下想法。";
    }

    return <div className="reader-notes">
        <div className="note-tabs">{[["chapter", "本节"], ["own", "我的"], ["bookmarks", "书签"]].map(([id, label]) =>
            <button type="button" key={id} className={tab === id ? "selected" : ""} aria-pressed={tab === id}
                onClick={() => setTab(id)}>{label}</button>)}</div>
        <div className="reader-note-list" ref={list}>
            {tab === "bookmarks" && <button type="button" className="button reader-add-bookmark" onClick={bookmark}>
                <Icon name="bookmark" size={17}/> 标记这一页</button>}
            {entries.length ? entries.map(entry => <NoteCard note={entry} refresh={refresh}
                spotlight={entry.id === spotlight && entry.chapter === chapter} key={entry.id}/>) :
                <p className="panel-empty">{empty()}</p>}
        </div>
    </div>;
}

const titles = {menu: "阅读菜单", toc: "目录", notes: "读者笔记", settings: "阅读设置", discussion: "句子点评"};

export function ReaderPanels({panel, open, close, book, toc, activePath, chapterCount, settings, update, notes, discussion, tools}) {
    const wide = useWideReader();
    if (!panel) return null;
    const Surface = wide && panel !== "menu" ? Drawer : BottomSheet;
    return <Surface key={panel} title={titles[panel]} close={close} side={panel === "toc" ? "start" : "end"}
        className={panel === "discussion" ? "passage-drawer" : ""}>
        {panel === "menu" && <ReaderMenu open={open} {...tools}/>}
        {panel === "settings" && <ReaderSettings settings={settings} update={update}/>}
        {panel === "toc" && <div className="reader-toc">
            <div className="toc-heading"><span>{book.title}</span><span>{chapterCount} 节</span></div>
            <ReadingContents bookId={book.id} items={toc} activePath={activePath} onNavigate={close}/>
        </div>}
        {panel === "notes" && <NotesPanel {...notes}/>}
        {panel === "discussion" && discussion && <PassageDiscussion {...discussion} key={discussion.selection.start}/>}
    </Surface>;
}
