import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {ProcessList} from './processList.js';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {Sampler, rates, speed} from './metrics.js';

const center = Clutter.ActorAlign.CENTER;
const end = Clutter.ActorAlign.END;
const label = (text, style = '', right = false) => new St.Label({
    text, style_class: style, y_align: center, x_expand: right,
    x_align: right ? end : Clutter.ActorAlign.START,
});
const row = (...children) => {
    const box = new St.BoxLayout({style_class: 'pp-pair'});
    children.forEach(child => box.add_child(child));
    return box;
};
const metricRow = (icon, title, value) => {
    icon.x_align = center;
    const slot = new St.Bin({child: icon, style_class: 'pp-icon-slot', y_align: center});
    return row(slot, label(title), value);
};
const dot = name => new St.Widget({style_class: 'pp-dot pp-' + name, y_align: center});
const percent = n => n === null ? '—' : Math.round(n * 100) + '%';
const gib = bytes => (bytes / 2 ** 30).toFixed(1);

function draw(area, history) {
    const cr = area.get_context();
    const [w, h] = area.get_surface_size();
    try {
        cr.setSourceRGBA(0.55, 0.55, 0.55, 0.3);
        for (let i = 0; i <= 4; i++)
            cr.rectangle(0, 1 + (h - 3) * i / 4, w, 1);
        cr.fill();
        for (const [key, r, g, b] of [['cpu', 0.27, 0.78, 0.96], ['memory', 0.68, 0.57, 1]]) {
            const points = history.filter(p => p[key] !== null);
            if (!points.length)
                continue;
            const x = p => w * (1 - (history.at(-1).time - p.time) / 60);
            for (const p of points)
                cr.lineTo(x(p), 2 + (1 - p[key]) * (h - 4));
            cr.setSourceRGB(r, g, b);
            cr.setLineWidth(2);
            cr.strokePreserve();
            cr.lineTo(w, h);
            cr.lineTo(x(points[0]), h);
            cr.closePath();
            cr.setSourceRGBA(r, g, b, 0.09);
            cr.fill();
        }
    } finally {
        cr.$dispose();
    }
}

export default class PanelPace extends Extension {
    enable() {
        const zh = GLib.get_language_names()[0].startsWith('zh');
        const t = (cn, en) => zh ? cn : en;
        const button = this._button = new PanelMenu.Button(0, 'PanelPace');
        button.menu.setSourceAlignment(0);
        this._settings = this.getSettings();
        this._history = [];
        this._sampler = new Sampler();
        this._cancel = new Gio.Cancellable();
        this._unavailable = t('数据暂不可用', 'Data unavailable');
        const v = this._labels = {};
        for (const key of ['cpu', 'memory', 'down', 'up', 'cpuDetail', 'ramDetail', 'rx', 'tx'])
            v[key] = label('—', ['cpuDetail', 'ramDetail', 'rx', 'tx'].includes(key) ? 'pp-value' : '',
                ['cpuDetail', 'ramDetail', 'rx', 'tx'].includes(key));
        for (const key of ['cpu', 'memory'])
            v[key].add_style_class_name('pp-percent');
        for (const key of ['down', 'up'])
            v[key].add_style_class_name('pp-speed');
        const arrow = (direction, size = 14) => new St.Icon({
            gicon: new Gio.FileIcon({file: this.dir.resolve_relative_path('icons/' + direction + '-symbolic.svg')}),
            style_class: 'pp-' + direction, icon_size: size, y_align: center,
        });
        const pair = (key, value, style) => {
            const group = row(key, value);
            group.style_class = style;
            return group;
        };
        this._groups = {
            cpu: pair(label('CPU', 'pp-cpu-key'), v.cpu, 'pp-metric'),
            memory: pair(label('RAM', 'pp-ram-key'), v.memory, 'pp-metric'),
            network: row(pair(arrow('down', 12), v.down, 'pp-rate'),
                pair(arrow('up', 12), v.up, 'pp-rate')),
        };
        this._fallback = label('PanelPace');
        const separator = () => new St.Widget({style_class: 'pp-divider', y_align: center});
        this._dividers = [separator(), separator()];
        const {cpu, memory, network} = this._groups;
        const strip = row(cpu, this._dividers[0], memory, this._dividers[1], network, this._fallback);
        strip.style_class = 'pp-strip';
        button.add_child(strip);

        const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false,
            style_class: 'pp-readout'});
        const body = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
            style_class: 'pp-body', x_expand: true});
        const detail = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
            style_class: 'pp-detail', x_expand: true});
        const processes = this._processes = new ProcessList(this, t);
        const tabs = [t('概览', 'Overview'), t('详细', 'Details')].map(title =>
            new St.Button({label: title, can_focus: true}));
        const select = index => {
            tabs.forEach((tab, i) => tab.style_class = i === index ? 'pp-tab pp-active' : 'pp-tab');
            detail.visible = index === 0;
            processes.actor.visible = !detail.visible;
            if (detail.visible) {
                processes.close();
                this._area.queue_repaint();
            } else {
                processes.start();
            }
        };
        tabs.forEach((tab, i) => tab.connect('clicked', () => select(i)));
        const gear = new St.Button({style_class: 'pp-control', can_focus: true,
            accessible_name: t('设置', 'Preferences'),
            child: new St.Icon({icon_name: 'emblem-system-symbolic', icon_size: 18})});
        gear.connect('clicked', () => {
            button.menu.close();
            this.openPreferences();
        });
        body.add_child(row(...tabs, new St.Widget({x_expand: true}), gear));
        body.add_child(detail);
        body.add_child(processes.actor);
        item.add_child(body);
        button.menu.addMenuItem(item);
        v.period = label('', 'pp-sub');
        this._area = new St.DrawingArea({style_class: 'pp-chart', x_expand: true});
        this._area.connect('repaint', a => draw(a, this._history));
        detail.add_child(this._area);
        detail.add_child(metricRow(dot('cpu'), t('处理器', 'CPU'), v.cpuDetail));
        detail.add_child(metricRow(dot('memory'), t('内存', 'Memory'), v.ramDetail));
        detail.add_child(metricRow(arrow('down'), t('下载', 'Download'), v.rx));
        detail.add_child(metricRow(arrow('up'), t('上传', 'Upload'), v.tx));
        detail.add_child(v.period);
        select(0);
        button.menu.connect('open-state-changed', (_, open) => {
            if (open)
                select(0);
            else
                processes.close();
        });
        Main.panel.addToStatusArea(this.uuid, button, 1, 'left');
        this._changed = this._settings.connect('changed', () => this._apply());
        this._apply();
        this._tick(this._cancel);
    }

    _apply() {
        const enabled = key => this._settings.get_boolean(key);
        for (const [key, group] of Object.entries(this._groups))
            group.visible = enabled(key);
        const {cpu, memory, network} = this._groups;
        this._dividers[0].visible = cpu.visible && memory.visible;
        this._dividers[1].visible = network.visible && (cpu.visible || memory.visible);
        this._fallback.visible = !Object.values(this._groups).some(group => group.visible);
        const activities = Main.panel.statusArea.activities?.container;
        if (!enabled('workspaces') && activities?.visible) {
            activities.hide();
            this._hidden = activities;
        } else if (enabled('workspaces')) {
            this._hidden?.show();
            this._hidden = null;
        }
    }

    async _tick(cancel) {
        try {
            const now = await this._sampler.sample(cancel);
            if (cancel.is_cancelled())
                return;
            const time = GLib.get_monotonic_time() / 1e6;
            const data = rates(now, this._previous, time - this._time);
            this._previous = now;
            this._time = time;
            this._history.push({...data, time});
            this._history = this._history.filter(p => time - p.time <= 60);
            const v = this._labels;
            const [down, up] = data.net.map(speed);
            v.period.hide();
            v.cpu.text = v.cpuDetail.text = percent(data.cpu);
            v.memory.text = percent(data.memory);
            v.ramDetail.text = gib(now.used) + ' / ' + gib(now.total) + ' GiB  ·  ' + v.memory.text;
            v.down.text = v.rx.text = down;
            v.up.text = v.tx.text = up;
            if (this._button.menu.isOpen && this._area.mapped)
                this._area.queue_repaint();
            this._failed = false;
        } catch (error) {
            if (cancel.is_cancelled())
                return;
            if (!this._failed)
                console.error(error);
            this._failed = true;
            this._previous = null;
            for (const entry of Object.values(this._labels))
                entry.text = '—';
            this._labels.period.text = this._unavailable;
            this._labels.period.show();
        }
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, [1000, 2000, 5000][this._settings.get_uint('interval')], () => {
            this._timer = 0;
            this._tick(cancel);
            return GLib.SOURCE_REMOVE;
        });
    }

    disable() {
        this._processes?.close();
        this._cancel?.cancel();
        if (this._timer)
            GLib.Source.remove(this._timer);
        this._timer = 0;
        if (this._changed)
            this._settings.disconnect(this._changed);
        this._changed = 0;
        this._hidden?.show();
        this._button?.destroy();
        this._hidden = this._button = this._area = this._fallback = null;
        this._settings = this._labels = this._groups = this._dividers = this._processes = null;
        this._history = this._previous = this._sampler = this._cancel = null;
    }
}
