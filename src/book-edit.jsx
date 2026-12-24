import {useId, useState} from "react";
import {api} from "./api";
import {Choices} from "./controls";
import {useForm} from "./overlays";
import {useApp} from "./ui";

const visibilityOptions = [
    {value: "private", label: "私密", description: "仅你和通过私密分享获准的读者可以阅读。"},
    {value: "public", label: "公开", description: "书籍出现在发现页，访客也可以在线阅读。"},
];

export function BookEditForm({book, update}) {
    const {closeModal, toast} = useApp();
    const visibilityLabel = useId();
    const [fields, setFields] = useState({title: book.title, author: book.author, visibility: book.visibility});
    const changes = Object.fromEntries(Object.entries(fields)
        .map(([key, value]) => [key, value.trim()])
        .filter(([key, value]) => value !== book[key]));
    const {busy, error, submit} = useForm(async () => {
        const result = await api(`/api/books/${book.id}/`, {method: "PATCH", data: changes});
        update(result.book);
        closeModal();
        toast("书籍信息已保存");
    });
    return <form className="dialog-form book-privacy" onSubmit={submit}>
        <label>书名<input name="title" value={fields.title} maxLength={160} required disabled={busy}
            onChange={event => setFields({...fields, title: event.target.value})}/></label>
        <label>作者<input name="author" value={fields.author} maxLength={120} placeholder="佚名" disabled={busy}
            onChange={event => setFields({...fields, author: event.target.value})}/></label>
        {book.diary && <p className="muted">书名、作者与可见范围适用于这本日记的所有版本，包括以后同步的版本。</p>}
        <fieldset>
            <legend className="book-privacy-label" id={visibilityLabel}>谁可以阅读</legend>
            <Choices className="book-visibility" labelledBy={visibilityLabel} options={visibilityOptions}
                value={fields.visibility} disabled={busy} onChange={visibility => setFields({...fields, visibility})}/>
        </fieldset>
        <p className="form-error" role="alert">{error}</p>
        <div className="dialog-actions"><button type="submit" className="button primary"
            disabled={busy || !fields.title.trim() || !Object.keys(changes).length}>保存</button></div>
    </form>;
}
