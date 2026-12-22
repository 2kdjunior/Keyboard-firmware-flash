import assert from "node:assert/strict";
import {Keyboard} from "../protocol.mjs";
import {fakeKeyboard} from "../fake.mjs";
import {traceArm,traceClear,traceCSV,traceFreeze,traceRead,traceStatus} from "../rawtrace.mjs";

const kb = new Keyboard(fakeKeyboard());
assert.equal((await traceStatus(kb)).state,0);
await assert.rejects(traceRead(kb));
await assert.rejects(traceArm(kb,256,0));
await assert.rejects(traceArm(kb,68,0));
await traceArm(kb,12,2);
await new Promise(resolve => setTimeout(resolve,340));
const capture = await traceRead(kb);
assert.equal(capture.rows.length,128);
const row = capture.rows[capture.trigger];
assert.deepEqual(row,{us:148000,seq:5096,adc1:2094,adc2:2095,adc3:2096,
  input:2000,filtered:2000,rest:2000,bottom:2740,rawTravel:0,travel:0,flags:22,guard:8,floor:6,column:12});
assert.equal(traceCSV(capture).trim().split("\r\n").length,129);
const lines = traceCSV(capture).trim().split("\r\n");
const headers = lines[0].split(",");
const triggerRow = Object.fromEntries(lines[capture.trigger+1].split(",").map((v,i) => [headers[i],Number(v)]));
assert.deepEqual([triggerRow.key,triggerRow.us,triggerRow.trigger,triggerRow.pressed,
  triggerRow.transition,triggerRow.rtEnabled,triggerRow.intentEnabled,triggerRow.invalidTriple],
  [12,148000,1,0,1,1,1,0]);
const oldID = capture.id;
await traceArm(kb,0,0);
await traceFreeze(kb);
await assert.rejects(kb.cmd(0xba,4,0,oldID,0));
const manual = await traceRead(kb);
assert.equal(manual.trigger,255);
assert.ok(manual.rows.length);
assert.equal((await traceClear(kb)).key,255);
await assert.rejects(traceStatus(new Keyboard(fakeKeyboard({fw:"2.11"}))));
await assert.rejects(traceStatus({cmd:async()=>new Uint8Array(64)}));
const changed = {cmd:async(...args)=>{
  const r = await kb.cmd(...args);
  if (args[1] === 4) r[9]++;
  return r;
}};
await traceArm(kb,2,1);
await traceFreeze(kb);
await assert.rejects(traceRead(changed),/changed/);
// A high counter value must survive decoding as an unsigned device counter.
const highCounter = {cmd:async (...args) => {
  const bytes = await kb.cmd(...args);
  if (args[1] === 4) bytes.fill(255,12,20);
  return bytes;
}};
const high = await traceRead(highCounter);
assert.equal(high.rows[0].us, 0xffffffff);
assert.equal(high.rows[0].seq, 0xffffffff);
console.log("Raw trace mock, CSV, stale capture and capability checks passed");
