import { describe, expect, it } from "vitest";
import {
  buildSchedule,
  generateUniqueMatches,
  getMatchKey,
  validatePlayers
} from "./badminton";

describe("validatePlayers", () => {
  it("trims names, drops blank lines, and rejects duplicate names", () => {
    const result = validatePlayers(" Alice \n\nBob\nAlice\nCara\nDan");

    expect(result.valid).toBe(false);
    expect(result.errors).toContain("Player names must be unique.");
  });

  it("requires between 4 and 12 unique players", () => {
    const tooFew = validatePlayers("Alice\nBob\nCara");
    const tooMany = validatePlayers(
      Array.from({ length: 13 }, (_, index) => `Player ${index + 1}`).join("\n")
    );

    expect(tooFew.valid).toBe(false);
    expect(tooFew.errors).toContain("Enter at least 4 players.");
    expect(tooMany.valid).toBe(false);
    expect(tooMany.errors).toContain("Enter no more than 12 players.");
  });
});

describe("generateUniqueMatches", () => {
  it("treats member order and side order as the same match", () => {
    const keyA = getMatchKey({
      teams: [
        ["Alice", "Bob"],
        ["Cara", "Dan"]
      ]
    });
    const keyB = getMatchKey({
      teams: [
        ["Dan", "Cara"],
        ["Bob", "Alice"]
      ]
    });

    expect(keyA).toEqual(keyB);
  });

  it("generates C(n,4) * 3 unique doubles matches", () => {
    expect(generateUniqueMatches(["Alice", "Bob", "Cara", "Dan"])).toHaveLength(3);
    expect(
      generateUniqueMatches(["Alice", "Bob", "Cara", "Dan", "Evan"])
    ).toHaveLength(15);
  });
});

describe("buildSchedule", () => {
  it("schedules every unique match exactly once", () => {
    const players = ["Alice", "Bob", "Cara", "Dan", "Evan"];
    const matches = generateUniqueMatches(players);
    const schedule = buildSchedule(players, matches);

    expect(schedule).toHaveLength(matches.length);
    expect(new Set(schedule.map((match) => match.match.key)).size).toBe(matches.length);
  });

  it("balances rest counts as tightly as possible", () => {
    const players = ["Alice", "Bob", "Cara", "Dan", "Evan", "Fran"];
    const schedule = buildSchedule(players, generateUniqueMatches(players));
    const restCounts = players.map(
      (player) => schedule.filter((match) => match.restingPlayers.includes(player)).length
    );

    expect(Math.max(...restCounts) - Math.min(...restCounts)).toBeLessThanOrEqual(1);
  });

  it("avoids exact partnership repeats in consecutive matches when alternatives exist", () => {
    const players = ["Alice", "Bob", "Cara", "Dan", "Evan"];
    const schedule = buildSchedule(players, generateUniqueMatches(players));

    for (let index = 1; index < schedule.length; index += 1) {
      const previousTeams = new Set(schedule[index - 1].match.teams.map((team) => team.join("+")));
      const currentTeams = schedule[index].match.teams.map((team) => team.join("+"));

      expect(currentTeams.some((team) => previousTeams.has(team))).toBe(false);
    }
  });
});
