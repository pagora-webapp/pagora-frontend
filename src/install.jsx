import {useEffect, useRef, useState} from "react";
import {Icon} from "./ui";

const enabled = import.meta.env.MODE === "pages";
const dismissKey = "pagora-install-dismissed-until";
const week = 7 * 24 * 60 * 60 * 1000;

function mobileDevice() {
    return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
        || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

function isStandalone() {
    return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

export function useInstallation() {
    const [promptEvent, setPromptEvent] = useState(null);
    const [installed, setInstalled] = useState(isStandalone);

    useEffect(() => {
        if (!enabled) return;
        function capture(event) {
            event.preventDefault();
            setPromptEvent(event);
        }
        function installedApp() {
            setPromptEvent(null);
            setInstalled(true);
        }
        const displayMode = matchMedia("(display-mode: standalone)");
        const updateDisplayMode = () => setInstalled(isStandalone());
        window.addEventListener("beforeinstallprompt", capture);
        window.addEventListener("appinstalled", installedApp);
        displayMode.addEventListener("change", updateDisplayMode);
        return () => {
            window.removeEventListener("beforeinstallprompt", capture);
            window.removeEventListener("appinstalled", installedApp);
            displayMode.removeEventListener("change", updateDisplayMode);
        };
    }, []);

    async function prompt() {
        if (!promptEvent) return false;
        setPromptEvent(null);
        try {
            await promptEvent.prompt();
            const choice = await promptEvent.userChoice;
            if (choice.outcome === "accepted") setInstalled(true);
            return true;
        } catch {
            return false;
        }
    }

    return {visible: enabled && !installed, prompt};
}

export function InstallPrompt({visible, engaged, install}) {
    const [dismissed, setDismissed] = useState(() => {
        try { return Number(localStorage.getItem(dismissKey)) > Date.now(); }
        catch { return false; }
    });
    const [ready, setReady] = useState(false);
    useEffect(() => {
        if (!visible || dismissed || ready || engaged) return;
        const timer = setTimeout(() => setReady(true), 14000);
        return () => clearTimeout(timer);
    }, [visible, dismissed, ready, engaged]);

    function dismiss() {
        setDismissed(true);
        try { localStorage.setItem(dismissKey, String(Date.now() + week)); }
        catch { /* This visit still remembers the dismissal. */ }
    }

    if (!visible || dismissed || (!ready && !engaged)) return null;
    return <aside className="install-prompt" aria-label="安装页间提示">
        <div>
            <strong>把页间添加到{mobileDevice() ? "主屏幕" : "桌面"}</strong>
            <p>独立窗口打开，随时接着读。</p>
        </div>
        <button type="button" className="button install-prompt-action" onClick={install}>安装</button>
        <button type="button" className="icon-button" aria-label="关闭安装提示" onClick={dismiss}>
            <Icon name="close" size={17}/>
        </button>
    </aside>;
}

export function UpdateNotice() {
    const [candidate, setCandidate] = useState(null);
    const [dismissed, setDismissed] = useState(null);
    const [state, setState] = useState("");
    const timeout = useRef();
    const applying = useRef(false);

    useEffect(() => {
        if (!enabled || !("serviceWorker" in navigator)) return;
        const workers = navigator.serviceWorker;
        const lifecycle = new AbortController();
        const {signal} = lifecycle;
        let controller = workers.controller;
        let registration;

        function check() {
            if (document.visibilityState === "visible" && navigator.onLine) registration?.update().catch(() => {});
        }

        function watchInstalling() {
            const installing = registration.installing;
            if (!installing || !(registration.active || controller)) return;
            function installed() {
                if (installing.state === "installed") setCandidate(installing);
            }
            installing.addEventListener("statechange", installed, {signal});
            installed();
        }

        workers.addEventListener("controllerchange", () => {
            const next = workers.controller;
            if (applying.current && next) {
                clearTimeout(timeout.current);
                location.reload();
            } else if (controller && next) {
                setCandidate(next);
            }
            controller = next;
        }, {signal});
        workers.register("/sw.js", {updateViaCache: "none"}).then(value => {
            if (signal.aborted) return;
            registration = value;
            if (registration.waiting && (registration.active || controller)) setCandidate(registration.waiting);
            registration.addEventListener("updatefound", watchInstalling, {signal});
            watchInstalling();
            check();
        }).catch(() => {});
        window.addEventListener("online", check, {signal});
        document.addEventListener("visibilitychange", check, {signal});
        const interval = setInterval(check, 60000);
        return () => {
            lifecycle.abort();
            clearInterval(interval);
            clearTimeout(timeout.current);
        };
    }, []);

    function update() {
        if (applying.current || !candidate) return;
        if (candidate.state === "activated") {
            location.reload();
            return;
        }
        applying.current = true;
        setState("working");
        function retry() {
            applying.current = false;
            setState("retry");
        }
        try {
            candidate.postMessage({type: "PAGORA_ACTIVATE_UPDATE"});
            timeout.current = setTimeout(retry, 8000);
        } catch {
            retry();
        }
    }

    if (!candidate || candidate === dismissed) return null;
    return <aside className="update-notice" aria-label="页间更新">
        <Icon name="refresh" size={21}/>
        <span role="status">{state === "working" ? "正在更新页间…" : state === "retry" ? "更新暂未完成" : "新版页间已就绪"}</span>
        <button className="update-later" disabled={state === "working"} onClick={() => setDismissed(candidate)}>稍后</button>
        <button className="update-now" disabled={state === "working"} onClick={update}>
            {state === "retry" ? "重试更新" : "立即更新"}</button>
    </aside>;
}

export function InstallGuide() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
        || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const android = /Android/i.test(navigator.userAgent);
    const macSafari = /Macintosh/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent)
        && !/Chrome|Chromium|Edg/.test(navigator.userAgent);
    const steps = ios ? [
        "在 Safari 打开页间，从「分享」菜单选择「添加到主屏幕」。",
        "如看到「作为网页 App 打开」，开启后点「添加」。",
    ] : android ? [
        "打开浏览器的 ⋮ 菜单，选择「安装应用」或「添加到主屏幕」。",
        "确认后，从主屏幕打开页间。",
    ] : macSafari ? [
        "在 Safari 菜单栏选择「文件」→「添加到程序坞」，然后点「添加」。",
    ] : [
        "在 Chrome 或 Edge 中，点击地址栏的安装图标，或从浏览器菜单选择安装此网站。",
        "确认后，从应用列表打开页间。",
    ];
    return <ol className="install-steps">{steps.map(step => <li key={step}>{step}</li>)}</ol>;
}
