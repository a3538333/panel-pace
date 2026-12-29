import Gio from 'gi://Gio';

function read(file, cancel) {
    return new Promise((resolve, reject) => {
        file.load_contents_async(cancel, (source, result) => {
            try {
                const [, bytes] = source.load_contents_finish(result);
                resolve(new TextDecoder().decode(bytes));
            } catch (error) {
                reject(error);
            }
        });
    });
}

export function parse(cpu, memory, network, physical) {
    // Guest ticks are already included in user and nice.
    const ticks = cpu.split('\n', 1)[0].trim().split(/\s+/).slice(1, 9).map(Number);
    const total = Number(memory.match(/^MemTotal:\s+(\d+)/m)[1]) * 1024;
    const available = Number(memory.match(/^MemAvailable:\s+(\d+)/m)[1]) * 1024;
    const links = new Map();
    for (const line of network.trim().split('\n').slice(2)) {
        const [name, data] = line.trim().split(':');
        if (name === 'lo' || (physical.size && !physical.has(name)))
            continue;
        const fields = data.trim().split(/\s+/);
        links.set(name, [Number(fields[0]), Number(fields[8])]);
    }
    return {ticks: ticks.reduce((a, b) => a + b), idle: ticks[3] + ticks[4],
        total, used: total - available, links};
}

export function rates(now, prev, seconds) {
    const elapsed = now.ticks - (prev?.ticks ?? now.ticks);
    const cpu = elapsed > 0
        ? Math.max(0, Math.min(1, 1 - (now.idle - prev.idle) / elapsed)) : null;
    const net = [0, 0];
    for (const [name, values] of now.links) {
        const before = prev?.links.get(name);
        if (before && seconds > 0)
            values.forEach((v, i) => net[i] += Math.max(0, v - before[i]) / seconds);
    }
    return {cpu, memory: now.used / now.total, net: prev ? net : [null, null]};
}

export class Sampler {
    constructor() {
        this.files = ['stat', 'meminfo', 'net/dev'].map(p => Gio.File.new_for_path('/proc/' + p));
        this.devices = new Map();
    }

    async sample(cancel) {
        const data = await Promise.all(this.files.map(f => read(f, cancel)));
        const names = data[2].trim().split('\n').slice(2).map(l => l.trim().split(':')[0]);
        for (const name of this.devices.keys()) {
            if (!names.includes(name))
                this.devices.delete(name);
        }
        await Promise.all(names.filter(n => !this.devices.has(n)).map(async name => {
            const file = Gio.File.new_for_path('/sys/class/net/' + name + '/device/uevent');
            try {
                await read(file, cancel);
                this.devices.set(name, true);
            } catch {
                this.devices.set(name, false);
            }
        }));
        return parse(...data, new Set(names.filter(n => this.devices.get(n))));
    }
}

export function speed(value) {
    if (value === null)
        return '—';
    let i = 0;
    while (value >= 1024 && i < 3) {
        value /= 1024;
        i++;
    }
    return value.toFixed(i && value < 100 ? 1 : 0) + ' ' + ['B', 'KiB', 'MiB', 'GiB'][i] + '/s';
}
