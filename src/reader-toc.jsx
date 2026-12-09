import {useEffect, useRef, useState} from "react";
import {urlFor} from "./api";
import {Link} from "./ui";

export function locateEntry(items, chapter, offset, parents = []) {
    let best = null;
    for (const [index, item] of items.entries()) {
        const path = [...parents, index];
        const at = item.offset ?? 0;
        const current = item.chapter === chapter && at <= offset ? {item, path, at} : null;
        const nested = locateEntry(item.children, chapter, offset, path);
        for (const candidate of [current, nested]) {
            if (candidate && (!best || candidate.at >= best.at)) best = candidate;
        }
    }
    return best;
}

export function ReadingContents({bookId, items, activePath, onNavigate}) {
    const [toggled, setToggled] = useState({});
    const container = useRef(null);
    const activeKey = activePath.join(".");
    useEffect(() => {
        const frame = requestAnimationFrame(() => {
            const root = container.current;
            const row = root.querySelector('[aria-current="location"]');
            if (!row) return;
            const view = root.getBoundingClientRect();
            const target = row.getBoundingClientRect();
            if (target.top < view.top || target.bottom > view.bottom) root.scrollTop += target.top - view.top - view.height / 3;
        });
        return () => cancelAnimationFrame(frame);
    }, [activeKey]);

    function branch(entries, parent = []) {
        return <ol className="toc-list">{entries.map((item, index) => {
            const path = [...parent, index];
            const key = path.join(".");
            const group = item.children.length > 0;
            const active = key === activeKey;
            const containsActive = activeKey.startsWith(key + ".");
            const open = toggled[key] ?? (active || containsActive);
            return <li key={key} className={group ? "toc-group" : "toc-item"}>
                <div className={`toc-row${containsActive ? " toc-context" : ""}`}>
                    {group ? <button type="button" className="toc-disclosure"
                        aria-label={`${open ? "收起" : "展开"}${item.title}`} aria-expanded={open}
                        onClick={() => setToggled(state => ({...state, [key]: !open}))}>
                        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                            <path d="m6 4 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5"/>
                        </svg>
                    </button> : <span className="toc-spacer" aria-hidden="true"/>}
                    <Link href={urlFor(bookId, item.chapter, item.offset || undefined)} onClick={onNavigate}
                        aria-current={active ? "location" : undefined}>{item.title}</Link>
                </div>
                {group && open && branch(item.children, path)}
            </li>;
        })}</ol>;
    }

    return <nav aria-label="章节目录" ref={container}>{branch(items)}</nav>;
}
