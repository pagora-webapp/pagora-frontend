import {useId, useState} from "react";
import {api} from "./api";
import {Choices, Toggle} from "./controls";
import {AuthDialog, ImportForm} from "./overlays";
import {InstallGuide} from "./install";
import {rememberSession} from "./offline-books";
import {clearReadingPositions} from "./reader-progress";
import {clearDeviceSession} from "./reading-session";
import {useResource} from "./resource";
import {Drawer} from "./surfaces";
import {Avatar, Icon, Link, message, useApp} from "./ui";

const statusLabels = {
    connected: "好友已同步", rebind: "需要重新绑定", expired: "需要重新连接", permission: "好友权限待开通", unavailable: "暂时无法同步",
};

function SpaceIcon({name, url}) {
    const [failed, setFailed] = useState(null);
    return <span className="friend-space-icon" aria-hidden="true">{url && url !== failed ?
        <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setFailed(url)}/> :
        name ? Array.from(name)[0] : <Icon name="globe" size={22}/>}</span>;
}

function FriendenSettings() {
    const {setSession, toast} = useApp();
    const [revision, setRevision] = useState(0);
    const [working, setWorking] = useState(false);
    const [saving, setSaving] = useState(false);
    const [shared, setShared] = useState(null);
    const [removing, setRemoving] = useState(null);
    const {data, error} = useResource(`/api/frienden/spaces/?r=${revision}`);
    const reload = () => setRevision(value => value + 1);

    async function changeSpace(method, identity) {
        setWorking(true);
        try {
            const result = await api("/api/frienden/spaces/", {method, data: {identity}});
            if (method === "POST") window.location.assign(result.url);
            else {
                if (typeof result.rebindRequired === "boolean") {
                    setSession(current => ({...current, friendenRebindRequired: result.rebindRequired}));
                }
                setRemoving(null);
                reload();
                toast("空间已解除绑定");
            }
        } catch (failure) {
            toast(message(failure));
        } finally {
            setWorking(false);
        }
    }

    async function shareReading(enabled) {
        const previous = shared;
        setShared(enabled);
        setSaving(true);
        try {
            const result = await api("/api/friends/sharing/", {method: "PATCH", data: {shareReading: enabled}});
            setShared(result.shareReading);
        } catch (failure) {
            setShared(previous);
            toast(message(failure));
        } finally {
            setSaving(false);
        }
    }

    return <div className="frienden-settings">
        <section className="friend-space-section" aria-label="Frienden 空间">
            <div className="friend-space-heading"><h3>已绑定空间</h3>
                {data?.available && <button type="button" className="button" disabled={working}
                    onClick={() => changeSpace("POST")}><Icon name="plus" size={17}/> 绑定空间</button>}
            </div>
            {error ? <p className="muted" role="status">暂时无法读取空间。 <button className="link-button" onClick={reload}>重试</button></p> :
                !data ? <p className="muted" role="status">正在读取空间…</p> :
                data.spaces.length ? <ul className="friend-spaces">{data.spaces.map(space => {
                    const name = space.name || space.space;
                    const confirm = removing === space.id;
                    return <li key={space.id}>
                        <div className="friend-space-row">
                            <SpaceIcon name={space.name} url={space.iconUrl}/>
                            <div className="friend-space-identity">
                                <strong>{name}</strong><p>{space.nickname}</p>
                                <span className="friend-space-status" data-status={space.status}>
                                    {statusLabels[space.status] || statusLabels.unavailable}</span>
                            </div>
                            <div className="friend-space-actions">
                                {space.status === "unavailable" && <button className="text-link" disabled={working} onClick={reload}>重试</button>}
                                {["rebind", "expired"].includes(space.status) && data.available && <button className="text-link" disabled={working}
                                    aria-label={`${space.status === "rebind" ? "重新绑定" : "重新连接"} ${name}`}
                                    onClick={() => changeSpace("POST", space.id)}>{space.status === "rebind" ? "重新绑定" : "重新连接"}</button>}
                                {data.spaces.length > 1 && <button type="button" className="text-link friend-space-remove"
                                    aria-expanded={confirm} aria-label={`解绑 ${name}`} disabled={working}
                                    onClick={() => setRemoving(confirm ? null : space.id)}>解绑</button>}
                            </div>
                        </div>
                        {confirm && <div className="friend-space-confirm">
                            <p>解绑后，好友圈将停止从此空间同步好友。</p>
                            <div className="dialog-actions">
                                <button type="button" className="button" disabled={working} onClick={() => setRemoving(null)}>取消</button>
                                <button type="button" className="button danger" disabled={working}
                                    onClick={() => changeSpace("DELETE", space.id)}>确认解绑</button>
                            </div>
                        </div>}
                    </li>;
                })}</ul> : <p className="muted friend-space-empty">绑定使用同一已验证手机号的空间，即可找到也在用页间的好友。</p>}
        </section>
        {data && <section className="friend-sharing" aria-label="阅读隐私">
            <h3>阅读隐私</h3>
            <Toggle label="向好友共享阅读动态" description="好友可以看到公开书籍的阅读动态，以及你们拥有同一版本书籍时的阅读进度。"
                checked={shared ?? data.shareReading} disabled={saving} onChange={shareReading}/>
        </section>}
    </div>;
}

const appearanceOptions = [{value: "system", label: "跟随系统"}, {value: "light", label: "浅色"}, {value: "dark", label: "夜间"}];

function AppearanceSettings() {
    const {appearance} = useApp();
    const label = useId();
    return <fieldset className="account-section account-appearance">
        <legend id={label}><Icon name="moon" size={19}/> 外观</legend>
        <Choices className="account-options" labelledBy={label} options={appearanceOptions}
            value={appearance.color} onChange={appearance.change}/>
    </fieldset>;
}

export function AccountDrawer({section}) {
    const {session, setSession, navigate, toast, installation, installApp, closeAccount, openAccount} = useApp();
    const [busy, setBusy] = useState(false);

    async function signOut() {
        setBusy(true);
        try {
            await api("/api/session/logout/", {method: "POST"});
            clearReadingPositions(session.user.id);
            clearDeviceSession(session.user.id);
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

    const back = active && active !== "main" && <button type="button" className="icon-button" aria-label="返回账户"
        onClick={() => openAccount()}><Icon name="back"/></button>;
    return <Drawer title={titles[active] || titles.main} open={Boolean(section)} close={closeAccount}
        className={active === "import" ? "account-drawer account-drawer-import" : "account-drawer"} leading={back}>
        <div className="account-scroll" key={active}>
            {active === "frienden" ? <FriendenSettings/> :
                active === "import" ? <ImportForm/> :
                active === "install" ? <InstallGuide/> : <div className="account-body">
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
                {installation.visible && <button type="button" className="text-link account-install" onClick={installApp}>
                    <Icon name="download" size={17}/> 安装页间</button>}
                {session.user && <button className="text-link account-signout" onClick={signOut} disabled={busy || session.offline}>退出登录</button>}
            </div>}
        </div>
    </Drawer>;
}
