// Runs the real service worker file against a stand-in browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const on = {},
  shown = [],
  opened = [];
let windows = [];
const self = {
  addEventListener: (name, fn) => (on[name] = fn),
  registration: { showNotification: async (title, o) => shown.push([title, o.body]) },
  clients: { matchAll: async () => windows, openWindow: async (url) => opened.push(url) },
};
vm.runInNewContext(readFileSync(new URL("../../web/public/sw.js", import.meta.url), "utf8"), { self, URL });
const fire = async (name, event) => {
  let work;
  on[name]({ ...event, waitUntil: (p) => (work = p) });
  await work;
};

await fire("push", { data: { json: () => ({ title: "LearnUp", body: "New alert: Attendance" }) } });
assert.deepEqual(shown, [["LearnUp", "New alert: Attendance"]]);
const tap = () => fire("notificationclick", { notification: { close() {} } });
await tap();
assert.deepEqual(opened, ["/alerts"]);
let went;
windows = [{ focus: async () => {}, navigate: async (url) => (went = url) }];
await tap();
assert.equal(went, "/alerts");
assert.equal(opened.length, 1);
console.log("Service worker checks passed");
