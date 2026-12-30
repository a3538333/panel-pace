import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

function run(...args) {
    const p = Gio.Subprocess.new(['/usr/bin/gjs', '-m', 'processes.js', ...args],
        Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
    const [, out] = p.communicate_utf8(null, null);
    return p.get_successful() ? out : null;
}

for (const [action, signal] of [['terminate', 15], ['force', 9]]) {
    const child = Gio.Subprocess.new(['/usr/bin/sleep', '12'], 0);
    try {
        const id = child.get_identifier();
        GLib.usleep(50000);
        const {rows, hz} = JSON.parse(run());
        const proc = rows.find(row => String(row.pid) === id);
        if (!proc?.allowed || proc.name !== 'sleep' || !(hz > 0))
            throw Error('Missing test process');
        if (run(action, id, '0', proc.name) !== null)
            throw Error('Accepted stale process');
        if (run(action, id, proc.start, proc.name) === null)
            throw Error('Could not signal test process');
        child.wait(null);
        if (!child.get_if_signaled() || child.get_term_sig() !== signal)
            throw Error('Unexpected signal');
        print('OK process snapshot, stale-target rejection, signal', signal);
    } finally {
        if (child.get_identifier())
            child.force_exit();
    }
}
