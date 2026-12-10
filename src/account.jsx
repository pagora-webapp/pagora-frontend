import {useState} from "react";
import {api} from "./api";
import {AuthDialog, ImportForm} from "./overlays";
import {InstallGuide} from "./install";
import {rememberSession} from "./offline-books";
import {clearReadingPositions} from "./reader-progress";
import {useResource} from "./resource";
import {Drawer} from "./surfaces";
import {Avatar, Icon, Link, message, useApp} from "./ui";

const statusLabels = {
    connected: "已连接", expired: "需要重新连接", permission: "等待好友权限开通", unavailable: "暂时无法同步",
};

function FriendenSettings() {
    const {toast} = useApp();
    const [revision, setRevision] = useState(0);
    const [working, setWorking] = useState(false);
    const [shared, setShared] = useState(null);
    const {data, error} = useResource(`/api/frienden/spaces/?r=${revision}`);
    const reload = () => setRevision(value => value + 1);

    async function changeSpace(method, identity) {
        setWorking(true);
        try {
            const result = await api("/api/frienden/spaces/", {method, data: {identity}});
            if (method === "POST") window.location.assign(result.url);
            else reload();
        } catch (failure) {
            toast(message(failure));
        } finally {
            setWorking(false);
        }
    }

    async function shareReading(enabled) {
        setWorking(true);
        try {
            const result = await api("/api/friends/sharing/", {method: "PATCH", data: {shareReading: enabled}});
            setShared(result.shareReading);
        } catch (failure) {
            toast(message(failure));
        } finally {
            setWorking(false);
        }
    }

    return <section className="account-section" aria-label="Frienden 空间">
        {error ? <p className="muted">暂时无法读取空间。 <button className="link-button" onClick={reload}>重试</button></p> :
            !data ? <p className="muted" role="status">正在读取空间…</p> : <>
                {data.spaces.length ? <ul className="friend-spaces">{data.spaces.map(space => <li key={space.id}>
                    <div><strong>{space.space}</strong><p className="muted">{space.nickname} · {statusLabels[space.status]}</p></div>
                    <div className="friend-space-actions">
                        {space.status === "unavailable" && <button className="text-link" disabled={working} onClick={reload}>重试</button>}
                        {space.status === "expired" && data.available && <button className="text-link" disabled={working}
                            onClick={() => changeSpace("POST", space.id)}>重新连接</button>}
                        {data.spaces.length > 1 && <button className="text-link" disabled={working}
                            onClick={() => changeSpace("DELETE", space.id)} aria-label={`移除 ${space.space} 空间`}>移除</button>}
                    </div>
                </li>)}</ul> : <p className="muted">绑定使用同一已验证手机号的空间，可以找到也在用页间的好友。</p>}
                {data.available && <button className="button" disabled={working} onClick={() => changeSpace("POST")}>
                    <Icon name="plus" size={17}/> 绑定空间</button>}
                {data.available && <label className="friend-sharing">
                    <input type="checkbox" checked={shared ?? data.shareReading} disabled={working}
                        onChange={event => shareReading(event.target.checked)}/>
                    <span><strong>向好友共享阅读动态</strong><small>好友可以看到公开书籍的动态，以及双方都拥有的同版本书籍的同读进度。</small></span>
                </label>}
            </>}
    </section>;
}

function AppearanceSettings() {
    const {appearance} = useApp();
    return <fieldset className="account-section account-appearance">
        <legend><Icon name="moon" size={19}/> 外观</legend>
        <div className="account-options">{[["system", "跟随系统"], ["light", "浅色"], ["dark", "夜间"]].map(([value, label]) =>
            <label key={value}><input type="radio" name="appearance" value={value} checked={appearance.color === value}
                onChange={() => appearance.change(value)}/><span>{label}</span></label>)}</div>
    </fieldset>;
}

export function AccountDrawer({section}) {
    const {session, setSession, navigate, toast, installation, closeAccount, openAccount} = useApp();
    const [busy, setBusy] = useState(false);

    async function signOut() {
        setBusy(true);
        try {
            await api("/api/session/logout/", {method: "POST"});
            clearReadingPositions(session.user.id);
            await rememberSession({...session, user: null});
            setSession(previous => ({...previous, user: null}));
            navigate("/");
            toast("已退出登录");
        } catch (error) { toast(message(error)); }
        finally { setBusy(false); }
    }

    const titles = {main: "我的账户", frienden: "好友与空间", import: "导入电子书", install: "安装页间"};
    const restricted = section === "frienden" && (!session.frienden || !session.user || session.user.demo) ||
        section === "import" && (!session.user || session.offline);
    const active = restricted ? "main" : section;
    async function install() {
        if (!await installation.prompt()) openAccount("install");
    }

    const back = <button type="button" className="text-link account-back" onClick={() => openAccount()}>
        <Icon name="back" size={17}/> 返回账户</button>;
    return <Drawer title={titles[active] || titles.main} open={Boolean(section)} close={closeAccount} className="account-drawer">
        <div className="account-scroll" key={active}>
            {active === "frienden" ? <>{back}<FriendenSettings/></> :
                active === "import" ? <>{back}<ImportForm/></> :
                active === "install" ? <>{back}<InstallGuide/></> : <div className="account-body">
                {session.user ? <>
                    <div className="account-info"><Avatar user={session.user} size="large"/><div><strong>{session.user.name}</strong>
                        <p className="muted">{session.user.demo ? "本地体验账户" : "已通过 Frienden 登录"}</p></div></div>
                    <div className="account-section account-actions">
                        <button type="button" disabled={session.offline} onClick={() => openAccount("import")}>
                            <Icon name="upload"/><span>导入电子书</span><Icon name="next" size={17}/></button>
                        <Link href="/shelf/?view=uploads">
                            <Icon name="shelf"/><span>我的上传</span><Icon name="next" size={17}/></Link>
                        {session.frienden && !session.user.demo && <button disabled={session.offline} onClick={() => openAccount("frienden")}>
                            <Icon name="users"/> <span>好友与空间</span><Icon name="next" size={17}/></button>}
                    </div>
                </> : <AuthDialog afterLogin={() => openAccount()}/>}
                <AppearanceSettings/>
                {installation.visible && <button type="button" className="text-link account-install" onClick={install}>
                    <Icon name="download" size={17}/> 安装页间</button>}
                {session.user && <button className="text-link account-signout" onClick={signOut} disabled={busy || session.offline}>退出登录</button>}
            </div>}
        </div>
    </Drawer>;
}
