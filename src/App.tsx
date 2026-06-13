import { Clipboard, ListChecks, RefreshCw, Share2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./components/ui/tabs";
import {
  buildSchedule,
  generateUniqueMatches,
  type Match,
  type ScheduledMatch,
  validatePlayers
} from "./domain/badminton";
import { sharedSessionApi } from "./services/sharedSessions";

type MainTab = "players" | "schedule";
type ResultsTab = "schedule" | "matches";

interface Results {
  players: string[];
  matches: Match[];
  schedule: ScheduledMatch[];
}

interface SharedSessionView {
  token: string;
  expiresAt: string;
  shareUrl?: string;
}

const SAMPLE_PLAYERS = ["Alice", "Bob", "Cara", "Dan", "Evan"].join("\n");
const SHARED_SESSION_POLL_INTERVAL_MS = 5_000;

export function App() {
  const [rawPlayers, setRawPlayers] = useState(SAMPLE_PLAYERS);
  const [errors, setErrors] = useState<string[]>([]);
  const [results, setResults] = useState<Results | null>(null);
  const [mainTab, setMainTab] = useState<MainTab>("players");
  const [resultsTab, setResultsTab] = useState<ResultsTab>("schedule");
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const [playedMatchKeys, setPlayedMatchKeys] = useState<Set<string>>(() => new Set());
  const [sharedSession, setSharedSession] = useState<SharedSessionView | null>(null);
  const [shareStatus, setShareStatus] = useState<"idle" | "sharing" | "shared" | "failed">(
    "idle"
  );
  const [sharedLoadStatus, setSharedLoadStatus] = useState<"idle" | "loading" | "failed">(
    "idle"
  );
  const [sharedUpdateError, setSharedUpdateError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<"connected" | "reconnecting" | null>(null);

  const restCounts = useMemo(() => {
    if (!results) {
      return [];
    }

    return results.players.map((player) => ({
      player,
      count: results.schedule.filter((match) => match.restingPlayers.includes(player)).length
    }));
  }, [results]);

  useEffect(() => {
    const token = getSessionTokenFromUrl();

    if (token) {
      void loadSharedSession(token);
    }
  }, []);

  useEffect(() => {
    if (!sharedSession?.token) {
      setSyncStatus(null);
      return undefined;
    }

    const subscription = sharedSessionApi.subscribeToSession(
      sharedSession.token,
      () => {
        setSyncStatus("connected");
        void loadSharedSession(sharedSession.token, { silent: true });
      },
      setSyncStatus
    );

    return () => subscription.unsubscribe();
  }, [sharedSession?.token]);

  useEffect(() => {
    if (!sharedSession?.token || syncStatus !== "reconnecting") {
      return undefined;
    }

    const intervalId = window.setInterval(() => {
      void loadSharedSession(sharedSession.token, { silent: true });
    }, SHARED_SESSION_POLL_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [sharedSession?.token, syncStatus]);

  async function loadSharedSession(token: string, options?: { silent: boolean }) {
    if (!options?.silent) {
      setSharedLoadStatus("loading");
      setMainTab("schedule");
    }

    try {
      const snapshot = await sharedSessionApi.getSession(token);

      setErrors([]);
      setCopyStatus("idle");
      setShareStatus("shared");
      setSharedUpdateError(null);
      setResults({
        players: snapshot.players,
        matches: snapshot.schedule.map((scheduledMatch) => scheduledMatch.match),
        schedule: snapshot.schedule
      });
      setRawPlayers(snapshot.players.join("\n"));
      setPlayedMatchKeys(new Set(snapshot.playedMatchKeys));
      setSharedSession({
        token: snapshot.token,
        expiresAt: snapshot.expiresAt,
        shareUrl: getShareUrl(snapshot.token)
      });
      setMainTab("schedule");
      setResultsTab("schedule");
      setSharedLoadStatus("idle");
    } catch {
      if (!options?.silent) {
        setResults(null);
        setSharedSession(null);
        setSharedLoadStatus("failed");
      }
    }
  }

  function handleGenerate() {
    const validation = validatePlayers(rawPlayers);
    setCopyStatus("idle");
    setShareStatus("idle");
    setSharedUpdateError(null);
    setSharedSession(null);
    setSyncStatus(null);
    clearSessionTokenFromUrl();

    if (!validation.valid) {
      setErrors(validation.errors);
      setResults(null);
      setMainTab("players");
      return;
    }

    const matches = generateUniqueMatches(validation.players);
    const schedule = buildSchedule(validation.players, matches);

    setErrors([]);
    setResults({ players: validation.players, matches, schedule });
    setPlayedMatchKeys(new Set());
    setMainTab("schedule");
    setResultsTab("schedule");
  }

  async function handlePlayedChange(matchKey: string, played: boolean) {
    if (!sharedSession) {
      setPlayedMatchKeys((current) => updatePlayedKeys(current, matchKey, played));
      return;
    }

    const previous = new Set(playedMatchKeys);

    setSharedUpdateError(null);
    setPlayedMatchKeys((current) => updatePlayedKeys(current, matchKey, played));

    try {
      const update = await sharedSessionApi.setMatchPlayed({
        token: sharedSession.token,
        matchKey,
        played
      });

      setPlayedMatchKeys(new Set(update.playedMatchKeys));
    } catch {
      setPlayedMatchKeys(previous);
      setSharedUpdateError("Could not update the shared session.");
      return;
    }

    try {
      await sharedSessionApi.publishSessionChange(sharedSession.token);
    } catch {
      setSyncStatus("reconnecting");
    }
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

  async function handleCopySharedLink() {
    if (!sharedSession?.shareUrl) {
      return;
    }

    const copied = await copyText(sharedSession.shareUrl);

    if (copied) {
      setCopyStatus("copied");
      return;
    }

    setCopyStatus("failed");
  }

  async function handleCreateSharedSession() {
    if (!results) {
      return;
    }

    setShareStatus("sharing");
    setCopyStatus("idle");

    try {
      const created = await sharedSessionApi.createSession({
        players: results.players,
        schedule: results.schedule
      });

      setSharedSession(created);
      setShareStatus("shared");
      setSharedUpdateError(null);
      window.history.replaceState({}, "", `/?session=${encodeURIComponent(created.token)}`);
      await copyText(created.shareUrl);
    } catch {
      setShareStatus("failed");
    }
  }

  function handleBackToGenerator() {
    setSharedLoadStatus("idle");
    setShareStatus("idle");
    setSharedSession(null);
    setSharedUpdateError(null);
    setSyncStatus(null);
    setMainTab("players");
    clearSessionTokenFromUrl();
  }

  const sharedUntilText = sharedSession
    ? `Shared until ${formatSharedUntil(sharedSession.expiresAt)}`
    : null;

  return (
    <main className="app-shell">
      <header className="app-header">
        <h1>Badminton Doubles Generator</h1>
      </header>

      <section className="workspace" aria-label="Generator workspace">
        <Tabs
          className="main-tabs"
          onValueChange={(value) => setMainTab(value as MainTab)}
          value={mainTab}
        >
          <TabsList aria-label="Generator workflow" className="main-tabs-list">
            <TabsTrigger value="players">Players</TabsTrigger>
            <TabsTrigger value="schedule">Schedule</TabsTrigger>
          </TabsList>

          <TabsContent className="main-tab-content" value="players">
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
          </TabsContent>

          <TabsContent className="main-tab-content" value="schedule">
            <div className="results-panel">
              {sharedLoadStatus === "loading" ? (
                <div className="empty-state">
                  <ListChecks aria-hidden="true" />
                  <p>Loading shared session...</p>
                </div>
              ) : sharedLoadStatus === "failed" ? (
                <div className="empty-state">
                  <ListChecks aria-hidden="true" />
                  <p>This shared session is unavailable or expired.</p>
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={handleBackToGenerator}
                  >
                    Back to generator
                  </button>
                </div>
              ) : results ? (
                <>
                  <dl className="summary-list" aria-label="Generation summary">
                    <Metric label="Players" value={`${results.players.length} players`} />
                    <Metric
                      label="All Matches"
                      value={`${results.matches.length} unique matches`}
                    />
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
                      <div className="action-row">
                        <button
                          className="secondary-button"
                          type="button"
                          onClick={handleCopySchedule}
                        >
                          <Clipboard aria-hidden="true" />
                          <span>Copy schedule</span>
                        </button>
                        <button
                          className="secondary-button"
                          disabled={shareStatus === "sharing" || Boolean(sharedSession)}
                          type="button"
                          onClick={handleCreateSharedSession}
                        >
                          <Share2 aria-hidden="true" />
                          <span>
                            {sharedSession
                              ? "Shared"
                              : shareStatus === "sharing"
                                ? "Sharing..."
                                : "Share"}
                          </span>
                        </button>
                      </div>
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
                    {sharedUntilText ? <p className="status-text">{sharedUntilText}</p> : null}
                    {sharedSession?.shareUrl ? (
                      <div className="share-link-row">
                        <p className="share-link">{sharedSession.shareUrl}</p>
                        <button
                          className="secondary-button copy-link-button"
                          type="button"
                          onClick={() => void handleCopySharedLink()}
                        >
                          <Clipboard aria-hidden="true" />
                          <span>Copy link</span>
                        </button>
                      </div>
                    ) : null}
                    {shareStatus === "failed" ? (
                      <p className="status-text error-text">Could not create shared session.</p>
                    ) : null}
                    {sharedUpdateError ? (
                      <p className="status-text error-text">{sharedUpdateError}</p>
                    ) : null}
                    {syncStatus === "reconnecting" ? (
                      <p className="status-text muted-text">Live sync reconnecting.</p>
                    ) : null}
                  </div>

                  <Tabs
                    className="results-tabs"
                    onValueChange={(value) => setResultsTab(value as ResultsTab)}
                    value={resultsTab}
                  >
                    <TabsList aria-label="Results" className="results-tabs-list">
                      <TabsTrigger value="schedule">Schedule</TabsTrigger>
                      <TabsTrigger value="matches">All Matches</TabsTrigger>
                    </TabsList>

                    <TabsContent className="results-tab-content" value="schedule">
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
                                    void handlePlayedChange(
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
                    </TabsContent>

                    <TabsContent className="results-tab-content" value="matches">
                      <ol className="match-list compact" data-testid="all-matches">
                        {results.matches.map((match) => (
                          <li key={match.key}>{formatMatch(match)}</li>
                        ))}
                      </ol>
                    </TabsContent>
                  </Tabs>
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
          </TabsContent>
        </Tabs>
      </section>
    </main>
  );
}

function updatePlayedKeys(current: Set<string>, matchKey: string, played: boolean): Set<string> {
  const next = new Set(current);

  if (played) {
    next.add(matchKey);
  } else {
    next.delete(matchKey);
  }

  return next;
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

function formatSharedUntil(expiresAt: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Toronto"
  }).format(new Date(expiresAt));
}

function getSessionTokenFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get("session");
}

function getShareUrl(token: string): string {
  return `${window.location.origin}/?session=${encodeURIComponent(token)}`;
}

function clearSessionTokenFromUrl() {
  if (getSessionTokenFromUrl()) {
    window.history.replaceState({}, "", "/");
  }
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
