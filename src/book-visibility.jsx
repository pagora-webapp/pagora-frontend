import {useState} from "react";
import {api} from "./api";
import {useForm} from "./overlays";
import {useApp} from "./ui";

export function BookVisibilityForm({book, update}) {
    const {closeModal, toast} = useApp();
    const [visibility, setVisibility] = useState(book.visibility);
    const {busy, error, submit} = useForm(async () => {
        const result = await api(`/api/books/${book.id}/`, {method: "PATCH", data: {visibility}});
        update(result.book);
        closeModal();
        toast(visibility === "public" ? "已设为公开" : "已设为私密");
    });
    return <form className="dialog-form book-privacy" onSubmit={submit}>
        <p className="book-privacy-title">{book.title}</p>
        <fieldset>
            <legend className="book-privacy-label">谁可以阅读</legend>
            {[['private', '私密', '仅你可以在线阅读。'], ['public', '公开', '书籍出现在发现页，访客也可以在线阅读。']].map(([id, label, detail]) =>
                <label key={id}><input type="radio" name="visibility" value={id} checked={visibility === id}
                    disabled={busy} onChange={() => setVisibility(id)}/><span>{label}<small>{detail}</small></span></label>)}
        </fieldset>
        <p className="form-error" role="alert">{error}</p>
        <div className="dialog-actions"><button type="submit" className="button primary" disabled={busy || visibility === book.visibility}>保存</button></div>
    </form>;
}
