export const app = document.querySelector("#app");
export const dialog = document.querySelector("#dialog");
export const session = {user: null, demo: false, frienden: false};

export function e(value) {
    return String(value ?? "").replace(/[&<>"']/g, char =>
        ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char]);
}

const glyphs = {
    brand: '<path d="M12 6c-2.6-2.2-5.6-2.6-9-1.4V19c3.4-1.2 6.4-.8 9 1.4 2.6-2.2 5.6-2.6 9-1.4V4.6c-3.4-1.2-6.4-.8-9 1.4v14.4"/><path d="M7 8.5v6m10-6v6"/>',
    explore: '<circle cx="12" cy="12" r="9"/><path d="m15.8 8.2-2.2 5.4-5.4 2.2 2.2-5.4z"/>',
    shelf: '<path d="M3 20h18M5 18V5h4v13m3 0V5h3v13m2-12 3 11"/>',
    feed: '<path d="M21 11.5a8.3 8.3 0 0 1-8.7 8A9 9 0 0 1 9 19l-5 1 1.3-4.1A7.6 7.6 0 0 1 4 11.5a8.5 8.5 0 0 1 17 0Z"/><path d="M8 11.5h8"/>',
    search: '<circle cx="10.8" cy="10.8" r="5.8"/><path d="m15 15 5 5"/>',
    upload: '<path d="M12 16V4m-4 4 4-4 4 4M5 14v5h14v-5"/>',
    arrow: '<path d="M4 12h15m-5-5 5 5-5 5"/>',
    back: '<path d="M20 12H5m5-5-5 5 5 5"/>',
    next: '<path d="m9 5 7 7-7 7"/>',
    prev: '<path d="m15 5-7 7 7 7"/>',
    bookmark: '<path d="M6 4h12v17l-6-4-6 4z"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h1m-1 6h1m-1 6h1"/>',
    settings: '<path d="m3 17 5-12 5 12M5 13h6m4 4v-5a2.5 2.5 0 1 1 5 0v5m0-2.5h-3a1.5 1.5 0 0 0 0 3h3"/>',
    heart: '<path d="M20.8 8.8c0 4.5-8.8 9.9-8.8 9.9s-8.8-5.4-8.8-9.9a4.7 4.7 0 0 1 8.8-2.3 4.7 4.7 0 0 1 8.8 2.3Z"/>',
    note: '<path d="M11 5H5v14h14v-6m-8 1 1-4 6-6 3 3-6 6z"/>',
    quote: '<path d="M10 6c-5 1-6 4-6 9h6v-5H6m14-4c-5 1-6 4-6 9h6v-5h-4"/>',
    user: '<circle cx="12" cy="8" r="3"/><path d="M5 20v-2c0-4 14-4 14 0v2"/>',
    users: '<circle cx="8.5" cy="8" r="3"/><path d="M2 19v-2c0-4 13-4 13 0v2m1-14a3 3 0 0 1 0 6m2 3c3 .5 4 1.5 4 3v2"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m4 12 5 5 11-11"/>',
    lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    more: '<path d="M5 12h.1m6.9 0h.1m6.9 0h.1" stroke-width="3"/>',
    download: '<path d="M12 4v12m-4-4 4 4 4-4M5 17v3h14v-3"/>',
    book: '<path d="M6 3h13v18H6a3 3 0 0 1 0-6h13M3 18V6a3 3 0 0 1 3-3m2 4h7"/>',
};

export function icon(name, size = 20) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name] || ""}</svg>`;
}

function csrf() {
    return decodeURIComponent(document.cookie.match(/(?:^|; )pagora_csrf=([^;]+)/)?.[1] ?? "");
}

export async function api(path, {method = "GET", data, keepalive = false, signal} = {}) {
    const headers = {Accept: "application/json"};
    if (method !== "GET") headers["X-CSRFToken"] = csrf();
    const isJSON = data !== undefined && !(data instanceof FormData);
    if (isJSON) headers["Content-Type"] = "application/json";
    const response = await fetch(path, {
        method, headers, body: isJSON ? JSON.stringify(data) : data, keepalive, signal,
    });
    let result;
    try {
        result = await response.json();
    } catch {
        throw new Error("服务暂时不可用，请稍后再试。");
    }
    if (!response.ok) {
        const error = new Error(result.error || "暂时无法完成，请稍后重试。");
        error.status = response.status;
        throw error;
    }
    return result;
}

let toastTimer;
export function toast(message) {
    const target = document.querySelector("#toast");
    target.textContent = message;
    target.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => target.classList.remove("visible"), 3000);
}

export function openDialog(title, content) {
    dialog.innerHTML = `<div class="dialog-top"><h2 id="dialog-title">${e(title)}</h2><button type="button" class="icon-button" data-dismiss aria-label="关闭">${icon("close")}</button></div>${content}`;
    if (!dialog.open) dialog.showModal();
}

export function fail(error) {
    toast(error.message || "无法连接，请重试。");
}

export function authPrompt(afterLogin, invite) {
    const href = invite ? `/auth/frienden/join/${e(invite)}/` : "/auth/frienden/";
    openDialog("登录页间", `<p class="muted">使用 Frienden 登录后，可以同步书架和笔记，也可以加入共读。</p>
        <div class="dialog-actions"><a class="button primary" href="${href}">使用 Frienden 登录 ${icon("arrow", 17)}</a>
        ${session.demo ? '<button class="button" data-demo>本地体验</button>' : ""}</div>`);
    dialog.querySelector("[data-demo]")?.addEventListener("click", async event => {
        event.currentTarget.disabled = true;
        try {
            session.user = (await api("/api/session/demo/", {method: "POST"})).user;
            dialog.close();
            await afterLogin?.();
        } catch (error) {
            fail(error);
            dialog.querySelector("[data-demo]")?.removeAttribute("disabled");
        }
    });
}

export function avatar(user, size = "") {
    if (!user) return icon("user", 19);
    return `<span class="avatar ${size}" aria-hidden="true">${user.avatar ? `<img src="${e(user.avatar)}" referrerpolicy="no-referrer" alt="">` : e(Array.from(user.name)[0] || "页")}</span>`;
}

export function urlFor(book, chapter, start, noteId) {
    const params = new URLSearchParams();
    if (chapter !== undefined) params.set("c", chapter);
    if (start !== undefined) params.set("at", start);
    if (noteId !== undefined) params.set("note", noteId);
    return `/read/${book}/${params.size ? "?" + params : ""}`;
}

export function bookCover(book, extra = "") {
    const theme = ["ink", "sage", "ochre", "blue", "rose"].includes(book.cover) ? book.cover : "sage";
    return `<span class="book-cover cover-${theme} ${extra}" aria-hidden="true"><span class="cover-frame"></span><span class="cover-ornament"></span>
        <span class="cover-title">${e(book.title)}</span><span class="cover-author">${e(book.author)}</span></span>`;
}

export function noteCard(note, {feed = false} = {}) {
    const label = {bookmark: "书签", highlight: "划线", note: "想法"}[note.kind];
    const jump = urlFor(note.book.id, note.chapter, note.start, note.id);
    return `<article class="note-card" data-note-id="${note.id}">
        <div class="note-by">${avatar(note.user)}<div><strong>${e(note.user.name)}</strong><small>${feed ? e(note.book.title) : e(note.chapterTitle)} · ${label}</small></div>
        ${!note.own && feed ? `<button class="link-button note-follow" data-note-action="follow">${note.followed ? "已关注" : "关注"}</button>` : ""}
        ${note.own ? `<span class="note-scope">${note.visibility === "private" ? icon("lock", 14) + " 私密" : "共读"}</span>` : ""}</div>
        ${note.quote ? `<blockquote><a href="${jump}" data-nav>${e(note.quote)}</a></blockquote>` : `<a href="${jump}" data-nav class="link-button">定位书签 ${icon("arrow", 14)}</a>`}
        ${note.body ? `<p>${e(note.body)}</p>` : ""}
        <div class="note-actions">
        ${note.visibility === "shared" ? `<button class="icon-button ${note.liked ? "liked" : ""}" data-note-action="like" aria-label="${note.liked ? "取消喜欢" : "喜欢"}" aria-pressed="${note.liked}">${icon("heart", 17)} ${note.likes}</button>
        <button class="icon-button" data-note-action="comments" aria-label="评论">${icon("feed", 17)} ${note.replies}</button>` : ""}
        ${note.own ? `${note.kind !== "bookmark" ? '<button class="link-button" data-note-action="edit">编辑</button>' : ""}<button class="link-button" data-note-action="delete">删除</button>` : ""}
        </div></article>`;
}

export function bindNotes(container, noteList, refresh, askLogin) {
    container.onclick = async event => {
        const button = event.target.closest("[data-note-action]");
        if (!button) return;
        const note = noteList.find(item => item.id === Number(button.closest("[data-note-id]").dataset.noteId));
        if (!note) return;
        const action = button.dataset.noteAction;
        const endpoint = `/api/notes/${note.id}/`;
        if (!session.user && action !== "comments") {
            askLogin();
            return;
        }
        button.disabled = true;
        try {
            if (action === "like") {
                await api(endpoint + "reaction/", {method: note.liked ? "DELETE" : "POST"});
                await refresh();
            } else if (action === "follow") {
                await api(`/api/readers/${note.user.id}/follow/`, {method: note.followed ? "DELETE" : "POST"});
                await refresh();
            } else if (action === "comments") {
                await openComments(endpoint, refresh);
            } else if (action === "edit") {
                openNoteEditor(note, async data => {
                    await api(endpoint, {method: "PATCH", data});
                    await refresh();
                });
            } else if (action === "delete") {
                openDialog("删除这条笔记？", `<p class="muted">这条${note.kind === "bookmark" ? "书签" : "笔记"}及其评论将从页间移除。</p>
                    <div class="dialog-actions"><button class="button" data-dismiss>取消</button><button class="button danger" data-confirm>删除</button></div>`);
                dialog.querySelector("[data-confirm]").addEventListener("click", async ({currentTarget}) => {
                    currentTarget.disabled = true;
                    try {
                        await api(endpoint, {method: "DELETE"});
                        dialog.close();
                        await refresh();
                        toast("已删除");
                    } catch (error) {
                        fail(error);
                        currentTarget.disabled = false;
                    }
                });
            }
        } catch (error) {
            fail(error);
        } finally {
            button.disabled = false;
        }
    };
}

export function openNoteEditor(note, save) {
    openDialog(note.kind === "highlight" ? "设置划线" : "写下想法", `<form class="dialog-form" data-note-form>
        <blockquote>${e(note.quote)}</blockquote>
        ${note.kind === "note" ? `<label>我的想法<textarea name="body" maxlength="3000" rows="5" placeholder="读到这里，你想到了什么？" required>${e(note.body)}</textarea></label>` : ""}
        <label>可见范围<select name="visibility"><option value="private">仅自己</option><option value="shared" ${note.visibility === "shared" ? "selected" : ""}>共读可见</option></select></label>
        <p class="form-error" role="alert"></p><div class="dialog-actions"><button class="button primary" type="submit">保存</button></div></form>`);
    submitForm(dialog.querySelector("form"), async data => {
        await save({body: data.get("body") ?? "", visibility: data.get("visibility")});
        dialog.close();
        toast("已保存");
    });
}

async function openComments(endpoint, refresh) {
    const url = endpoint + "comments/";
    const render = rows => rows.length ? rows.map(row => `<div class="comment">${avatar(row.user)}<div><strong>${e(row.user.name)}</strong><p>${e(row.body)}</p></div></div>`).join("") : '<p class="muted">还没有回应。</p>';
    const {comments} = await api(url);
    openDialog("笔记回应", `<div class="comments">${render(comments)}</div>
        ${session.user ? `<form class="dialog-form"><label>写回应<textarea name="body" rows="3" required maxlength="1000"></textarea></label>
        <p class="form-error" role="alert"></p><button class="button primary">发送回应</button></form>` : '<p class="muted">登录后可以回复。</p>'}`);
    const form = dialog.querySelector("form");
    if (form) submitForm(form, async data => {
        const update = await api(url, {method: "POST", data: {body: data.get("body")}});
        dialog.querySelector(".comments").innerHTML = render(update.comments);
        form.reset();
        await refresh();
    });
}

export function submitForm(form, action) {
    form.addEventListener("submit", async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"], button:not([type])');
        const errorNode = form.querySelector(".form-error");
        const data = new FormData(form);
        if (button) button.disabled = true;
        if (errorNode) errorNode.textContent = "";
        try {
            await action(data);
        } catch (error) {
            if (errorNode) errorNode.textContent = error.message;
            else fail(error);
        } finally {
            if (button) button.disabled = false;
        }
    });
}

dialog.addEventListener("click", event => {
    if (event.target.closest("[data-dismiss]") || event.target === dialog) dialog.close();
});
