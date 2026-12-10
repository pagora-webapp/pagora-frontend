import {useEffect, useState} from "react";
import {api} from "./api";
import {NoteCard} from "./overlays";
import {Icon, message, useApp} from "./ui";

const actions = [["copy", "copy", "复制"], ["highlight", "note", "划线"], ["note", "feed", "写想法"],
    ["share", "share", "分享书摘"]];

export function PassageDiscussion({path, chapter, selection, revision, refresh, select, offline}) {
    const {session} = useApp();
    const [result, setResult] = useState(null);
    const [error, setError] = useState("");
    const [moreError, setMoreError] = useState("");
    const [busy, setBusy] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const {start, end, quote} = selection;
    const endpoint = `${path}chapters/${chapter}/discussion/?start=${start}&end=${end}`;

    useEffect(() => {
        if (offline) return;
        const request = new AbortController();
        setError("");
        api(endpoint, {signal: request.signal}).then(data => {
            if (!request.signal.aborted) setResult(data);
        }).catch(failure => {
            if (!request.signal.aborted) setError(message(failure));
        });
        return () => request.abort();
    }, [endpoint, revision, attempt, offline]);

    async function more() {
        setBusy(true);
        setMoreError("");
        try {
            const data = await api(`${endpoint}&before=${result.more}`);
            setResult(previous => {
                if (previous.more !== result.more) return previous;
                return {...data, notes: [...previous.notes, ...data.notes]};
            });
        } catch (failure) { setMoreError(message(failure)); }
        finally { setBusy(false); }
    }

    function update(change) {
        if (!change?.id) return;
        setResult(previous => previous && {...previous, notes: previous.notes.flatMap(note => {
            if (note.id !== change.id) return [note];
            return change.deleted ? [] : [{...note, ...change}];
        })});
        refresh({keepDiscussion: true}).catch(() => {});
    }

    return <div className="discussion-scroll">
        <div className="discussion-passage">
            <Icon name="quote" size={26}/>
            <blockquote>{quote}</blockquote>
            {result?.highlights > 0 && <p className="discussion-highlight-count">{result.highlights} 人划线</p>}
            <div className="discussion-actions" aria-label="书摘操作">
                {(session.user ? actions : actions.slice(0, 1)).map(([kind, icon, label]) =>
                    <button key={kind} onClick={() => select(selection, kind)}><Icon name={icon} size={19}/>{label}</button>)}
            </div>
        </div>
        <section className="discussion-list" aria-label="这句话的点评">
            <h3>读者点评</h3>
            {offline ? <p className="panel-empty">联网后可以查看这句话的点评。</p> : error ?
                <div className="discussion-empty"><p role="alert">{error}</p>
                    <button className="text-link" onClick={() => setAttempt(value => value + 1)}>重试</button></div> :
                !result ? <p className="panel-empty" role="status">正在读取点评…</p> :
                result.notes.length ? result.notes.map(note => <NoteCard note={note} refresh={update} discussion key={note.id}/>) :
                <p className="panel-empty">{session.user ? "还没有点评。你可以写下读到这句话时的想法。" : "还没有点评。"}</p>}
            {result?.more && <button className="button discussion-more" onClick={more} disabled={busy}>
                {busy ? "正在读取…" : "更多点评"}</button>}
            {moreError && <p className="form-error" role="alert">{moreError}</p>}
        </section>
    </div>;
}
