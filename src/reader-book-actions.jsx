import {useEffect, useRef, useState} from "react";
import {api, urlFor} from "./api";
import {useForm} from "./overlays";
import {Icon, Link, message, useApp} from "./ui";

export function BookSearch({path, bookId}) {
    const [matches, setMatches] = useState(null);
    const {busy, error, submit} = useForm(async data => {
        const result = await api(path + "search/?" + new URLSearchParams({q: data.get("query")}));
        setMatches(result.matches);
    });
    return <>
        <form className="dialog-form" onSubmit={submit}>
            <label className="search-field"><Icon name="search"/><input name="query" type="search" placeholder="输入正文关键词"
                aria-label="正文关键词" maxLength={100} required autoFocus/></label>
            <button className="button primary" disabled={busy}>搜索</button><p className="form-error" role="alert">{error}</p>
        </form>
        {matches && <div className="search-results">{matches.length ? matches.map(match =>
            <Link className="search-result" href={urlFor(bookId, match.chapter, match.start)} key={`${match.chapter}:${match.start}`}>
                <span><strong>{match.title}</strong><small>{match.snippet}</small></span><Icon name="arrow" size={17}/></Link>) :
            <p className="muted">正文里没有找到。</p>}</div>}
    </>;
}

export function Sharing({path}) {
    const endpoint = path + "invite/";
    const {openModal, toast} = useApp();
    const [members, setMembers] = useState([]);
    const [invite, setInvite] = useState("");
    const [busy, setBusy] = useState(false);
    const input = useRef(null);
    useEffect(() => {
        const request = new AbortController();
        api(endpoint, {signal: request.signal}).then(data => setMembers(data.members)).catch(error => {
            if (error.name !== "AbortError") toast(message(error));
        });
        return () => request.abort();
    }, [endpoint, toast]);

    async function generate() {
        setBusy(true);
        try {
            const result = await api(endpoint, {method: "POST"});
            setInvite(new URL(result.path, location.origin).href);
        } catch (error) { toast(message(error)); }
        finally { setBusy(false); }
    }
    async function copy() {
        try { await navigator.clipboard.writeText(invite); toast("邀请链接已复制"); }
        catch { input.current.select(); toast("链接已选中，可以手动复制"); }
    }
    async function revoke() {
        setBusy(true);
        try { await api(endpoint, {method: "DELETE"}); setInvite(""); toast("邀请链接已停用"); }
        catch (error) { toast(message(error)); }
        finally { setBusy(false); }
    }
    function remove(member) {
        openModal("移除共读成员？", <RemoveMember path={path} member={member}/>);
    }
    return <div className="dialog-form">
        <p className="muted">链接七天内有效。加入后，书友可以在线阅读并查看共读笔记。</p>
        <button className="button primary" onClick={generate} disabled={busy}>生成邀请链接</button>
        {invite && <div className="invite-link"><input aria-label="邀请链接" ref={input} readOnly value={invite}/>
            <button className="button" onClick={copy}>复制链接</button></div>}
        <div className="member-list"><h3>共读成员 · {members.length}</h3>
            {members.length ? members.map(member => <div key={member.id}><span>{member.name}</span>
                <button className="link-button" onClick={() => remove(member)}>移除</button></div>) : <p className="muted">还没有其他成员。</p>}</div>
        <button className="link-button" onClick={revoke} disabled={busy}>停用所有已生成的邀请链接</button>
    </div>;
}

function RemoveMember({path, member}) {
    const {openModal, toast} = useApp();
    const [busy, setBusy] = useState(false);
    const back = () => openModal("邀请共读", <Sharing path={path}/>);
    async function remove() {
        setBusy(true);
        try {
            await api(path + `members/${member.id}/`, {method: "DELETE"});
            back();
            toast("成员已移除");
        } catch (error) { toast(message(error)); }
        finally { setBusy(false); }
    }
    return <>
        <p className="muted">{member.name}的阅读权限将被收回。仍有效的邀请链接可用于重新加入。</p>
        <div className="dialog-actions"><button className="button" onClick={back}>返回邀请设置</button>
            <button className="button danger" onClick={remove} disabled={busy}>移除</button></div>
    </>;
}
