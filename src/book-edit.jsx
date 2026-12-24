import {useId, useState} from "react";
import {api} from "./api";
import {Choices} from "./controls";
import {useForm} from "./overlays";
import {forgetBooks} from "./offline-books";
import {Icon, useApp} from "./ui";

const visibilityOptions = [
    {value: "private", label: "私密", description: "仅你和通过私密分享获准的读者可以阅读。"},
    {value: "public", label: "公开", description: "书籍出现在发现页，访客也可以在线阅读。"},
];

function DeleteUpload({book, cancel, onDeleted}) {
    const {session, closeModal, toast} = useApp();
    const {busy, error, submit} = useForm(async () => {
        const result = await api("/api/books/" + book.id + "/", {
            method: "DELETE", data: book.diary ? {latest: book.latest} : undefined,
        });
        closeModal();
        const cleared = await forgetBooks(session.user.id, result.deleted);
        onDeleted();
        toast(!cleared ? "已删除，但本机缓存未完全清理" : book.diary ? "已删除日记及所有版本" : "已删除上传的书籍");
    });
    return <form className="dialog-form delete-upload" onSubmit={submit}>
        <strong>确定永久删除《{book.title}》吗？</strong>
        <p>{book.diary ? "将删除页间保存的全部 " + book.latest + " 个版本，不影响一滴中的原文。" : "将删除上传的原文件和正文。"}
            所有读者的相关划线、笔记、点评和进度将一并删除，分享链接立即失效。</p>
        <p className="muted">此操作无法撤销，也无法收回其他设备已下载的副本。</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
            <button className="button" type="button" onClick={cancel} disabled={busy}>取消</button>
            <button className="button danger" type="submit" disabled={busy}>{busy ? "正在删除…" : "确认删除"}</button>
        </div>
    </form>;
}

export function BookEditForm({book, update, onDeleted}) {
    const [confirm, setConfirm] = useState(false);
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
    if (confirm) return <DeleteUpload book={book} cancel={() => setConfirm(false)} onDeleted={onDeleted}/>;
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
        <div className="dialog-actions">
            <button type="button" className="text-link delete-trigger" disabled={busy} onClick={() => setConfirm(true)}>
                <Icon name="trash" size={16}/>{book.diary ? "删除日记" : "删除书籍"}</button>
            <button type="submit" className="button primary"
            disabled={busy || !fields.title.trim() || !Object.keys(changes).length}>保存</button></div>
    </form>;
}
