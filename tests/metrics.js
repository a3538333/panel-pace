import Gio from 'gi://Gio';
import {Sampler, parse, rates, speed} from '../metrics.js';

function check(condition, message) {
    if (!condition)
        throw Error(message);
}

function fixture(user, idle, rx, tx) {
    return parse('cpu  ' + user + ' 0 0 ' + idle + ' 0 0 0 0 100 0',
        'MemTotal: 100 kB\nMemAvailable: 60 kB',
        'a\nb\nlo: 10\ntun0: 20\neth0: ' + rx + ' 0 0 0 0 0 0 0 ' + tx,
        new Set(['eth0']));
}
const a = fixture(20, 20, 100, 200);
const b = fixture(30, 50, 500, 100);
const sample = rates(b, a, 2);
check(a.ticks === 40 && sample.cpu === 0.25, 'CPU');
check(sample.memory === 0.4, 'memory');
check(a.links.size === 1 && sample.net[0] === 200 && sample.net[1] === 0, 'network');
check(rates(a, null, 0).cpu === null && rates(b, b, 1).cpu === null, 'warmup');
check(speed(1536) === '1.5 KiB/s', 'units');
const live = await new Sampler().sample(new Gio.Cancellable());
check(live.total > live.used && live.used > 0 && live.ticks > 0, 'live sample');
print('OK', ...live.links.keys());
