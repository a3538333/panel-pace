// Run in a short-lived GJS subprocess. Never block the Shell compositor on /proc.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const credentials = Gio.Credentials.new();
const uid = credentials.get_unix_user();
const self = credentials.get_unix_pid();
const decoder = new TextDecoder();
const read = path => decoder.decode(GLib.file_get_contents(path)[1]).trim();
const protectedNames = new Set(['gnome-shell', 'gnome-session-b', 'systemd', 'dbus-daemon',
    'dbus-broker', 'Xwayland', 'gnome-session', 'gnome-session-c']);

function list(path) {
    const dir = GLib.Dir.open(path, 0);
    const entries = [];
    for (let entry; (entry = dir.read_name()) !== null;)
        entries.push(entry);
    return entries.sort();
}

// Linux AT_PAGESZ and AT_CLKTCK are native-word pairs in the auxiliary vector.
const bytes = GLib.file_get_contents('/proc/self/auxv')[1];
const Words = GLib.SIZEOF_VOID_P === 8 ? BigUint64Array : Uint32Array;
const words = new Words(bytes.buffer, bytes.byteOffset, bytes.length / Words.BYTES_PER_ELEMENT);
const aux = new Map();
for (let i = 0; i < words.length; i += 2)
    aux.set(Number(words[i]), Number(words[i + 1]));

function processInfo(pid) {
    const path = '/proc/' + pid;
    const raw = read(path + '/stat');
    const end = raw.lastIndexOf(')');
    const name = raw.slice(raw.indexOf('(') + 1, end).replace(/[\x00-\x1f]/g, ' ');
    const f = raw.slice(end + 2).split(' ');
    const mine = Gio.File.new_for_path(path).query_info('unix::uid', 0, null)
        .get_attribute_uint32('unix::uid') === uid;
    return {pid, name, parent: Number(f[1]), start: f[19], ticks: Number(f[11]) + Number(f[12]),
        rss: Number(f[21]) * aux.get(6), mine,
        allowed: mine && pid > 1 && pid !== self && !protectedNames.has(name)};
}

function snapshot() {
    const rows = [];
    for (const name of list('/proc')) {
        if (!/^\d+$/.test(name) || Number(name) === self)
            continue;
        try {
            const p = processInfo(Number(name));
            if (p.rss > 0) {
                if (p.mine) {
                    try {
                        p.scope = read("/proc/" + p.pid + "/cgroup").match(/\/(app-[^/]+\.scope)$/m)?.[1];
                    } catch {
                        // Process groups are optional.
                    }
                }
                rows.push(p);
            }
        } catch {
            // Process exited or not accessible.
        }
    }
    return {rows, hz: aux.get(17), time: GLib.get_monotonic_time() / 1e6};
}

if (!ARGV.length) {
    print(JSON.stringify(snapshot()));
} else {
    const [action, target, start, name] = ARGV;
    if (!['terminate', 'force'].includes(action) || !/^[1-9]\d*$/.test(target))
        throw Error('Invalid target');
    const p = processInfo(Number(target));
    if (!p.allowed || p.start !== start || p.name !== name)
        throw Error('Target changed or protected');
    const [, , , status] = GLib.spawn_sync(null, ['/usr/bin/kill', action === 'force' ? '-KILL' : '-TERM', target],
        null, GLib.SpawnFlags.DEFAULT, null);
    GLib.spawn_check_wait_status(status);
}
