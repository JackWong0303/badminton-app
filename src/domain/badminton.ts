export type Team = readonly [string, string];

export interface MatchInput {
  teams: readonly [Team, Team];
}

export interface Match {
  key: string;
  teams: [Team, Team];
  players: string[];
}

export interface ScheduledMatch {
  match: Match;
  restingPlayers: string[];
}

export type ValidationResult =
  | { valid: true; players: string[]; errors: [] }
  | { valid: false; players: string[]; errors: string[] };

const PARTNERSHIP_REPEAT_PENALTY = 1_000_000;
const REST_RANGE_WEIGHT = 10_000;
const REST_SPREAD_WEIGHT = 500;
const PLAYER_STREAK_WEIGHT = 80;
const RECENT_PARTNERSHIP_WEIGHT = 35;
const RECENT_OPPONENT_WEIGHT = 8;

export function validatePlayers(rawInput: string): ValidationResult {
  const players = rawInput
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter(Boolean);
  const errors: string[] = [];
  const uniqueNames = new Set(players.map((name) => name.toLocaleLowerCase()));

  if (players.length < 4) {
    errors.push("Enter at least 4 players.");
  }

  if (players.length > 12) {
    errors.push("Enter no more than 12 players.");
  }

  if (uniqueNames.size !== players.length) {
    errors.push("Player names must be unique.");
  }

  return errors.length > 0
    ? { valid: false, players, errors }
    : { valid: true, players, errors: [] };
}

export function generateUniqueMatches(players: readonly string[]): Match[] {
  const matches = new Map<string, Match>();

  for (let a = 0; a < players.length - 3; a += 1) {
    for (let b = a + 1; b < players.length - 2; b += 1) {
      for (let c = b + 1; c < players.length - 1; c += 1) {
        for (let d = c + 1; d < players.length; d += 1) {
          const group = [players[a], players[b], players[c], players[d]];
          const pairings: Array<[Team, Team]> = [
            [
              [group[0], group[1]],
              [group[2], group[3]]
            ],
            [
              [group[0], group[2]],
              [group[1], group[3]]
            ],
            [
              [group[0], group[3]],
              [group[1], group[2]]
            ]
          ];

          for (const teams of pairings) {
            const normalizedTeams = normalizeTeams(teams);
            const key = getMatchKey({ teams: normalizedTeams });
            matches.set(key, {
              key,
              teams: normalizedTeams,
              players: [...normalizedTeams[0], ...normalizedTeams[1]].sort(compareNames)
            });
          }
        }
      }
    }
  }

  return [...matches.values()].sort((left, right) => left.key.localeCompare(right.key));
}

export function buildSchedule(
  players: readonly string[],
  matches: readonly Match[]
): ScheduledMatch[] {
  const unscheduled = new Map(matches.map((match) => [match.key, match]));
  const restCounts = new Map(players.map((player) => [player, 0]));
  const lastPlayedRound = new Map<string, number>();
  const lastPartnershipRound = new Map<string, number>();
  const lastOpponentRound = new Map<string, number>();
  const schedule: ScheduledMatch[] = [];

  while (unscheduled.size > 0) {
    const previous = schedule.at(-1);
    const candidates = [...unscheduled.values()].sort((left, right) => {
      const leftScore = scoreCandidate({
        candidate: left,
        players,
        previous,
        round: schedule.length,
        restCounts,
        lastPlayedRound,
        lastPartnershipRound,
        lastOpponentRound
      });
      const rightScore = scoreCandidate({
        candidate: right,
        players,
        previous,
        round: schedule.length,
        restCounts,
        lastPlayedRound,
        lastPartnershipRound,
        lastOpponentRound
      });

      return leftScore - rightScore || left.key.localeCompare(right.key);
    });
    const next = candidates[0];
    const restingPlayers = getRestingPlayers(players, next);
    const scheduledMatch = { match: next, restingPlayers };

    schedule.push(scheduledMatch);
    unscheduled.delete(next.key);

    for (const player of restingPlayers) {
      restCounts.set(player, (restCounts.get(player) ?? 0) + 1);
    }

    for (const player of next.players) {
      lastPlayedRound.set(player, schedule.length - 1);
    }

    for (const team of next.teams) {
      lastPartnershipRound.set(getTeamKey(team), schedule.length - 1);
    }

    for (const relation of getOpponentRelationKeys(next)) {
      lastOpponentRound.set(relation, schedule.length - 1);
    }
  }

  return schedule;
}

export function getMatchKey(match: MatchInput): string {
  return normalizeTeams(match.teams)
    .map(getTeamKey)
    .join(" vs ");
}

export function getTeamKey(team: Team): string {
  return [...team].sort(compareNames).join("+");
}

function normalizeTeams(teams: readonly [Team, Team]): [Team, Team] {
  const normalized = teams
    .map((team) => [...team].sort(compareNames) as [string, string])
    .sort((left, right) => getTeamKey(left).localeCompare(getTeamKey(right)));

  return [normalized[0], normalized[1]];
}

function getRestingPlayers(players: readonly string[], match: Match): string[] {
  const playing = new Set(match.players);

  return players.filter((player) => !playing.has(player));
}

function scoreCandidate({
  candidate,
  players,
  previous,
  round,
  restCounts,
  lastPlayedRound,
  lastPartnershipRound,
  lastOpponentRound
}: {
  candidate: Match;
  players: readonly string[];
  previous: ScheduledMatch | undefined;
  round: number;
  restCounts: Map<string, number>;
  lastPlayedRound: Map<string, number>;
  lastPartnershipRound: Map<string, number>;
  lastOpponentRound: Map<string, number>;
}): number {
  const nextRestCounts = new Map(restCounts);

  for (const player of getRestingPlayers(players, candidate)) {
    nextRestCounts.set(player, (nextRestCounts.get(player) ?? 0) + 1);
  }

  const restValues = players.map((player) => nextRestCounts.get(player) ?? 0);
  const minRest = Math.min(...restValues);
  const maxRest = Math.max(...restValues);
  const restAverage = restValues.reduce((total, count) => total + count, 0) / players.length;
  const restSpread = restValues.reduce(
    (total, count) => total + Math.abs(count - restAverage),
    0
  );
  const previousTeamKeys = new Set(
    previous?.match.teams.map((team) => getTeamKey(team)) ?? []
  );
  const partnershipRepeatCount = candidate.teams.filter((team) =>
    previousTeamKeys.has(getTeamKey(team))
  ).length;
  const playerStreakCount = candidate.players.filter(
    (player) => lastPlayedRound.get(player) === round - 1
  ).length;
  const recentPartnershipScore = candidate.teams.reduce((total, team) => {
    const lastSeen = lastPartnershipRound.get(getTeamKey(team));

    return total + getRecencyPenalty(round, lastSeen);
  }, 0);
  const recentOpponentScore = getOpponentRelationKeys(candidate).reduce((total, relation) => {
    const lastSeen = lastOpponentRound.get(relation);

    return total + getRecencyPenalty(round, lastSeen);
  }, 0);

  return (
    partnershipRepeatCount * PARTNERSHIP_REPEAT_PENALTY +
    (maxRest - minRest) * REST_RANGE_WEIGHT +
    restSpread * REST_SPREAD_WEIGHT +
    playerStreakCount * PLAYER_STREAK_WEIGHT +
    recentPartnershipScore * RECENT_PARTNERSHIP_WEIGHT +
    recentOpponentScore * RECENT_OPPONENT_WEIGHT
  );
}

function getOpponentRelationKeys(match: Match): string[] {
  const [leftTeam, rightTeam] = match.teams;
  const relations: string[] = [];

  for (const left of leftTeam) {
    for (const right of rightTeam) {
      relations.push([left, right].sort(compareNames).join("~"));
    }
  }

  return relations;
}

function getRecencyPenalty(currentRound: number, lastSeenRound: number | undefined): number {
  if (lastSeenRound === undefined) {
    return 0;
  }

  return 1 / (currentRound - lastSeenRound);
}

function compareNames(left: string, right: string): number {
  return left.localeCompare(right);
}
