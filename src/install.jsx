import {useEffect, useState} from "react";
import {Icon, useApp} from "./ui";

const enabled = import.meta.env.MODE === "pages";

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
        if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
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

function InstallGuide() {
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

export function InstallNotice() {
    const {installation, openModal} = useApp();
    if (!installation.visible) return null;
    async function install() {
        if (!await installation.prompt()) openModal("安装页间", <InstallGuide/>);
    }
    return <div className="install-notice">
        <span>把页间加到主屏幕或桌面，随时打开书架。</span>
        <button className="button" onClick={install}><Icon name="download" size={17}/> 安装页间</button>
    </div>;
}
