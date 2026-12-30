// Prefer window ownership, then desktop IDs and unambiguous app scopes.
// Never infer group membership for sending signals.
export function groupApps(rows, owners, desktop, executables) {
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
    }
    for (const p of rows) {
        if (!p.mine)
            continue;
        // Terminal scopes can contain multiple unrelated applications.
        let info = p.info;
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

// Group membership is for display only. Only live, exclusive window owners
// reported by Shell are eligible for an application-level force quit.
export function windowTargets(group, running) {
    if (!group)
        return [];
    const own = new Set();
    const other = new Set();
    for (const app of running) {
        const set = app.get_id() === group.appId ? own : other;
        for (const win of app.get_windows()) {
            const pid = win.get_pid();
            if (pid > 1)
                set.add(pid);
        }
    }
    return group.members.filter(p => p.allowed && own.has(p.pid) && !other.has(p.pid));
}

export function sameTargets(expected, actual) {
    return expected.length > 0 && expected.length === actual.length &&
        expected.every(p => actual.some(q =>
            q.pid === p.pid && q.start === p.start && q.name === p.name));
}
