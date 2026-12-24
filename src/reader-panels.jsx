import {useEffect, useId, useRef, useState} from "react";
import {bookURL} from "./api";
import {Choices, Slider, Toggle} from "./controls";
import {NoteCard} from "./overlays";
import {PassageDiscussion} from "./reader-discussion";
import {twoPageQuery} from "./reader-spread";
import {ReadingContents} from "./reader-toc";
import {useResource} from "./resource";
import {BottomSheet, Drawer} from "./surfaces";
import {Icon, message, useApp} from "./ui";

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

const sleepOptions = [{value: 0, label: "关闭"}, ...[15, 30, 45, 60].map(minutes => ({value: minutes, label: minutes + " 分钟"}))];

function ReaderMenu({book, open, close, search, bookmark, shareBook, toggleShelf, toggleFinished, shelfDisabled, listening}) {
    const {session, alerts, openAccount, navigate} = useApp();
    const [sleepOpen, showSleep] = useState(false);
    const sleepId = useId();
    const items = [
        ...(book.diary ? [["book", "切换日记版本 · 第 " + book.version + " 版", () => navigate(bookURL(book.id) + "?versions=1")]] : []),
        ["search", "搜索书内", search], ["note", session.user ? "笔记与书签" : "本节笔记", () => open("notes")],
        ["bell", <span>评论消息 {alerts.total > 0 && <span className="unread-count">{alerts.total}</span>}</span>,
            session.user && (() => { close(); openAccount("alerts"); })],
        ["bookmark", "添加书签", bookmark], ["share", "分享书籍", shareBook],
        ["shelf", book.saved ? "移出书架" : "加入书架", toggleShelf, shelfDisabled],
        ...(toggleFinished ? [["check", book.progress?.finished ? "移回在读" : "标记读完", toggleFinished, shelfDisabled]] : []),
    ];
    return <div className="reader-actions">{items.filter(([, , action]) => action).map(([icon, label, action, disabled]) =>
        <button key={icon} type="button" onClick={action} disabled={disabled}>
            <Icon name={icon} size={19}/>{label}<Icon name="next" size={15}/>
        </button>)}
        {listening && <>
            <button type="button" aria-expanded={sleepOpen} aria-controls={sleepOpen ? sleepId : undefined}
                onClick={() => showSleep(!sleepOpen)}>
                <Icon name="headphones" size={19}/>
                <span>定时停止{listening.sleep > 0 && <small>{listening.sleep} 分钟</small>}</span>
                <Icon name={sleepOpen ? "down" : "next"} size={15}/>
            </button>
            {sleepOpen && <div id={sleepId}>
                <Choices className="reader-sleep-options" label="定时停止" value={listening.sleep} options={sleepOptions}
                    onChange={minutes => { listening.chooseSleep(minutes); showSleep(false); }}/>
            </div>}
            <button type="button" onClick={listening.stop}><Icon name="close" size={19}/>停止听书</button>
        </>}
    </div>;
}

const lineSpacings = [{value: 1.65, label: "紧凑"}, {value: 1.95, label: "舒展"}, {value: 2.25, label: "宽松"}];

function ReaderSettings({settings, update}) {
    const spacingLabel = useId();
    const change = (key, value) => update({...settings, [key]: value});
    return <div className="reader-setting-list">
        <fieldset><legend>纸张</legend><div className="reader-paper-options">
            {[["system", "跟随外观"], ["paper", "米纸"], ["night", "夜读"]].map(([theme, label]) =>
                <button type="button" key={theme} data-paper={theme} aria-pressed={settings.theme === theme}
                    onClick={() => change("theme", theme)}>{label}</button>)}
        </div></fieldset>
        <div>
            <div className="reader-size-label"><span>字号</span><span>{settings.size} px</span></div>
            <Slider label="字号" min={16} max={28} value={settings.size} valueText={`${settings.size} 像素`}
                onChange={value => change("size", value)}/>
        </div>
        <fieldset><legend id={spacingLabel}>行距</legend>
            <Choices className="reader-spacing" labelledBy={spacingLabel} options={lineSpacings}
                value={settings.spacing} onChange={value => change("spacing", value)}/>
        </fieldset>
        <div className="reader-setting-switches">
            <Toggle label="显示书友划线" checked={settings.showMarks} onChange={value => change("showMarks", value)}/>
            <Toggle label="中文直角引号 『』「」" checked={settings.cornerQuotes} onChange={value => change("cornerQuotes", value)}/>
        </div>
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
        if (!session.user) return "本节还没有公开笔记。";
        return "选中一段正文，即可划线或写下想法。";
    }

    return <div className="reader-notes">
        {session.user && <div className="note-tabs">{[["chapter", "本节"], ["own", "我的"], ["bookmarks", "书签"]].map(([id, label]) =>
            <button type="button" key={id} className={tab === id ? "selected" : ""} aria-pressed={tab === id}
                onClick={() => setTab(id)}>{label}</button>)}</div>}
        <div className="reader-note-list" ref={list}>
            {tab === "bookmarks" && <button type="button" className="button reader-add-bookmark" onClick={bookmark}>
                <Icon name="bookmark" size={17}/> 标记这一页</button>}
            {entries.length ? entries.map(entry => <NoteCard note={entry} refresh={refresh}
                spotlight={entry.id === spotlight && entry.chapter === chapter} key={entry.id}/>) :
                <p className="panel-empty">{empty()}</p>}
        </div>
    </div>;
}

function PageJump({folio, jump, openContents}) {
    const [input, setInput] = useState("");
    const [error, setError] = useState("");
    const total = folio.total;
    function submit(event) {
        event.preventDefault();
        const value = input.trim().normalize("NFKC");
        if (!/^\d+$/.test(value) || !jump(Number(value))) setError(`请输入 1 到 ${total} 之间的页码。`);
    }
    return <div className="reader-jump">
        {total === null ? <p role="status">正在计算全书页码。也可以先在目录中选择章节。</p> :
            <form className="dialog-form" onSubmit={submit}>
                <label>页码<input type="text" inputMode="numeric" autoComplete="off" placeholder={String(folio.first ?? 1)}
                    value={input} maxLength={10} aria-describedby="jump-page-range" aria-invalid={Boolean(error)}
                    onChange={event => { setInput(event.target.value); setError(""); }}/></label>
                <p className={error ? "form-error" : "muted"} id="jump-page-range">{error || `全书 ${total} 页`}</p>
                <button type="submit" className="button primary" disabled={!input.trim()}>跳转 <Icon name="arrow" size={16}/></button>
            </form>}
        <button type="button" className="text-link" onClick={openContents}><Icon name="list" size={16}/> 打开目录</button>
    </div>;
}

const titles = {menu: "阅读操作", toc: "目录", notes: "笔记与书签", settings: "阅读设置", discussion: "句子点评", jump: "跳转页码"};

export function ReaderPanels({panel, open, close, book, toc, activePath, chapterCount, settings, update, notes, discussion, tools, folio, jump}) {
    const wide = useWideReader();
    const {session} = useApp();
    if (!panel) return null;
    const Surface = wide && panel !== "menu" && panel !== "jump" ? Drawer : BottomSheet;
    return <Surface key={panel} title={panel === "notes" && !session.user ? "本节笔记" : titles[panel]} close={close} side={panel === "toc" ? "start" : "end"}
        className={panel === "discussion" ? "passage-drawer" : ""}>
        {panel === "menu" && <ReaderMenu book={book} open={open} close={close} {...tools}/>}
        {panel === "settings" && <ReaderSettings settings={settings} update={update}/>}
        {panel === "jump" && <PageJump folio={folio} jump={jump} openContents={() => open("toc")}/>}
        {panel === "toc" && <div className="reader-toc">
            <div className="toc-heading"><span>{book.title}</span><span>{chapterCount} 节</span></div>
            <ReadingContents bookId={book.id} items={toc} activePath={activePath} onNavigate={close}/>
        </div>}
        {panel === "notes" && <NotesPanel {...notes}/>}
        {panel === "discussion" && discussion && <PassageDiscussion {...discussion} key={discussion.selection.start}/>}
    </Surface>;
}
