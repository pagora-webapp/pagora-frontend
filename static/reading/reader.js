import {api, app, bindNotes, bookCover, dialog, e, fail, icon, noteCard, openDialog,
    openNoteEditor, session, submitForm, toast, urlFor} from "./ui.js";

const preferenceKey = "pagora-reader-settings";
const defaults = {theme: "paper", size: 19, spacing: 1.95, showMarks: true};
const pendingProgress = new Map();

function preferences() {
    try {
        const stored = JSON.parse(localStorage.getItem(preferenceKey) || "{}");
        return {
            theme: ["paper", "plain", "night"].includes(stored.theme) ? stored.theme : defaults.theme,
            size: Math.min(28, Math.max(16, Number(stored.size) || defaults.size)),
            spacing: [1.65, 1.95, 2.25].includes(stored.spacing) ? stored.spacing : defaults.spacing,
            showMarks: stored.showMarks !== false,
        };
    } catch { return {...defaults}; }
}

function queryNumber(params, name, fallback) {
    const value = params.get(name);
    return value !== null && /^\d{1,10}$/.test(value) ? Number(value) : fallback;
}

function textWithMarks(text, rangeNotes, showMarks) {
    const letters = Array.from(text);
    const marks = rangeNotes.filter(note => (showMarks || note.own) && note.end > note.start);
    let offset = 0;
    return text.split(/(\n\n+)/).map((paragraph, index) => {
        const end = offset + Array.from(paragraph).length;
        if (index % 2) {
            offset = end;
            return `<span class="reader-separator">${e(paragraph)}</span>`;
        }
        const active = marks.filter(note => note.start < end && note.end > offset);
        const breaks = [...new Set([offset, end, ...active.flatMap(note =>
            [Math.max(offset, note.start), Math.min(end, note.end)])])].sort((a, b) => a - b);
        const start = offset;
        offset = end;
        let output = "";
        for (let step = 1; step < breaks.length; step++) {
            const from = breaks[step - 1], to = breaks[step];
            const word = e(letters.slice(from, to).join(""));
            const hits = active.filter(note => note.start <= from && note.end >= to);
            output += hits.length ? `<mark data-marks="${hits.map(note => note.id).join(",")}" class="${hits.some(note => note.own) ? "own-mark" : "shared-mark"}">${word}</mark>` : word;
        }
        return `<span class="reader-paragraph" data-offset="${start}">${output}</span>`;
    }).join("");
}

export async function mountReader(bookId, params, {go, current, askLogin}) {
    const path = `/api/books/${bookId}/`;
    const details = await api(path);
    let {book} = details;
    const chapters = details.chapters;
    if (!chapters.length) throw new Error("这本书还没有可读的章节。");
    const requested = queryNumber(params, "c", book.progress?.chapter ?? 0);
    const chapterNo = chapters.some(row => row.number === requested) ? requested : chapters[0].number;
    const chapter = await api(path + `chapters/${chapterNo}/`);
    if (!current()) return;
    const previous = chapters.find(row => row.number === chapterNo - 1);
    const next = chapters.find(row => row.number === chapterNo + 1);
    const settings = preferences();
    const focusNote = queryNumber(params, "note", null);
    const initialOffset = queryNumber(params, "at", book.progress?.chapter === chapterNo ? book.progress.offset : 0);
    const hadExplicitOffset = params.has("at");
    let rows = chapter.notes, ownRows, panelMode = "chapter", progressTimer;
    let lastOffset = initialOffset, savedOffset, scrollReady = false, selection = null, lastScroll = 0;
    const lifecycle = new AbortController();
    const {signal} = lifecycle;

    document.title = `${book.title} · 页间`;
    app.innerHTML = `<div class="reader" id="reader">
        <div class="reader-toolbar"><div class="reader-toolbar-inner">
            <a href="/shelf/" class="icon-button" aria-label="回到书架" data-nav>${icon("back")}</a>
            <span class="toolbar-title">${e(book.title)}</span><span class="toolbar-spacer"></span>
            <button type="button" class="icon-button" data-reader="toc" aria-label="目录">${icon("list")}</button>
            <button type="button" class="icon-button" data-reader="search" aria-label="搜索书内">${icon("search")}</button>
            <button type="button" class="icon-button" data-reader="bookmark" aria-label="添加书签">${icon("bookmark")}</button>
            <button type="button" class="icon-button" data-reader="settings" aria-label="阅读设置">${icon("settings")}</button>
            <button type="button" class="icon-button" data-reader="notes" aria-label="读者笔记">${icon("note")}</button>
            <button type="button" class="icon-button" data-reader="more" aria-label="书籍操作">${icon("more")}</button></div></div>
        <div class="reader-grid">
            <aside class="reader-toc"><div class="reader-book">${bookCover(book)}<div><h2>${e(book.title)}</h2><p>${e(book.author)}</p></div></div>
                <button class="button shelf-toggle" data-reader="shelf"></button>
                <div class="toc-heading"><h3>目录</h3><span>${chapters.length} 节</span></div>
                <nav aria-label="章节目录">${chapters.map(row => `<a ${row.number === chapterNo ? 'aria-current="location"' : ""}
                    href="${urlFor(bookId, row.number)}" data-nav>${e(row.title)}</a>`).join("")}</nav></aside>
            <article class="reading-paper"><header><p class="chapter-counter">${chapterNo + 1} <span>/</span> ${chapters.length}</p>
                <h1>${e(chapter.title)}</h1></header>
                <div class="chapter-text" id="chapter-text"></div>
                <nav class="chapter-nav" aria-label="翻页">
                ${previous ? `<a class="button" href="${urlFor(bookId, previous.number)}" data-nav>${icon("prev", 17)} 上一节</a>` : "<span></span>"}
                ${next ? `<a class="button primary" href="${urlFor(bookId, next.number)}" data-nav>下一节 ${icon("next", 17)}</a>` :
                '<button class="button primary" data-reader="finished">标记读完</button>'}</nav>
            </article>
            <aside class="reader-notes"><div class="reader-notes-heading"><h2>页边笔记</h2><button type="button" data-reader="notes" class="icon-button close-panel" aria-label="收起笔记">${icon("close", 18)}</button></div>
                <div class="note-tabs"><button type="button" data-tab="chapter">本章</button><button type="button" data-tab="own">我的</button><button type="button" data-tab="bookmarks">书签</button></div>
                <div class="reader-note-list"></div></aside>
        </div><div class="selection-toolbar" hidden>
            <button type="button" data-select="highlight">${icon("note", 17)} 划线</button>
            <button type="button" data-select="note">${icon("feed", 17)} 写想法</button></div></div>`;

    const root = app.querySelector("#reader"), content = root.querySelector("#chapter-text");
    const noteContainer = root.querySelector(".reader-note-list"), selectionBar = root.querySelector(".selection-toolbar");
    const toolbar = root.querySelector(".reader-toolbar");
    const mq = matchMedia("(min-width: 980px)");
    function setPanel(panel, open) {
        if (!mq.matches && open) {
            root.classList.remove(panel === "toc" ? "notes-open" : "toc-open");
        }
        root.classList.toggle(panel + "-open", open);
        for (const name of ["toc", "notes"]) {
            toolbar.querySelector(`[data-reader="${name}"]`)
                .setAttribute("aria-expanded", root.classList.contains(name + "-open"));
        }
        root.style.setProperty("--panel-top", `${toolbar.getBoundingClientRect().bottom + 6}px`);
    }
    function resetPanels() {
        setPanel("toc", mq.matches);
        setPanel("notes", mq.matches);
    }
    resetPanels();
    mq.addEventListener("change", resetPanels, {signal});
    function applySettings() {
        root.dataset.theme = settings.theme;
        root.style.setProperty("--reading-size", `${settings.size}px`);
        root.style.setProperty("--reading-spacing", settings.spacing);
        try { localStorage.setItem(preferenceKey, JSON.stringify(settings)); } catch { /* optional */ }
    }
    function refreshText() {
        content.innerHTML = textWithMarks(chapter.text, rows, settings.showMarks);
    }
    function updateButtons() {
        const shelf = root.querySelector(".shelf-toggle");
        shelf.innerHTML = `${icon(book.saved ? "check" : "plus", 17)} ${book.saved ? "已在书架" : "加入书架"}`;
        const done = root.querySelector('[data-reader="finished"]');
        if (done) done.textContent = book.progress?.finished ? "已读完" : "标记读完";
    }
    async function renderNotes() {
        root.querySelectorAll("[data-tab]").forEach(tab => {
            const active = tab.dataset.tab === panelMode;
            tab.classList.toggle("selected", active);
            tab.setAttribute("aria-pressed", active);
        });
        const mode = panelMode;
        if (mode !== "chapter" && session.user && !ownRows) {
            noteContainer.innerHTML = '<p class="panel-empty">正在读取笔记…</p>';
            ownRows = (await api(path + "notes/")).notes;
            if (mode !== panelMode || !current()) return;
        }
        const entries = mode === "chapter" ? rows.filter(note => note.kind !== "bookmark") :
            (ownRows || []).filter(note => mode === "bookmarks" ? note.kind === "bookmark" : note.kind !== "bookmark");
        noteContainer.innerHTML = entries.map(note => noteCard(note)).join("") || `<p class="panel-empty">${mode === "bookmarks" ?
            "点上方书签图标，记下现在的阅读位置。" : mode === "own" && !session.user ?
            "登录以后，你的笔记会在这里汇总。" : "选中一段正文，可以划线，也可以写下你的想法。"}</p>`;
        bindNotes(noteContainer, entries, updateNotes, askLogin);
    }

    async function updateNotes() {
        rows = (await api(path + `chapters/${chapterNo}/`)).notes;
        if (!current()) return;
        ownRows = undefined;
        refreshText();
        await renderNotes();
    }

    function geometryAt(position) {
        const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
        let remaining = position, node;
        while ((node = walker.nextNode())) {
            const letters = Array.from(node.textContent);
            if (remaining < letters.length) {
                const range = document.createRange();
                const from = letters.slice(0, remaining).join("").length;
                range.setStart(node, from);
                range.setEnd(node, from + letters[remaining].length);
                return range.getBoundingClientRect();
            }
            remaining -= letters.length;
        }
        return content.lastElementChild?.getBoundingClientRect();
    }

    function jump(position) {
        if (position > 0 || hadExplicitOffset) {
            const rect = geometryAt(position);
            if (rect) window.scrollTo(0, Math.max(0, window.scrollY + rect.top - 185));
        }
    }

    function offsetAtViewport() {
        const baseline = window.innerWidth < 650 ? 160 : 190;
        const rect = content.getBoundingClientRect();
        if (rect.top >= baseline) return 0;
        const y = Math.min(baseline, rect.bottom - 1);
        const x = rect.left + Math.min(14, rect.width / 4);
        const caret = document.caretPositionFromPoint?.(x, y);
        const range = caret ? null : document.caretRangeFromPoint?.(x, y);
        const node = caret?.offsetNode || range?.startContainer;
        const offset = caret?.offset ?? range?.startOffset;
        if (node && content.contains(node)) {
            const prefix = document.createRange();
            prefix.selectNodeContents(content);
            prefix.setEnd(node, offset);
            return Array.from(prefix.toString()).length;
        }
        const paragraphs = [...content.querySelectorAll(".reader-paragraph")];
        const paragraph = paragraphs.find(item => item.getBoundingClientRect().bottom > baseline);
        return Number((paragraph || paragraphs.at(-1))?.dataset.offset || 0);
    }

    function savePosition(options = {}) {
        if (!session.user || (!book.saved && options.finished === undefined)) return Promise.resolve();
        const offset = options.offset ?? lastOffset;
        const previousWrite = pendingProgress.get(bookId) || Promise.resolve();
        if (offset === savedOffset && options.finished === undefined) return previousWrite;
        savedOffset = offset;
        const data = {chapter: chapterNo, offset};
        if (options.finished !== undefined) data.finished = options.finished;
        const write = previousWrite.catch(() => {}).then(() =>
            api(path + "progress/", {method: "POST", keepalive: true, data})
                .catch(error => {
                    if (savedOffset === offset) savedOffset = undefined;
                    throw error;
                }));
        pendingProgress.set(bookId, write);
        const clear = () => { if (pendingProgress.get(bookId) === write) pendingProgress.delete(bookId); };
        write.then(clear, clear);
        return write;
    }

    function onScroll() {
        root.style.setProperty("--panel-top", `${toolbar.getBoundingClientRect().bottom + 6}px`);
        if (!scrollReady || window.scrollY === lastScroll) return;
        lastScroll = window.scrollY;
        lastOffset = offsetAtViewport();
        if (book.saved) {
            clearTimeout(progressTimer);
            progressTimer = setTimeout(() => savePosition().catch(fail), 650);
        }
    }

    function onSelection() {
        const selected = window.getSelection();
        if (!selected || selected.isCollapsed || !selected.rangeCount || selected.type !== "Range") {
            selectionBar.hidden = true;
            return;
        }
        const range = selected.getRangeAt(0);
        if (!content.contains(range.startContainer) || !content.contains(range.endContainer)) {
            selectionBar.hidden = true;
            return;
        }
        const prefix = document.createRange();
        prefix.selectNodeContents(content);
        prefix.setEnd(range.startContainer, range.startOffset);
        const start = Array.from(prefix.toString()).length;
        const quote = range.toString();
        if (!quote.trim()) return;
        selection = {start, end: start + Array.from(quote).length, quote};
        const coordinates = range.getBoundingClientRect();
        selectionBar.style.left = `${Math.max(95, Math.min(window.innerWidth - 95, coordinates.left + coordinates.width / 2))}px`;
        selectionBar.style.top = `${Math.max(90, coordinates.top - 12)}px`;
        selectionBar.hidden = false;
    }

    async function createNote(fields) {
        await api(path + "notes/", {method: "POST", data: {...fields, chapter: chapterNo}});
        await updateNotes();
    }

    function readingSettings() {
        openDialog("阅读设置", `<div class="dialog-form"><label>纸张
            <select name="theme"><option value="paper">米纸</option><option value="plain">白纸</option><option value="night">夜读</option></select></label>
            <label>字号 <output>${settings.size} px</output><input type="range" name="size" min="16" max="28" value="${settings.size}"></label>
            <label>行距<select name="spacing"><option value="1.65">紧凑</option><option value="1.95">舒展</option><option value="2.25">宽松</option></select></label>
            <label class="checkbox-label"><input type="checkbox" name="showMarks" ${settings.showMarks ? "checked" : ""}>显示书友划线</label></div>`);
        dialog.querySelector('[name="theme"]').value = settings.theme;
        dialog.querySelector('[name="spacing"]').value = settings.spacing;
        dialog.querySelector(".dialog-form").addEventListener("input", event => {
            const field = event.target;
            settings[field.name] = field.type === "checkbox" ? field.checked : field.name === "theme" ? field.value : Number(field.value);
            dialog.querySelector("output").textContent = `${settings.size} px`;
            applySettings();
            if (field.name === "showMarks") refreshText();
        });
    }

    function bookSearch() {
        openDialog("搜索书内", `<form class="dialog-form"><label class="search-field">${icon("search", 20)}
            <input name="query" type="search" placeholder="输入正文关键词" aria-label="正文关键词" maxlength="100" required autofocus></label>
            <button class="button primary">搜索</button><p class="form-error" role="alert"></p></form><div class="search-results"></div>`);
        submitForm(dialog.querySelector("form"), async form => {
            const {matches} = await api(path + "search/?" + new URLSearchParams({q: form.get("query")}));
            dialog.querySelector(".search-results").innerHTML = matches.length ? matches.map(match =>
                `<a class="search-result" href="${urlFor(bookId, match.chapter, match.start)}" data-nav><span><strong>${e(match.title)}</strong>
                <small>${e(match.snippet)}</small></span>${icon("arrow", 17)}</a>`).join("") : '<p class="muted">正文里没有找到。</p>';
        });
    }

    async function sharing() {
        const endpoint = path + "invite/";
        const {members} = await api(endpoint);
        openDialog("邀请共读", `<div class="dialog-form">
            <p class="muted">链接七天内有效。加入后，书友可以在线阅读并查看共读笔记。</p>
            <button class="button primary" data-share>生成邀请链接</button><div class="invite-link"></div>
            <div class="member-list"><h3>共读成员 · ${members.length}</h3>
            ${members.map(member => `<div><span>${e(member.name)}</span><button class="link-button" data-remove-member="${member.id}">移除</button></div>`).join("")}
            ${members.length ? "" : '<p class="muted">还没有其他成员。</p>'}</div>
            <button class="link-button" data-revoke>停用所有已生成的邀请链接</button></div>`);
        const share = dialog.querySelector("[data-share]");
        share.onclick = async () => {
            share.disabled = true;
            try {
                const data = await api(endpoint, {method: "POST"});
                const target = dialog.querySelector(".invite-link");
                target.innerHTML = '<input aria-label="邀请链接" readonly><button class="button">复制链接</button>';
                const input = target.querySelector("input");
                input.value = new URL(data.path, location.origin).href;
                input.select();
                target.querySelector("button").onclick = async () => {
                    try { await navigator.clipboard.writeText(input.value); toast("邀请链接已复制"); }
                    catch { input.select(); toast("链接已选中，可以手动复制"); }
                };
            } catch (error) { fail(error); }
            finally { share.disabled = false; }
        };
        dialog.querySelector("[data-revoke]").onclick = async () => {
            try { await api(endpoint, {method: "DELETE"}); toast("邀请链接已停用"); await sharing(); }
            catch (error) { fail(error); }
        };
        dialog.querySelectorAll("[data-remove-member]").forEach(button => {
            button.onclick = () => {
                const member = members.find(row => row.id === Number(button.dataset.removeMember));
                openDialog("移除共读成员？", `<p class="muted">${e(member.name)}的阅读权限将被收回。仍有效的邀请链接可用于重新加入。</p>
                    <div class="dialog-actions"><button class="button" data-cancel>返回邀请设置</button><button class="button danger" data-remove>移除</button></div>`);
                dialog.querySelector("[data-cancel]").onclick = () => sharing().catch(fail);
                dialog.querySelector("[data-remove]").onclick = async ({currentTarget}) => {
                    currentTarget.disabled = true;
                    try {
                        await api(path + `members/${member.id}/`, {method: "DELETE"});
                        await sharing();
                        toast("成员已移除");
                    } catch (error) { currentTarget.disabled = false; fail(error); }
                };
            };
        });
    }

    function bookActions() {
        openDialog(book.title, `<p class="muted">${e(book.author)}${book.description ? " · " + e(book.description) : ""}</p>
            <div class="dialog-actions"><button class="button" data-toggle-shelf>${book.saved ? "移出书架" : "加入书架"}</button>
            ${book.owned && !book.featured ? `<button class="button primary" data-share-book>${icon("users", 17)} 邀请共读</button>
            <a class="button" href="${path}source/">${icon("download", 17)} 下载原文件</a>` : ""}</div>`);
        dialog.querySelector("[data-share-book]")?.addEventListener("click", () => sharing().catch(fail));
        dialog.querySelector("[data-toggle-shelf]").onclick = () => {
            dialog.close();
            changeShelf().catch(fail);
        };
    }

    async function changeShelf() {
        if (!session.user) return askLogin();
        const remove = book.saved;
        clearTimeout(progressTimer);
        await pendingProgress.get(bookId)?.catch(() => {});
        const result = await api(path + "shelf/", {method: remove ? "DELETE" : "POST"});
        book = result.book;
        updateButtons();
        if (!remove) await savePosition({offset: offsetAtViewport()});
        toast(remove ? "已移出书架" : "已加入书架");
    }

    root.addEventListener("click", async event => {
        const target = event.target.closest("[data-reader], [data-tab], [data-select], [data-marks]");
        if (!target) return;
        try {
            if (target.dataset.tab) {
                panelMode = target.dataset.tab;
                await renderNotes();
            }
            if (target.dataset.marks && window.getSelection()?.isCollapsed) {
                setPanel("notes", true);
                panelMode = "chapter";
                await renderNotes();
                spotlight(Number(target.dataset.marks.split(",")[0]));
            }
            if (target.dataset.select && selection) {
                const position = selection;
                selectionBar.hidden = true;
                window.getSelection()?.removeAllRanges();
                if (!session.user) return askLogin();
                const kind = target.dataset.select;
                const clientId = crypto.randomUUID();
                if (kind === "highlight") {
                    await createNote({...position, kind, visibility: "private", clientId});
                    toast("已划线");
                } else {
                    openNoteEditor({...position, kind, visibility: "private"}, data => createNote({...position, kind, clientId, ...data}));
                }
            }
            const action = target.dataset.reader;
            if (action === "toc" || action === "notes") setPanel(action, !root.classList.contains(action + "-open"));
            if (action === "settings") readingSettings();
            if (action === "search") bookSearch();
            if (action === "more") bookActions();
            if (action === "shelf") {
                if (book.saved) toast("这本书已在书架，可从书籍操作中移除");
                else await changeShelf();
            }
            if (action === "bookmark") {
                if (!session.user) return askLogin();
                const position = offsetAtViewport();
                if (rows.some(note => note.own && note.kind === "bookmark" && note.start === position)) {
                    toast("这个位置已有书签");
                    return;
                }
                await createNote({kind: "bookmark", start: position, end: position, clientId: crypto.randomUUID()});
                toast("已添加书签");
            }
            if (action === "finished") {
                if (!session.user) return askLogin();
                const finished = !book.progress?.finished;
                await savePosition({finished, offset: finished ? Array.from(chapter.text).length : offsetAtViewport()});
                book.saved = true;
                book.progress = {finished};
                updateButtons();
                toast(finished ? "已标记读完" : "已恢复为在读");
            }
        } catch (error) { fail(error); }
    }, {signal});

    function spotlight(noteId) {
        const card = noteContainer.querySelector(`[data-note-id="${noteId}"]`);
        if (!card) return;
        noteContainer.querySelector(".spotlight")?.classList.remove("spotlight");
        card.classList.add("spotlight");
        noteContainer.scrollTop += card.getBoundingClientRect().top - noteContainer.getBoundingClientRect().top;
    }

    selectionBar.addEventListener("pointerdown", event => {
        if (event.pointerType === "mouse") event.preventDefault();
    }, {signal});
    document.addEventListener("selectionchange", onSelection, {signal});
    document.addEventListener("keydown", event => {
        if (dialog.open || event.altKey || event.ctrlKey || event.metaKey ||
            event.target.closest("input, textarea, select, button, a") || !window.getSelection()?.isCollapsed) return;
        const row = event.key === "ArrowRight" ? next : event.key === "ArrowLeft" ? previous : null;
        if (row) { event.preventDefault(); go(urlFor(bookId, row.number)); }
    }, {signal});
    window.addEventListener("scroll", onScroll, {passive: true, signal});
    const flush = () => {
        if (progressTimer) {
            clearTimeout(progressTimer);
            progressTimer = undefined;
            savePosition().catch(() => {});
        }
    };
    window.addEventListener("pagehide", flush, {signal});

    applySettings();
    updateButtons();
    refreshText();
    await renderNotes();
    window.scrollTo(0, 0);
    jump(initialOffset);
    lastScroll = window.scrollY;
    requestAnimationFrame(() => { if (current()) scrollReady = true; });
    if (focusNote !== null) {
        setPanel("notes", true);
        spotlight(focusNote);
    }
    if (book.saved && params.has("c") && !hadExplicitOffset && book.progress?.chapter !== chapterNo) {
        savePosition({offset: 0}).catch(fail);
    }
    return () => {
        flush();
        lifecycle.abort();
    };
}
