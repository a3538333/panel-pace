// Prefer window ownership, then desktop IDs and unambiguous app scopes.
// Never infer group membership for sending signals.
export function groupApps(rows, owners, desktop, executables) {
    const scopes = new Map();
    const byPid = new Map(rows.map(p => [p.pid, p]));
    const groups = new Map();
    for (const p of rows) {
        if (!p.mine)
            continue;
        const id = p.scope?.match(/^app-(?:gnome-|flatpak-)?(.+)-[^-]+\.scope$/)?.[1];
        const info = owners.get(p.pid) ?? desktop.get(id) ?? executables.get(p.name.toLowerCase());
        if (!info)
            continue;
        p.info = info;
        if (p.scope) {
            const prev = scopes.get(p.scope);
            scopes.set(p.scope, prev === undefined || prev?.get_id() === info.get_id() ? info : null);
        }
    }
    for (const p of rows) {
        if (!p.mine)
            continue;
        let info = p.info ?? scopes.get(p.scope);
        let parent = byPid.get(p.parent);
        for (let i = 0; !info && parent?.mine && i < 16; i++) {
            if (parent.scope !== p.scope)
                break;
            info = parent.info;
            parent = byPid.get(parent.parent);
        }
        if (!info)
            continue;
        p.appId = info.get_id();
        p.icon = info.get_icon();
        p.appName = info.get_display_name();
        if (!groups.has(p.appId))
            groups.set(p.appId, {appId: p.appId, display: p.appName, icon: p.icon,
                rss: 0, cpu: null, members: [], pid: p.pid});
        const group = groups.get(p.appId);
        group.rss += p.rss;
        if (p.cpu !== null)
            group.cpu = (group.cpu ?? 0) + p.cpu;
        group.members.push(p);
    }
    return [...groups.values()];
}
