import {groupApps, windowTargets, sameTargets} from './groups.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';

const center = Clutter.ActorAlign.CENTER;
const box = (style_class, vertical = false) => new St.BoxLayout({style_class,
    orientation: vertical ? Clutter.Orientation.VERTICAL : Clutter.Orientation.HORIZONTAL});
const text = (value, style_class = '') => new St.Label({text: value, style_class, y_align: center});
function button(title, callback, style_class = 'pp-control') {
    const b = new St.Button({label: title, style_class, can_focus: true});
    b.connect('clicked', callback);
    return b;
}

function execute(path, args, cancel) {
    return new Promise((resolve, reject) => {
        const proc = Gio.Subprocess.new(['/usr/bin/gjs', '-m', path, ...args],
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        proc.communicate_utf8_async(null, cancel, (p, result) => {
            try {
                const [, out, err] = p.communicate_utf8_finish(result);
                if (!p.get_successful())
                    throw Error(err);
                resolve(out);
            } catch (e) {
                reject(e);
            }
        });
    });
}

const keys = ['display', 'rss', 'cpu', 'pid'];
const count = 11;
const pct = n => n == null ? '—' : n.toFixed(1) + '%';
const size = n => n >= 2 ** 30 ? (n / 2 ** 30).toFixed(2) + ' GiB' : (n / 2 ** 20).toFixed(1) + ' MiB';

export class ProcessList {
    constructor(ext, t) {
        this.ext = ext;
        this.t = t;
        this.path = ext.dir.get_child('processes.js').get_path();
        this.actor = box('pp-process');
        const right = box('pp-right', true);
        this.actor.add_child(right);
        const tools = box('pp-pair');
        this.modes = [t('应用', 'Apps'), t('进程', 'Processes')].map((title, i) => {
            const tab = button(title, () => this.switchMode(i === 0), 'pp-tab');
            tools.add_child(tab);
            return tab;
        });
        this.search = new St.Entry({hint_text: t('搜索应用、进程或 PID', 'Search name or PID'),
            style_class: 'pp-search', can_focus: true});
        this.search.set_primary_icon(new St.Icon({icon_name: 'edit-find-symbolic', icon_size: 16}));
        this.search.clutter_text.connect('text-changed', () => {
            this.view.vadjustment.value = 0;
            this.render();
        });
        this.search.set_secondary_icon(new St.Icon({icon_name: 'edit-clear-symbolic', icon_size: 14}));
        this.search.connect('secondary-icon-clicked', () => this.switchMode(this.apps));
        this.search.x_expand = true;
        tools.add_child(this.search);
        right.add_child(tools);
        this.titles = [t('应用', 'Application'), t('内存', 'Memory'), t('处理器', 'CPU'), 'PID'];
        const head = box('pp-columns');
        head.x_align = Clutter.ActorAlign.START;
        this.headers = this.titles.map((title, i) => {
            const b = button(title, () => {
                this.desc = this.sort === i ? !this.desc : i === 1 || i === 2;
                this.sort = i;
                this.view.vadjustment.value = 0;
                this.render();
            }, 'pp-col pp-c' + i);
            b.caption = text(title);
            b.set_child(b.caption);
            b.x_align = Clutter.ActorAlign.FILL;
            b.caption.x_expand = true;
            b.caption.x_align = i === 0 ? Clutter.ActorAlign.START : Clutter.ActorAlign.END;
            if (keys[i] === 'pid')
                head.insert_child_at_index(b, 1);
            else
                head.add_child(b);
            return b;
        });
        right.add_child(head);
        const list = box('pp-list', true);
        this.view = new St.ScrollView({overlay_scrollbars: true, child: list, style_class: 'pp-view'});
        this.view.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
        right.add_child(this.view);
        this.top = new St.Widget();
        this.bottom = new St.Widget();
        list.add_child(this.top);
        this.rows = [];
        for (let i = 0; i < count; i++) {
            const b = button('', () => {
                if (!b.proc || this.confirming)
                    return;
                this.selected = b.proc;
                this.message = '';
                this.render();
            }, 'pp-row');
            const line = box('pp-columns');
            b.x_align = Clutter.ActorAlign.START;
            const first = box('pp-c0 pp-pair');
            b.icon = new St.Bin({y_align: center});
            first.add_child(b.icon);
            b.nameLabel = text('');
            b.nameLabel.clutter_text.ellipsize = 3;
            first.add_child(b.nameLabel);
            line.add_child(first);
            b.pidLabel = text('', 'pp-c3');
            line.add_child(b.pidLabel);
            b.cells = [1, 2].map(j => {
                const c = text('', 'pp-c' + j);
                line.add_child(c);
                return c;
            });
            b.set_child(line);
            list.add_child(b);
            this.rows.push(b);
        }
        list.add_child(this.bottom);
        this.view.vadjustment.connect('notify::value', () => this.paintRows());
        this.rows[0].connect('notify::height', () => this.paintRows());
        const foot = box('pp-pair');
        this.status = text('', 'pp-status');
        this.status.x_expand = true;
        foot.add_child(this.status);
        this.action = button('', () => {
            if (!this.selected || this.busy || this.confirming)
                return;
            if (this.apps)
                this.switchMode(false, this.selected);
            else
                this.beginAction('terminate');
        });
        this.force = button(t('强制结束', 'Force quit'), () => this.beginAction('force'),
            'pp-control pp-stop');
        this.confirm = button('', () => this.end(), 'pp-control pp-stop');
        this.abort = button(t('取消', 'Cancel'), () => {
            this.confirming = false;
            this.render();
        });
        this.warning = text('', 'pp-warning');
        right.add_child(this.warning);
        for (const b of [this.action, this.force, this.confirm, this.abort])
            foot.add_child(b);
        right.add_child(foot);
    }

    switchMode(apps, group = null) {
        if (this.busy)
            return;
        this.apps = apps;
        this.actor.style_class = apps ? 'pp-process' : 'pp-process pp-by-pid';
        this.headers[3].visible = !apps;
        for (const row of this.rows)
            row.pidLabel.visible = !apps;
        if (apps && keys[this.sort] === 'pid') {
            this.sort = this.ext._settings.get_uint('sort');
            this.desc = this.sort > 0;
        }
        this.group = group;
        this.selected = null;
        this.confirming = false;
        this.message = '';
        this.modes.forEach((b, i) => b.style_class = (i === 0) === apps ? 'pp-tab pp-active' : 'pp-tab');
        this.search.set_text('');
        this.search.hint_text = group ? group.display :
            apps ? this.t('搜索应用', 'Search apps') : this.t('搜索进程或 PID', 'Search name or PID');
        this.view.vadjustment.value = 0;
        this.render();
    }

    start() {
        this.close();
        this.cancel = new Gio.Cancellable();
        this.icons = new Map();
        this.desktop = new Map();
        for (const info of Shell.AppSystem.get_default().get_installed()) {
            const executable = info.get_executable();
            if (!executable || !info.should_show())
                continue;
            this.desktop.set(info.get_id().replace(/\.desktop$/, ''), info);
            const target = GLib.path_get_basename(executable);
            for (const key of [target, info.get_startup_wm_class?.(),
                info.get_id()?.replace(/\.desktop$/, '').split('.').at(-1)]) {
                if (key && !['env', 'sh', 'bash', 'flatpak', 'python3', 'gjs'].includes(key))
                    this.icons.set(key.toLowerCase(), info);
            }
        }
        this.icons.set('msedge', this.desktop.get('microsoft-edge'));
        this.sort = this.ext._settings.get_uint('sort');
        this.desc = this.sort > 0;
        this.view.vadjustment.value = 0;
        this.switchMode(true);
        this.message = this.t('正在读取…', 'Loading…');
        this.search.set_text('');
        this.render();
        this.poll(this.cancel);
    }

    close() {
        this.cancel?.cancel();
        if (this.timer)
            GLib.Source.remove(this.timer);
        this.timer = 0;
        this.selected = this.previous = null;
        this.confirming = this.busy = false;
        this.data = [];
        this.groups = [];
        this.filtered = [];
        this.group = this.desktop = this.icons = null;
    }

    async poll(cancel) {
        try {
            const now = JSON.parse(await execute(this.path, [], cancel));
            if (cancel.is_cancelled())
                return;
            const dt = now.time - this.previous?.time;
            const last = new Map(this.previous?.rows.map(p => [p.pid, p]));
            this.data = now.rows.map(p => {
                const old = last.get(p.pid);
                const same = old && old.start === p.start && dt > 0;
                return {...p, display: p.name,
                    cpu: same ? Math.max(0, p.ticks - old.ticks) * 100 / now.hz / dt : null};
            });
            const owners = new Map();
            for (const app of Shell.AppSystem.get_default().get_running()) {
                const info = app.get_app_info();
                if (info)
                    for (const pid of app.get_pids())
                        owners.set(pid, info);
            }
            this.groups = groupApps(this.data, owners, this.desktop, this.icons);
            if (!this.previous || this.clearMessage)
                this.message = '';
            this.clearMessage = false;
            this.previous = now;
            this.render();
        } catch (e) {
            if (cancel.is_cancelled())
                return;
            this.message = this.t('暂时无法读取进程', 'Process data unavailable');
            this.data = [];
            this.groups = [];
            this.previous = null;
            this.render();
            console.error(e);
        }
        this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this.previous ? 2000 : 5000, () => {
            this.timer = 0;
            this.poll(cancel);
            return GLib.SOURCE_REMOVE;
        });
    }

    render() {
        const {t} = this;
        const filter = this.search.get_text().toLowerCase();
        const mine = this.ext._settings.get_boolean('mine');
        const key = keys[this.sort];
        this.titles[0] = this.apps ? t('应用名称', 'Application') : t('进程名', 'Process');
        const data = this.apps ? this.groups.filter(g => g.display.toLowerCase().includes(filter))
            : this.data.filter(p => (!mine || p.mine) && (!this.group || p.appId === this.group.appId) &&
                (p.name.toLowerCase().includes(filter) || String(p.pid).includes(filter)));
        data.sort((a, b) => {
            const l = a[key], r = b[key];
            if (l == null || r == null)
                return Number(l == null) - Number(r == null) || a.pid - b.pid;
            const cmp = key === 'display' ? l.localeCompare(r) : l - r;
            return (this.desc ? -cmp : cmp) || a.pid - b.pid;
        });
        this.headers.forEach((b, i) => {
            b.caption.text = this.titles[i] + (this.sort === i ? this.desc ? ' ↓' : ' ↑' : '');
        });
        this.filtered = data;
        this.selected = data.find(p => this.matches(p)) ?? null;
        if (!this.selected)
            this.confirming = false;
        const p = this.selected;
        const targets = this.targets();
        if (this.confirming && !this.busy && !sameTargets(this.confirming.targets, targets)) {
            this.confirming = false;
            this.message = t('目标已变化，请重新选择', 'Target changed. Select again.');
        }
        this.paintRows();
        this.action.label = this.apps ? t('查看进程', 'Processes') : t('结束进程', 'End process');
        this.action.visible = this.force.visible = !this.confirming;
        this.action.reactive = this.action.can_focus = !!(this.apps ? p : p?.allowed);
        this.force.reactive = this.force.can_focus = targets.length > 0;
        for (const b of [this.action, this.force])
            b.opacity = b.reactive ? 255 : 110;
        this.confirm.visible = this.abort.visible = this.warning.visible = !!this.confirming;
        this.confirm.reactive = this.abort.reactive = !this.busy;
        if (this.confirming) {
            const force = this.confirming.action === 'force';
            this.confirm.label = force ? t('确认强制结束', 'Force quit') : t('确认结束', 'End process');
            this.warning.text = force ? t('强制结束会丢失尚未保存的更改。', 'Force quitting discards unsaved changes.')
                : t('将向选中的进程发送结束请求。', 'Send a termination request to the selected process.');
            this.status.text = this.apps ? p.display + ' · ' + targets.length + t(' 个窗口进程', ' window processes')
                : p.name + ' · PID ' + p.pid;
        } else if (this.apps) {
            this.status.text = this.message || (p
                ? targets.length ? p.members.length + t(' 个进程', ' processes') : t('无可操作窗口，请查看进程', 'No eligible window')
                : data.length + t(' 个应用', ' apps'));
        } else {
            this.status.text = this.message || (p ? p.name + ' · PID ' + p.pid + (p.allowed ? '' : t(' · 只读', ' · protected'))
                : (this.group ? this.group.display + ' · ' : '') + data.length + t(' 个进程', ' processes'));
        }
    }

    targets() {
        if (!this.selected)
            return [];
        if (this.apps)
            return windowTargets(this.selected, Shell.AppSystem.get_default().get_running());
        return this.selected.allowed ? [this.selected] : [];
    }

    beginAction(action) {
        if (this.confirming || this.busy || (this.apps && action !== 'force'))
            return;
        const targets = this.targets();
        if (!targets.length)
            return;
        this.confirming = {action, targets};
        this.render();
    }

    matches(p) {
        if (!this.selected)
            return false;
        return this.apps ? p.appId === this.selected.appId :
            p.pid === this.selected.pid && p.start === this.selected.start && p.name === this.selected.name;
    }

    // Reuse a viewport of rows. The spacers preserve the full scrollbar range.
    paintRows() {
        if (!this.filtered || !this.cancel || this.cancel.is_cancelled())
            return;
        const height = this.rows[0].height || 36;
        const start = Math.max(0, Math.min(this.filtered.length - count,
            Math.floor(this.view.vadjustment.value / height) - 1));
        this.top.height = start * height;
        this.bottom.height = Math.max(0, this.filtered.length - start - count) * height;
        this.rows.forEach((b, i) => {
            const p = this.filtered[start + i];
            b.visible = !!p;
            if (!p) {
                b.proc = null;
                return;
            }
            b.reactive = b.can_focus = !this.confirming;
            b.style_class = this.matches(p) ? 'pp-row pp-selected' : 'pp-row';
            if (p.pid !== b.proc?.pid || p.display !== b.proc?.display || b.apps !== this.apps) {
                b.apps = this.apps;
                b.icon.child = p.icon ? new St.Icon({gicon: p.icon, icon_size: 22})
                    : new St.Icon({icon_name: 'application-x-executable-symbolic', icon_size: 19});
                b.nameLabel.text = p.display;
                b.pidLabel.text = this.apps ? '' : String(p.pid);
                b.accessible_name = this.apps ? p.display : p.name + ' · PID ' + p.pid;
            }
            b.proc = p;
            [size(p.rss), pct(p.cpu)].forEach((v, j) => b.cells[j].text = v);
        });
    }

    async end() {
        if (!this.confirming || this.busy)
            return;
        const {action, targets} = this.confirming;
        if (!sameTargets(targets, this.targets())) {
            this.confirming = false;
            this.message = this.t('目标已变化，请重新选择', 'Target changed. Select again.');
            this.render();
            return;
        }
        const cancel = this.cancel;
        this.busy = true;
        this.render();
        const results = await Promise.allSettled(targets.map(p =>
            execute(this.path, [action, String(p.pid), p.start, p.name], cancel)));
        if (cancel.is_cancelled())
            return;
        const sent = results.filter(r => r.status === 'fulfilled').length;
        this.message = sent === targets.length
            ? action === 'force' ? this.t('已发送强制结束信号', 'Force quit sent')
                : this.t('已发送结束请求', 'Termination requested')
            : this.t('已发送信号 ', 'Signals sent ') + sent + '/' + targets.length;
        this.selected = null;
        this.confirming = this.busy = false;
        this.clearMessage = true;
        this.render();
    }
}
