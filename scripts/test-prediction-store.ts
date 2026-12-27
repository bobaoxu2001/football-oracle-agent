import assert from "node:assert/strict";
import { test } from "node:test";
import { MongoClient } from "mongodb";
import { getMongoDb, getRecentPredictions, savePrediction } from "../lib/db/mongodb";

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
  await first.client.close();
});
