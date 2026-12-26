import { test } from "node:test";
import assert from "node:assert/strict";
import { storedRecord } from "../src/stored-record.ts";
import { fakeStorage } from "./fake-storage.ts";

const count = (value: unknown): value is number => typeof value === "number";

test("a change is told in its own window and, by the storage's event, in the others", (t) => {
  const storage = fakeStorage(t);
  const page = new EventTarget();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: page,
  });
  t.after(() => Reflect.deleteProperty(globalThis, "window"));
  const elsewhere = (key: string) =>
    page.dispatchEvent(Object.assign(new Event("storage"), { key }));
  const record = storedRecord("mine", count);
  let told = 0;
  const stop = record.subscribe(() => (told += 1));
  record.write({ a: 1 });
  assert.equal(told, 1);
  storage.set("mine", JSON.stringify({ a: 1, b: 2 }));
  elsewhere("mine");
  assert.equal(told, 2);
  assert.deepEqual(record.read(), { a: 1, b: 2 });
  elsewhere("theirs");
  assert.equal(told, 2);
  stop();
  record.write({});
  elsewhere("mine");
  assert.equal(told, 2);
});

test("what is read is the same object while nothing changed, as React asks", (t) => {
  fakeStorage(t);
  const record = storedRecord("mine", count);
  assert.equal(record.read(), record.read());
  record.write({ a: 1 });
  assert.equal(record.read(), record.read());
});

test("without a storage a record is empty, and writing to it does no harm", () => {
  const record = storedRecord("mine", count);
  record.write({ a: 1 });
  assert.deepEqual(record.read(), {});
});
