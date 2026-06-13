import { Clipboard, ListChecks, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import {
  buildSchedule,
  generateUniqueMatches,
  type Match,
  type ScheduledMatch,
  validatePlayers
} from "./domain/badminton";

type ActiveTab = "schedule" | "matches";

interface Results {
  players: string[];
  matches: Match[];
  schedule: ScheduledMatch[];
}

const SAMPLE_PLAYERS = ["Alice", "Bob", "Cara", "Dan", "Evan"].join("\n");

export function App() {
  const [rawPlayers, setRawPlayers] = useState(SAMPLE_PLAYERS);
  const [errors, setErrors] = useState<string[]>([]);
  const [results, setResults] = useState<Results | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("schedule");
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [playedMatchKeys, setPlayedMatchKeys] = useState<Set<string>>(() => new Set());

  const restCounts = useMemo(() => {
    if (!results) {
      return [];
    }

    return results.players.map((player) => ({
      player,
      count: results.schedule.filter((match) => match.restingPlayers.includes(player)).length
    }));
  }, [results]);

  function handleGenerate() {
    const validation = validatePlayers(rawPlayers);
    setCopyStatus("idle");

    if (!validation.valid) {
      setErrors(validation.errors);
      setResults(null);
      return;
    }

    const matches = generateUniqueMatches(validation.players);
    const schedule = buildSchedule(validation.players, matches);

    setErrors([]);
    setResults({ players: validation.players, matches, schedule });
    setPlayedMatchKeys(new Set());
    setActiveTab("schedule");
  }

  function handlePlayedChange(matchKey: string, played: boolean) {
    setPlayedMatchKeys((current) => {
      const next = new Set(current);

      if (played) {
        next.add(matchKey);
      } else {
        next.delete(matchKey);
      }

      return next;
    });
  }

  async function handleCopySchedule() {
    if (!results) {
      return;
    }

    const copied = await copyText(formatScheduleText(results));

    if (copied) {
      setCopyStatus("copied");
      return;
    }

    setCopyStatus("failed");
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <h1>Badminton Doubles Generator</h1>
      </header>

      <section className="workspace" aria-label="Generator workspace">
        <div className="input-panel">
          <div className="panel-header">
            <h2>Players</h2>
            <button className="icon-button" type="button" onClick={() => setRawPlayers("")}>
              <RefreshCw aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>

          <label className="field-label" htmlFor="player-names">
            Player names
          </label>
          <textarea
            id="player-names"
            value={rawPlayers}
            onChange={(event) => setRawPlayers(event.target.value)}
            spellCheck={false}
          />

          {errors.length > 0 ? (
            <div className="error-box" role="alert">
              {errors.map((error) => (
                <p key={error}>{error}</p>
              ))}
            </div>
          ) : null}

          <button className="primary-button" type="button" onClick={handleGenerate}>
            <ListChecks aria-hidden="true" />
            <span>Generate</span>
          </button>
        </div>

        <div className="results-panel">
          {results ? (
            <>
              <dl className="summary-list" aria-label="Generation summary">
                <Metric label="Players" value={`${results.players.length} players`} />
                <Metric label="All Matches" value={`${results.matches.length} unique matches`} />
                <Metric
                  label="Schedule"
                  value={`${results.schedule.length} scheduled matches`}
                />
                <Metric
                  label="Played"
                  value={`Played: ${playedMatchKeys.size} / ${results.schedule.length}`}
                />
              </dl>

              <div className="rest-summary" aria-label="Rest counts">
                <div className="section-heading">
                  <h2>Rest Rotation</h2>
                  <button className="secondary-button" type="button" onClick={handleCopySchedule}>
                    <Clipboard aria-hidden="true" />
                    <span>Copy schedule</span>
                  </button>
                </div>
                <div className="rest-list">
                  {restCounts.map(({ player, count }) => (
                    <span key={player}>
                      {player}: {count}
                    </span>
                  ))}
                </div>
                {copyStatus === "copied" ? <p className="status-text">Copied.</p> : null}
                {copyStatus === "failed" ? (
                  <p className="status-text error-text">Copy failed.</p>
                ) : null}
              </div>

              <div className="tabs" role="tablist" aria-label="Results">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "schedule"}
                  className={activeTab === "schedule" ? "active" : ""}
                  onClick={() => setActiveTab("schedule")}
                >
                  Schedule
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "matches"}
                  className={activeTab === "matches" ? "active" : ""}
                  onClick={() => setActiveTab("matches")}
                >
                  All Matches
                </button>
              </div>

              {activeTab === "schedule" ? (
                <ol className="match-list">
                  {results.schedule.map((scheduledMatch, index) => {
                    const matchNumber = index + 1;
                    const isPlayed = playedMatchKeys.has(scheduledMatch.match.key);

                    return (
                      <li
                        className={`schedule-item${isPlayed ? " played" : ""}`}
                        key={scheduledMatch.match.key}
                      >
                        <div className="schedule-row">
                          <input
                            aria-label={`Mark Match ${matchNumber} as played`}
                            checked={isPlayed}
                            className="played-checkbox"
                            type="checkbox"
                            onChange={(event) =>
                              handlePlayedChange(
                                scheduledMatch.match.key,
                                event.target.checked
                              )
                            }
                          />
                          <strong>Match {matchNumber}</strong>
                          <div className="match-teams">
                            <span className="team-name">
                              {formatTeam(scheduledMatch.match.teams[0])}
                            </span>
                            <span className="versus">vs</span>
                            <span className="team-name">
                              {formatTeam(scheduledMatch.match.teams[1])}
                            </span>
                          </div>
                        </div>
                        <small>
                          Resting:{" "}
                          {scheduledMatch.restingPlayers.length > 0
                            ? scheduledMatch.restingPlayers.join(", ")
                            : "None"}
                        </small>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <ol className="match-list compact" data-testid="all-matches">
                  {results.matches.map((match) => (
                    <li key={match.key}>{formatMatch(match)}</li>
                  ))}
                </ol>
              )}
            </>
          ) : (
            <div className="empty-state">
              <ListChecks aria-hidden="true" />
              <p>
                Add 4-12 players and generate to see every unique match plus the
                recommended order.
              </p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function formatMatch(match: Match): string {
  return `${match.teams[0].join(" + ")} vs ${match.teams[1].join(" + ")}`;
}

function formatTeam(team: Match["teams"][number]): string {
  return team.join(" + ");
}

function formatScheduleText(results: Results): string {
  const rows = results.schedule.map((scheduledMatch, index) => {
    const resting =
      scheduledMatch.restingPlayers.length > 0
        ? scheduledMatch.restingPlayers.join(", ")
        : "None";

    return `Match ${index + 1}: ${formatMatch(scheduledMatch.match)} | Resting: ${resting}`;
  });

  return [
    "Badminton doubles schedule",
    `Players: ${results.players.join(", ")}`,
    `Unique matches: ${results.matches.length}`,
    "",
    ...rows
  ].join("\n");
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the selection-based fallback for restricted browser contexts.
  }

  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.setAttribute("readonly", "");
  textArea.style.position = "fixed";
  textArea.style.top = "-1000px";
  textArea.style.left = "-1000px";
  document.body.appendChild(textArea);
  textArea.select();

  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textArea);
  }
}
