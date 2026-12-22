import assert from "node:assert/strict";
import { Keyboard } from "../protocol.mjs";

const reply = new Uint8Array(64);
let supported = false;
const commands = [];
const kb = new Keyboard(async request => {
  commands.push([...request.slice(0, 2)]);
  const r = reply.slice();
  r[0] = request[0];
  if (supported) r[63] = 0xa5 ^ request[10];
  if (r[0] === 0xc3) r[1] = Number(request[1] !== 0);
  return r;
});
reply.set([31, 33, 2, 0, 1, 0, 40, 0, 22, 0, 1], 1);
const old = (await kb.pairs())[0];
assert.equal(old.gaps, undefined);
reply.set([71, 48], 45);
reply[63] = 0xa5;
assert.equal((await kb.pairs())[0].gaps, undefined); // stale tail
supported = true;
assert.equal((await kb.pairs())[0].gaps, null);
reply.set([71, 49, 255, 1, 249, 0], 45);
reply.set([1, 2, 3, 4], 59);
const stats = await kb.pairs();
assert.deepEqual(stats[0], { ...old, gaps: [{count: 255, maxMs: 249}, {count: 1, maxMs: 0}] });
assert.deepEqual(stats[3].gaps, [{count: 1, maxMs: 3}, {count: 2, maxMs: 4}]);
assert.equal(await kb.keyPrint(true, true), true);
assert.equal(await kb.keyPrint(false, true), false);
assert.equal(await kb.keyPrint(true), true);
assert.deepEqual(commands.slice(-3), [[195, 2], [195, 0], [195, 1]]);
console.log("Legacy, off, active, last pair and recording commands passed");
