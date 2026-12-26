// Linux reads /proc every two seconds. Windows samples Node CPU and memory every five seconds.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, readTextFile, checking, exec, appHome, window } from "herdr";

export function cpuTimes(stat) {
  // user..steal only: guest and guest_nice are already counted in user and nice.
  const f = stat.split("\n")[0].trim().split(/\s+/).slice(1, 9).map(Number);
  return { idle: f[3] + (f[4] || 0), total: f.reduce((a, b) => a + b, 0) };
}

export function memUsage(meminfo) {
  const kb = (k) => Number(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(meminfo)?.[1] ?? 0);
  const total = kb("MemTotal");
  return { used: total - kb("MemAvailable"), total };
}

export default class SysMon extends View {
  init(_props, cx) {
    this.prev = null;
    this.cpu = null;
    this.mem = null;
    this.busy = false;
    const platform = window()?.platform;
    this.windows = platform === "windows";
    this.unsupported = !this.windows && platform !== "linux";
    if (checking() || this.unsupported) return;
    cx.timer.every(this.windows ? 5000 : 2000, (next) => this.refresh(next));
    this.refresh(cx);
  }

  async sample() {
    if (this.windows) {
      const result = await exec("node", [appHome() + "/mods/sysmon/sample.mjs"], { timeout: 4000 });
      if (result.code !== 0) throw new Error("CPU sample failed");
      return JSON.parse(result.stdout);
    }
    const [stat, meminfo] = await Promise.all([readTextFile("/proc/stat"), readTextFile("/proc/meminfo")]);
    return { cpu: stat && cpuTimes(stat), mem: meminfo && memUsage(meminfo) };
  }

  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (next) => {
      try {
        const { cpu, mem } = await this.sample();
        if (cpu && this.prev && cpu.total > this.prev.total) {
          const busy = 1 - (cpu.idle - this.prev.idle) / (cpu.total - this.prev.total);
          this.cpu = Math.max(0, Math.min(100, busy * 100));
        } else this.cpu = null;
        this.prev = cpu;
        this.mem = mem;
      } catch {
        this.cpu = this.mem = this.prev = null;
      } finally {
        this.busy = false;
        next.notify();
      }
    });
  }

  render() {
    const t = theme();
    if (this.unsupported) return h_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border);
    const level = (pct) => (pct >= 90 ? t.blocked : pct >= 75 ? t.foreground : t.muted);
    const gb = (kb) => (kb / 1048576).toFixed(1);
    const memPct = this.mem ? (100 * this.mem.used) / this.mem.total : null;

    const BAR = 48;
    const meter = (id, label, pct, text, textW) => h_flex().gap(6).items_center()
      .text_color(pct == null ? t.dim : level(pct))
      .child(label)
      .child(div().w(BAR).h(6).rounded(3).bg(t.border).overflow_hidden()
        .child(div().id(id).h_full().rounded(3).bg(pct == null ? t.dim : pct >= 90 ? t.blocked : t.accent)
          .w(pct == null ? 0 : Math.max(1, Math.round((BAR * Math.min(pct, 100)) / 100)))
          .transition("width", 400)))
      .child(div().w(textW).flex_none().text_right().child(text));
    return h_flex().size_full().px(12).gap(14).items_center().justify_end()
      .bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(meter("cpu-bar", "CPU", this.cpu, this.cpu == null ? "--" : `${Math.round(this.cpu)}%`, 32))
      .child(meter("mem-bar", "MEM", memPct, this.mem ? `${gb(this.mem.used)}/${gb(this.mem.total)}G` : "--", 68));
  }
}
