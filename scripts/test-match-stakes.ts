/**
 * Tests for the final-round match-stakes (rotation) layer.
 * Run: npm run test:stakes
 *
 * Replay a fixed final round as well as every recorded group pairing. The
 * adjustment must disappear after the game, even in a partly played group.
 */

import {
  classifyStakes,
  matchStakesDelta,
  getMatchStakes,
  getMatchStakesState,
  ROTATION_CAP,
  ROTATION_WEIGHT,
  DEFAULT_ROTATION_TENDENCY,
} from "../lib/prediction-engine/matchStakes";
import { predictMatch } from "../lib/prediction-engine/engine";
import { getCompletedFixture } from "../lib/prediction-engine/completedFixtures";
import { ALL_MATCH_RESULTS } from "../lib/seed/recorded-match-results";
import { GROUPS } from "../lib/seed/world-cup-2026-groups";

let pass = 0;
let fail = 0;
function ok(cond: boolean, msg: string) {
  if (cond) {
    pass++;
    console.log(`✅ ${msg}`);
  } else {
    fail++;
    console.log(`❌ ${msg}`);
  }
}

// Final-round pairing convention used in the synthetic tests: t0–t3 and t1–t2.
const FINAL: [string, string][] = [
  ["t0", "t3"],
  ["t1", "t2"],
];

console.log("— Pure classifier (synthetic groups) —");

// Comfortable secured leader (Argentina-type): 6 / 3 / 3 / 0, plays the bottom side.
ok(
  classifyStakes("t0", { t0: 6, t1: 3, t2: 3, t3: 0 }, FINAL) === "comfortable",
  "secured leader 3 clear, 1st still live → 'comfortable' (rotation)"
);

// Live race for first (France/Norway-type): two leaders level on 6 who PLAY each other.
ok(
  classifyStakes("t0", { t0: 6, t1: 6, t2: 0, t3: 0 }, [["t0", "t1"], ["t2", "t3"]]) ===
    "race-for-first",
  "two leaders level on 6 meeting each other → 'race-for-first' (full strength)"
);

// Clinched the group (uncatchable): 6 vs 1 / 1 / 0 → guaranteed first.
ok(
  classifyStakes("t0", { t0: 6, t1: 1, t2: 1, t3: 0 }, FINAL) === "settled-top",
  "leader uncatchable for 1st → 'settled-top' (rotation)"
);

// Still must get a result (not secured): mid-table scramble.
ok(
  classifyStakes("t0", { t0: 3, t1: 6, t2: 4, t3: 1 }, FINAL) === "must-play",
  "not yet guaranteed top-two → 'must-play' (full strength)"
);

// Gate: more than the final game remains → not modelled.
ok(
  classifyStakes("t0", { t0: 3, t1: 3, t2: 0, t3: 0 }, [
    ["t0", "t2"],
    ["t0", "t3"],
    ["t1", "t2"],
    ["t1", "t3"],
  ]) === "early",
  "two games left for the team → 'early' (no nudge)"
);

// Gate: group finished → done.
ok(classifyStakes("t0", { t0: 6, t1: 4, t2: 3, t3: 1 }, []) === "done", "no games left → 'done'");

console.log("\n— Nudge sizing —");
ok(matchStakesDelta("must-play") === 0, "'must-play' → 0 nudge");
ok(matchStakesDelta("race-for-first") === 0, "'race-for-first' → 0 nudge");
ok(matchStakesDelta("settled-top") < 0, "'settled-top' → negative nudge");
ok(matchStakesDelta("comfortable") < 0, "'comfortable' → negative nudge");
ok(
  Math.abs(matchStakesDelta("comfortable")) < Math.abs(matchStakesDelta("settled-top")),
  "comfortable is trimmed less than a fully-settled side"
);
ok(matchStakesDelta("settled-top") >= -ROTATION_CAP, "nudge never exceeds the cap");
ok(
  matchStakesDelta("settled-top", 0) === 0 && matchStakesDelta("settled-top", 1) < 0,
  "rotation tendency scales the nudge (0 → none, 1 → full)"
);
ok(ROTATION_WEIGHT["race-for-first"] === 0 && ROTATION_WEIGHT["settled-top"] === 1, "weights are sane");

console.log("\n— Engine contract —");
function checkPair(a: string, b: string) {
  const x = getMatchStakes(a, b);
  const y = getMatchStakes(b, a);
  const pred = predictMatch(a, b);
  return (
    x >= -ROTATION_CAP && x <= 0 && y >= -ROTATION_CAP && y <= 0 &&
    pred.eloBreakdown.a.matchStakesAdjustment === x &&
    pred.eloBreakdown.b.matchStakesAdjustment === y &&
    pred.factors.some((f) => f.label === "Match stakes (rotation risk)") === (x + y < 0)
  );
}

const pairs = GROUPS.flatMap(({ teams }) =>
  teams.flatMap((a, i) => teams.slice(i + 1).map((b) => [a, b] as const))
);
ok(pairs.length === 72, "all 12 groups contribute six fixtures");
ok(pairs.every(([a, b]) => checkPair(a, b) && checkPair(b, a)),
  "every fixture has bounded adjustments and matching factors in both orders");
ok(pairs.every(([a, b]) => !getCompletedFixture(a, b) ||
  (getMatchStakesState(a, b) === "done" && getMatchStakesState(b, a) === "done" &&
   getMatchStakes(a, b) === 0 && getMatchStakes(b, a) === 0)),
  "finished fixtures never inherit upcoming rotation risk");

// Replay in the standalone test process. Always restore the in-memory seed.
// The first four games produce a 6/3/3/0 table before the final round.
const original = ALL_MATCH_RESULTS.slice();
const { teams: [a, b, c, d], name: group } = GROUPS[0];
try {
  ALL_MATCH_RESULTS.splice(0, original.length,
    ...[[a, b], [a, c], [b, d], [c, d]].map(([teamA, teamB]) =>
      ({ group, teamA, teamB, scoreA: 1, scoreB: 0 }))
  );
  ok(getMatchStakesState(a, d) === "comfortable" &&
    getMatchStakes(a, d) === matchStakesDelta("comfortable") && getMatchStakes(d, a) === 0,
    "the leader rotates and the opponent does not");
  ok(getMatchStakesState(b, c) === "must-play" && getMatchStakes(b, c) === 0,
    "a contender still racing for qualification stays at full strength");
  ok(checkPair(a, d) && checkPair(d, a) && checkPair(b, c),
    "prediction breakdown and factor reflect the final round");
  ok(getMatchStakesState(a, b) === "done" && getMatchStakes(a, b) === 0 && checkPair(a, b),
    "an earlier result does not inherit the leader's final-round adjustment");
  ALL_MATCH_RESULTS.push({ group, teamA: d, teamB: a, scoreA: 0, scoreB: 0 });
  ok(getMatchStakesState(a, d) === "done" && getMatchStakes(a, d) === 0 && checkPair(a, d),
    "the rotation factor disappears as soon as the result lands");
} finally {
  ALL_MATCH_RESULTS.splice(0, ALL_MATCH_RESULTS.length, ...original);
}

console.log(`\nDefault rotation tendency: ${DEFAULT_ROTATION_TENDENCY}`);
console.log(`\n${fail === 0 ? "All match-stakes checks passed." : `${fail} CHECK(S) FAILED`}`);
if (fail > 0) process.exit(1);
