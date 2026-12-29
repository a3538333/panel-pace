import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class Preferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const t = GLib.get_language_names()[0].startsWith('zh') ? (c, e) => c : (c, e) => e;
        window.set_default_size(680, 464);
        const page = new Adw.PreferencesPage();
        window.add(page);
        const wrapper = new Adw.PreferencesGroup();
        page.add(wrapper);
        const clamp = wrapper.get_ancestor(Adw.Clamp);
        if (clamp) {
            clamp.maximum_size = 1100;
            clamp.tightening_threshold = 900;
        }
        const split = new Gtk.Box({spacing: 14});
        wrapper.add(split);
        const sidebar = new Gtk.ListBox({width_request: 134, valign: Gtk.Align.START});
        sidebar.add_css_class('navigation-sidebar');
        const stack = new Gtk.Stack({hexpand: true});
        split.append(sidebar);
        split.append(new Gtk.Separator({orientation: Gtk.Orientation.VERTICAL}));
        split.append(stack);

        function section(title, icon) {
            const row = new Gtk.Box({spacing: 10, margin_top: 8, margin_bottom: 8});
            row.append(new Gtk.Image({icon_name: icon}));
            row.append(new Gtk.Label({label: title}));
            sidebar.append(row);
            const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 16});
            stack.add_named(box, title);
            return box;
        }
        function group(box, title) {
            const g = new Adw.PreferencesGroup({title});
            box.append(g);
            return g;
        }
        function toggle(g, key, title, subtitle = '') {
            const control = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, control, 'active', Gio.SettingsBindFlags.DEFAULT);
            g.add(control);
        }
        function choice(g, key, title, choices) {
            const control = new Adw.ComboRow({title, model: Gtk.StringList.new(choices)});
            settings.bind(key, control, 'selected', Gio.SettingsBindFlags.DEFAULT);
            g.add(control);
        }
        const general = section(t('通用', 'General'), 'preferences-system-symbolic');
        const panel = group(general, t('顶栏显示', 'Top bar'));
        toggle(panel, 'cpu', t('处理器', 'CPU'));
        toggle(panel, 'memory', t('内存', 'Memory'));
        toggle(panel, 'network', t('网络速度', 'Network speed'), t('同时显示下载和上传速度', 'Show download and upload rates'));
        toggle(panel, 'workspaces', t('工作区指示器', 'Workspace indicator'));
        choice(group(general, t('数据采集', 'Sampling')), 'interval', t('概览刷新间隔', 'Overview interval'),
            [1, 2, 5].map(n => n + t(' 秒', ' s')));
        const list = group(section(t('进程', 'Processes'), 'view-list-symbolic'), t('详细视图', 'Details'));
        choice(list, 'sort', t('默认排序', 'Default sort'),
            [t('名称', 'Name'), t('内存', 'Memory'), t('处理器', 'CPU')]);
        toggle(list, 'mine', t('仅显示我的进程', 'Only my processes'),
            t('结束进程前始终需要确认。', 'Ending a process always requires confirmation.'));
        sidebar.connect('row-selected', (_, row) => {
            if (row)
                stack.set_visible_child_name(row.get_child().get_last_child().label);
        });
        sidebar.select_row(sidebar.get_row_at_index(0));
    }
}
