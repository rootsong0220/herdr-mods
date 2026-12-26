import { cpus, totalmem, freemem } from "node:os";

const cores = cpus();
let idle = 0;
let total = 0;
for (const { times } of cores) {
  idle += times.idle;
  // On Windows the kernel time already includes interrupt handling.
  total += times.user + times.nice + times.sys + times.idle;
}
const memory = totalmem();
const used = memory - freemem();
console.log(JSON.stringify({ cpu: { idle, total }, mem: { used: used / 1024, total: memory / 1024 } }));
