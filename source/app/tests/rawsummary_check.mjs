import assert from "node:assert/strict";
import { summarizeTrace } from "../rawsummary.mjs";
const first = {input:2000,filtered:2000,rest:2000,adc1:2094,adc2:2096,adc3:2095,seq:0xffffffff,flags:0};
const second = {...first,seq:0,input:2010,filtered:2005,adc1:2064,flags:35};
const third = {...first,seq:2,adc1:0,flags:192};
const s = summarizeTrace({rows:[first,second,third],trigger:1});
for (const part of ["Press at sample 1 via Intent Trigger","filtered 2000 → 2005","spread 32 counts","1 unverified","1 sequence","1 samples changed"])
  assert.ok(s.includes(part),s);
assert.match(summarizeTrace({rows:[third],trigger:255}), /no verified/);
assert.match(summarizeTrace({rows:[]}), /No samples/);
