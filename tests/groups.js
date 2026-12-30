import {groupApps, windowTargets, sameTargets} from '../groups.js';

const app = {get_id: () => 'demo.desktop', get_display_name: () => 'Demo', get_icon: () => null};
const scope = 'app-gnome-demo-70.scope';
const data = [
    {name: 'demo', pid: 70, mine: true, rss: 80, cpu: 3, scope},
    {name: 'child', pid: 71, mine: true, rss: 20, cpu: 2, scope},
    {name: 'child', pid: 72, mine: false, rss: 40, cpu: 4, scope},
    {name: 'unrelated', pid: 73, mine: true, rss: 40, cpu: 4},
];
const result = groupApps(data, new Map(), new Map([['demo', app]]), new Map());
if (result.length !== 1 || result[0].rss !== 100 || result[0].cpu !== 5 ||
    result[0].members.length !== 2 || data[3].appId)
    throw Error('Unexpected app grouping');
print('OK app grouping, CPU, RSS and user isolation');

const shellScope = 'app-terminal-surface-90.scope';
const shared = [90, 91, 92].map(pid => ({name: 'demo', mine: true, allowed: true,
    scope: shellScope, pid, parent: pid === 91 ? 90 : 1, rss: 1, cpu: 0, start: '10'}));
const [demo] = groupApps(shared, new Map([[90, app]]), new Map(), new Map());
if (demo.members.length !== 2 || shared[2].appId)
    throw Error('Unrelated processes in a terminal scope must stay separate');
const running = (id, pid) => ({get_id: () => id, get_windows: () => [{get_pid: () => pid}]});
const target = running('demo.desktop', 90);
const eligible = windowTargets(demo, [target]);
if (eligible.length !== 1 || eligible[0].pid !== 90 ||
    windowTargets(demo, [target, running('other.desktop', 90)]).length ||
    windowTargets(demo, []).length || !sameTargets(eligible, eligible) ||
    sameTargets(eligible, [{...eligible[0], start: '11'}]) || sameTargets(eligible, []))
    throw Error('Window target validation failed');
print('OK exclusive window ownership, group isolation and target identity');
