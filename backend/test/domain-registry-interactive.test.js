import assert from "node:assert/strict";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import test from "node:test";
import { createDomainHunterController } from "../src/controllers/domain-hunter.controller.js";

test("a manual registry check uses the shared pacer and saves the original German label", async t => {
  const socket = t.mock.method(net, "createConnection", () => { throw new Error("Unexpected direct registry connection"); });
  syncBuiltinESMExports();
  t.after(() => { socket.mock.restore(); syncBuiltinESMExports(); });
  const calls = [];
  const writes = [];
  const {check} = createDomainHunterController({
    config: {},
    registryPacer: { async check(ascii) { calls.push(ascii); return true; } },
    domainAvailability: { async saveCheck(domain, available, checkedAt) { writes.push({domain, available, checkedAt}); } },
  });
  const result = await new Promise((resolve,reject) => check({body:{domain:"Wärmepumpe.ch"}}, {
    status() {return this;}, set(){return this;}, json:resolve,
  },reject));
  assert.deepEqual(calls,["xn--wrmepumpe-v2a.ch"]);
  assert.equal(result.data.available,true);
  assert.equal(writes[0].domain.label,"wärmepumpe");
});
