import assert from "node:assert/strict";
import { test } from "node:test";
import { MongoClient } from "mongodb";
import { mongoReadDeadline, getMongoDb, getRecentPredictions, savePrediction } from "../lib/db/mongodb";

test("predictions stay available without MongoDB", async () => {
  delete process.env.MONGODB_URI;
  assert.equal(await getMongoDb(), null);
  const prediction = {
    userQuery: "Offline prediction", intent: "match", teams: ["A", "B"],
    prediction: null, simulationResult: null, reasoningSteps: [], explanation: "",
    followUpContext: "", createdAt: new Date("2026-01-01T00:00:00Z"),
  };
  assert.equal(await savePrediction(prediction), "memory");
  assert.deepEqual(await getRecentPredictions(1), { source: "memory", items: [prediction] });
});

test("the driver accepts our pool options and reuses a single client", async (t) => {
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017";
  // Exercise the installed driver and application code without opening a socket.
  const connect = t.mock.method(MongoClient.prototype, "connect", async function (this: MongoClient) {
    return this;
  });
  const [first, second] = await Promise.all([getMongoDb(), getMongoDb()]);
  assert.ok(first && second);
  assert.equal(first.client, second.client);
  assert.equal(connect.mock.callCount(), 1);
  assert.equal(first.client.options.connectTimeoutMS, 8_000);
  assert.equal(first.client.options.socketTimeoutMS, 45_000);
  assert.equal(first.client.options.waitQueueTimeoutMS, 5_000);
  assert.equal(first.client.options.serverSelectionTimeoutMS, 8_000);
  await first.client.close();
});

test("a read deadline aborts the driver cursor before it can reach the network", async () => {
  assert.throws(() => mongoReadDeadline(0), RangeError);
  const client = new MongoClient("mongodb://127.0.0.1:27017");
  try {
    const options = mongoReadDeadline(5);
    assert.equal(options.maxTimeMS, 5);
    const cursor = client.db().collection("predictions").find({}, options);
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(options.signal.aborted, true);
    await assert.rejects(cursor.toArray(), { name: "TimeoutError" });
  } finally {
    await client.close();
  }
});
