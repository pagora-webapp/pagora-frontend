import {api, app, authPrompt, avatar, bindNotes, bookCover, dialog, e, fail, icon, noteCard,
    openDialog, session, submitForm, toast, urlFor} from "./ui.js";
import {mountReader} from "./reader.js";

const nav = [
    ["/", "explore", "发现"], ["/shelf/", "shelf", "书架"], ["/feed/", "feed", "读者笔记"],
];
const topbar = document.querySelector("#topbar");
const authMessages = {
    unconfigured: "Frienden 登录尚未配置。", failed: "授权未完成，请重新登录。", provider: "暂时无法连接 Frienden，请稍后再试。",
};
let disposeReader, navigation = 0;
let library = {featured: [], shelf: [], catalog: []};

function header(path) {
    topbar.innerHTML = `<div class="top-inner"><a href="/" data-nav class="brand" aria-label="页间首页">
        <span class="brand-mark">${icon("brand", 22)}</span><span class="brand-name">Pagora<span class="brand-divider"></span><span>页间</span></span></a>
        <nav aria-label="主导航">${nav.map(([url, glyph, label]) =>
            `<a href="${url}" data-nav ${path === url ? 'aria-current="page"' : ""}>${icon(glyph, 18)}<span>${label}</span></a>`).join("")}</nav>
        <div class="top-actions"><button type="button" class="icon-button search-top" data-header="search" aria-label="搜索书籍">${icon("search", 22)}</button>
        <button type="button" class="button primary import-button" data-header="import">${icon("upload", 17)}<span>导入书籍</span></button>
        <button type="button" class="account icon-button" data-header="account" aria-label="${session.user ? "我的账户" : "登录"}">${avatar(session.user)}</button></div></div>`;
}

function discover() {
    const hero = library.featured[0];
    const shelf = library.shelf.find(book => book.progress && !book.progress.finished &&
        (book.progress.chapter > 0 || book.progress.offset > 0));
    const books = library.featured.slice(1);
    app.innerHTML = `<div class="page">
        <section class="hero-grid" aria-label="发现书籍">
            <div class="hero">
                <div class="hero-copy">
                    <p class="hero-kicker"><span></span> 共读图书馆</p>
                    <h1>在字里行间，<br>与思想相遇。</h1>
                    <p class="hero-en" lang="en">Meet between the lines.</p>
                    ${shelf ? `<a class="button primary" href="${urlFor(shelf.id)}" data-nav>继续阅读 ${icon("arrow", 18)}</a>` :
                    hero ? `<a class="button primary" href="${urlFor(hero.id)}" data-nav>翻开第一本书 ${icon("arrow", 18)}</a>` :
                    '<button class="button primary" data-import>导入一本书</button>'}
                </div>
                ${hero ? `<a href="${urlFor(hero.id)}" class="hero-art" data-nav aria-label="阅读${e(hero.title)}"><span class="hero-halo"></span><span class="hero-fold"></span><span class="hero-rings"></span>${bookCover(hero, "hero-cover")}</a>` : ""}
            </div>
            <aside class="editor-note" id="editor-note" aria-label="页间笔记"></aside>
        </section>
        <section class="book-section"><div class="section-head"><div><h2>页间选读</h2><p>从一篇短读开始，看看这一页留下了什么。</p></div>
        <a class="text-link" href="/shelf/" data-nav>我的书架 ${icon("arrow", 17)}</a></div>
        ${tiles(books.length ? books : library.featured)}</section>
        ${library.shelf.length ? `<section class="book-section shelf-preview"><div class="section-head"><h2>接着读</h2>
        <a class="text-link" href="/shelf/" data-nav>全部书籍 ${icon("arrow", 17)}</a></div>${tiles(library.shelf.slice(0, 4))}</section>` : ""}
        <footer>Pagora · 页间</footer></div>`;
    api("/api/feed/").then(({notes}) => {
        const panel = document.querySelector("#editor-note");
        if (!panel) return;
        const note = notes.find(item => item.user.name === "页间编辑部") || notes[0];
        panel.innerHTML = note ? `<div class="editor-label">${icon("quote", 25)}<span>页间摘记</span></div>
            <blockquote>“${e(note.quote || note.body)}”</blockquote>
            <p>《${e(note.book.title)}》 <span>·</span> ${e(note.user.name)}</p>
            <a href="${urlFor(note.book.id, note.chapter, note.start, note.id)}" data-nav class="text-link">读这一段 ${icon("arrow", 17)}</a>` :
            `<div class="editor-label">${icon("quote", 25)}<span>读者笔记</span></div><p>翻开一本书，选中一段文字，记下你的想法。</p><a href="/feed/" data-nav class="text-link">读者笔记 ${icon("arrow", 17)}</a>`;
    }).catch(() => {
        const panel = document.querySelector("#editor-note");
        if (panel) panel.innerHTML = '<p>暂时无法加载摘记。</p>';
    });
}

function tiles(books) {
    if (!books.length) return "";
    return `<div class="books-grid">${books.map(book => `<a class="book-tile" href="${urlFor(book.id)}" data-nav>
        <div class="cover-stage cover-stage-${e(book.cover)}">${bookCover(book)}${book.progress?.finished ? '<span class="read-tag">已读完</span>' : ""}</div>
        <h3>${e(book.title)}</h3><p>${e(book.author)}${book.format !== "sample" ? " · " + e(book.format.toUpperCase()) : ""}</p>
        ${book.progress && !book.progress.finished ? `<span class="tile-progress">第 ${book.progress.chapter + 1} / ${book.chapterCount} 节</span>` : ""}</a>`).join("")}</div>`;
}

function shelfPage() {
    app.innerHTML = `<div class="page narrow-top"><div class="section-head page-heading"><div><h1>我的书架</h1><p>在读、读完，以及想留到下次的书。</p></div>
        <button class="button primary" data-import>${icon("upload", 18)} 导入书籍</button></div>
        <div class="filters" aria-label="书架筛选"><button class="filter selected" data-shelf="all">全部</button>
        <button class="filter" data-shelf="reading">在读</button><button class="filter" data-shelf="finished">已读完</button><button class="filter" data-shelf="upload">本地导入</button></div><div id="shelf-books"></div></div>`;
    const target = app.querySelector("#shelf-books");
    const render = scope => {
        const predicates = {all: () => true, reading: book => !book.progress?.finished,
            finished: book => book.progress?.finished, upload: book => book.owned};
        const books = library.shelf.filter(predicates[scope]);
        target.innerHTML = books.length ? tiles(books) : `<div class="empty-state">${icon("shelf", 38)}
            <h2>${session.user ? "这里还没有书" : "登录即可使用你的书架"}</h2>
            <p>${session.user ? "把喜欢的书加入书架，或导入你已有的电子书。" : "在线保存阅读进度、划线和想法。"}</p>
            ${session.user ? '<a href="/" data-nav class="button">去发现书籍</a>' : '<button class="button primary" data-login>登录页间</button>'}</div>`;
    };
    app.querySelectorAll("[data-shelf]").forEach(button => button.addEventListener("click", () => {
        app.querySelector(".filter.selected").classList.remove("selected");
        button.classList.add("selected");
        render(button.dataset.shelf);
    }));
    render("all");
}

async function feedPage(id, scope = "all") {
    app.innerHTML = `<div class="page narrow-top"><div class="section-head page-heading"><div><h1>读者笔记</h1>
        <p>从书里的同一句话，读到不同的想法。</p></div></div>
        <div class="filters" aria-label="读者笔记筛选"><button class="filter" data-feed="all">全部笔记</button>
        <button class="filter" data-feed="following">关注的人</button></div><div class="feed-layout"><div id="feed-notes"></div>
        <aside class="feed-aside">${icon("quote", 27)}<h2>共读从一句话开始</h2><p>在书里选中一段文字。将想法设为共读可见，能读这本书的人就能看到。</p>
        <a href="/" data-nav class="text-link">去翻一本书 ${icon("arrow", 17)}</a></aside></div></div>`;
    const container = app.querySelector("#feed-notes");
    let rows = [], cursor = null, requestCount = 0;
    const load = async (append = false) => {
        const loadId = ++requestCount;
        const result = await api(`/api/feed/?scope=${scope}${append && cursor ? "&before=" + cursor : ""}`);
        if (navigation !== id || loadId !== requestCount) return;
        rows = append ? [...rows, ...result.notes] : result.notes;
        cursor = result.more;
        container.innerHTML = rows.length ? rows.map(note => noteCard(note, {feed: true})).join("") : '<div class="empty-state"><h2>暂时没有笔记</h2><p>遇到喜欢的想法时，可以关注它的作者。</p></div>';
        if (cursor) {
            container.insertAdjacentHTML("beforeend", '<button class="button" data-load-more>加载更多</button>');
            container.querySelector("[data-load-more]").addEventListener("click", event => {
                const button = event.currentTarget;
                button.disabled = true;
                load(true).catch(error => { button.disabled = false; fail(error); });
            });
        }
        bindNotes(container, rows, () => load(), () => authPrompt(() => feedPage(id, scope)));
        bindScope();
    };
    function bindScope() {
        app.querySelectorAll("[data-feed]").forEach(button => {
            const selected = button.dataset.feed === scope;
            button.classList.toggle("selected", selected);
            button.setAttribute("aria-pressed", selected);
            button.onclick = () => {
                const nextScope = button.dataset.feed;
                if (nextScope === scope) return;
                if (nextScope === "following" && !session.user) {
                    authPrompt(() => { header("/feed/"); return feedPage(id, nextScope); });
                    return;
                }
                scope = nextScope;
                bindScope();
                load().catch(fail);
            };
        });
    }
    bindScope();
    container.innerHTML = '<p class="muted">正在打开读者笔记…</p>';
    await load();
}

function importDialog() {
    if (!session.user) {
        authPrompt(() => { header(location.pathname); importDialog(); });
        return;
    }
    openDialog("导入电子书", `<form class="dialog-form" enctype="multipart/form-data">
        <label class="file-picker">${icon("upload", 28)}<span>选择电子书</span><small>EPUB、TXT 或 PDF · 最大 25 MB</small>
        <input type="file" name="file" accept=".epub,.txt,.pdf" required></label>
        <div class="form-row"><label>书名<input name="title" maxlength="160" placeholder="自动识别或使用文件名"></label>
        <label>作者<input name="author" maxlength="120" placeholder="选填"></label></div>
        <p class="muted">导入后仅你可读。你可以从阅读器邀请书友。PDF 将提取可选文字。</p>
        <p class="form-error" role="alert"></p><div class="dialog-actions"><button class="button primary" type="submit">导入并阅读</button></div></form>`);
    const form = dialog.querySelector("form");
    form.file.addEventListener("change", () => {
        form.querySelector(".file-picker span").textContent = form.file.files[0]?.name || "选择电子书";
    });
    submitForm(form, async data => {
        const {book, duplicate} = await api("/api/books/upload/", {method: "POST", data});
        dialog.close();
        await go(urlFor(book.id));
        toast(duplicate ? "这本书已在书架中" : "已加入书架");
    });
}

function searchDialog() {
    openDialog("搜索书籍", `<label class="search-field">${icon("search", 20)}<input type="search" placeholder="输入书名或作者" aria-label="书名或作者" autofocus></label><div class="search-results"></div>`);
    const input = dialog.querySelector("input");
    const books = [...library.catalog, ...library.featured];
    const render = () => {
        const query = input.value.trim().toLowerCase();
        const results = books.filter(book => `${book.title} ${book.author}`.toLowerCase().includes(query));
        dialog.querySelector(".search-results").innerHTML = results.length ? results.map(book =>
            `<a class="search-result" href="${urlFor(book.id)}" data-nav>${icon("book", 19)}<span><strong>${e(book.title)}</strong><small>${e(book.author)}</small></span>${icon("arrow", 17)}</a>`).join("") :
            '<p class="muted">没有匹配的书籍。</p>';
    };
    render();
    input.addEventListener("input", render);
}

function accountDialog() {
    if (!session.user) {
        authPrompt(() => go(location.pathname + location.search, {replace: true}));
        return;
    }
    openDialog("我的账户", `<div class="account-info">${avatar(session.user, "large")}
        <div><strong>${e(session.user.name)}</strong><p class="muted">${session.user.demo ? "本地体验账户" : "已通过 Frienden 登录"}</p></div></div>
        <div class="dialog-actions"><button class="button" data-signout>退出登录</button></div>`);
    dialog.querySelector("[data-signout]").onclick = async () => {
        try {
            await api("/api/session/logout/", {method: "POST"});
            session.user = null;
            dialog.close();
            await go("/");
            toast("已退出登录");
        } catch (error) { fail(error); }
    };
}

async function joinPage(code) {
    const endpoint = `/api/join/${code}/`;
    const {title, author} = await api(endpoint);
    app.innerHTML = `<div class="page join-page"><div class="empty-state">${icon("users", 38)}<h1>一起读《${e(title)}》</h1>
        <p>${author ? e(author) + " · " : ""}加入共读，书友可以在同一段原文下交流。</p>
        <button class="button primary" data-join>${session.user ? "加入共读" : "登录并加入"}</button></div></div>`;
    app.querySelector("[data-join]").onclick = async event => {
        if (!session.user) { authPrompt(() => joinPage(code), code); return; }
        const button = event.currentTarget;
        button.disabled = true;
        try {
            const {book} = await api(endpoint, {method: "POST"});
            await go(urlFor(book));
            toast("已加入共读");
        } catch (error) { button.disabled = false; fail(error); }
    };
}

export async function go(href, {replace = false, historyEvent = false} = {}) {
    const url = new URL(href, location.origin);
    const id = ++navigation;
    if (!historyEvent && url.href !== location.href) history[replace ? "replaceState" : "pushState"]({}, "", url);
    disposeReader?.();
    disposeReader = undefined;
    if (dialog.open) dialog.close();
    document.body.classList.toggle("reading-mode", url.pathname.startsWith("/read/"));
    header(url.pathname);
    app.setAttribute("aria-busy", "true");
    try {
        const parts = url.pathname.split("/").filter(Boolean);
        if (parts[0] === "read") {
            const mounted = await mountReader(parts[1], url.searchParams, {
                go, current: () => navigation === id, askLogin: () => authPrompt(() => go(location.href)),
            });
            if (navigation === id) disposeReader = mounted;
        } else {
            window.scrollTo(0, 0);
            document.title = "Pagora · 页间";
            if (parts[0] === "join") await joinPage(parts[1]);
            else if (parts[0] === "feed") await feedPage(id);
            else {
                library = await api("/api/library/");
                if (id !== navigation) return;
                if (parts[0] === "shelf") shelfPage();
                else discover();
            }
        }
    } catch (error) {
        if (id === navigation) app.innerHTML = `<div class="page"><div class="empty-state"><h1>这一页暂时打不开</h1>
            <p>${e(error.message)}</p><a href="/" data-nav class="button">返回发现</a></div></div>`;
    } finally {
        if (id === navigation) app.removeAttribute("aria-busy");
    }
}

document.addEventListener("click", event => {
    if (event.target.closest("[data-import]")) importDialog();
    if (event.target.closest("[data-login]")) authPrompt(() => go(location.href));
    const anchor = event.target.closest("a[data-nav]");
    if (anchor && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        go(anchor.href);
    }
});
topbar.addEventListener("click", async event => {
    const action = event.target.closest("[data-header]")?.dataset.header;
    if (action === "import") importDialog();
    if (action === "account") accountDialog();
    if (action === "search") {
        try { library = await api("/api/library/"); searchDialog(); }
        catch (error) { fail(error); }
    }
});
window.addEventListener("popstate", () => go(location.href, {historyEvent: true}));

try {
    Object.assign(session, await api("/api/session/"));
    const url = new URL(location.href);
    const message = authMessages[url.searchParams.get("auth")];
    if (message) {
        url.searchParams.delete("auth");
        history.replaceState({}, "", url);
        toast(message);
    }
    await go(location.href, {historyEvent: true});
} catch (error) {
    app.removeAttribute("aria-busy");
    app.textContent = error.message;
}
