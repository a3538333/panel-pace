import {groupApps} from '../groups.js';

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
