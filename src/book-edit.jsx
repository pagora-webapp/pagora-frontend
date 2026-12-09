import {useState} from "react";
import {api} from "./api";
import {useForm} from "./overlays";
import {useApp} from "./ui";

export function BookEditForm({book, update}) {
    const {closeModal, toast} = useApp();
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
        <fieldset>
            <legend className="book-privacy-label">谁可以阅读</legend>
            {[['private', '私密', '仅你可以在线阅读。'], ['public', '公开', '书籍出现在发现页，访客也可以在线阅读。']].map(([id, label, detail]) =>
                <label key={id}><input type="radio" name="visibility" value={id} checked={fields.visibility === id}
                    disabled={busy} onChange={() => setFields({...fields, visibility: id})}/><span>{label}<small>{detail}</small></span></label>)}
        </fieldset>
        <p className="form-error" role="alert">{error}</p>
        <div className="dialog-actions"><button type="submit" className="button primary"
            disabled={busy || !fields.title.trim() || !Object.keys(changes).length}>保存</button></div>
    </form>;
}
