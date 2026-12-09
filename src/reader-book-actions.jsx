import {useState} from "react";
import {api, urlFor} from "./api";
import {useForm} from "./overlays";
import {Icon, Link} from "./ui";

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
