<script lang="ts">
  import { onMount } from "svelte";
  import { fade, scale } from "svelte/transition";
  import type { RealtimeChannel, User } from "@supabase/supabase-js";
  import {
    CANVAS_WIDTH,
    CANVAS_HEIGHT,
    createInitialState,
    flap,
    tick,
    type GameState,
  } from "./game/engine";
  import { render } from "./game/renderer";
  import { resumeAudio, playFlap, playScore, playHit, playDie, playMedal } from "./game/sound";
  import StartScreen from "./components/StartScreen.svelte";
  import GameOverScreen from "./components/GameOverScreen.svelte";
  import CharacterSelectScreen from "./components/CharacterSelectScreen.svelte";
  import MultiplayerPanel from "./components/MultiplayerPanel.svelte";
  import { getSelectedCharacter, setSelectedCharacter, CHARACTERS, type CharacterPalette } from "./game/characters";
  import { supabase, supabaseConfigError } from "./lib/supabase";
  import {
    broadcastRaceSnapshot,
    broadcastRaceStart,
    connectToRace,
    createRaceCode,
    normalizeRaceCode,
    type RacePlayer,
    type RaceSnapshot,
  } from "./lib/race";

  const HIGH_SCORE_KEY = "flappy-high-score";

  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D;

  let state: GameState = createInitialState();
  let pipeId = 0;
  let animFrame = 0;

  let score = 0;
  let isDead = false;
  let hasStarted = false;
  let highScore = 0;
  let isNewHigh = false;
  let isPaused = false;
  let soundEnabled = true;
  let showCharSelect = false;
  let multiplayerOpen = false;
  let selectedCharacter: CharacterPalette = CHARACTERS[0];
  let user: User | null = null;
  let authLoading = true;
  let isSigningIn = false;
  let authError = "";
  let raceError = "";
  let raceCode: string | null = null;
  let raceChannel: RealtimeChannel | null = null;
  let raceConnectionStatus: "idle" | "connecting" | "connected" = "idle";
  let racePlayers: RacePlayer[] = [];
  let raceSnapshots: RaceSnapshot[] = [];
  let raceStartAt: number | null = null;
  let joinCode = "";
  let lastRaceBroadcastAt = 0;
  let raceOpponents: { player: RacePlayer; snapshot: RaceSnapshot | undefined }[] = [];

  $: raceOpponents = racePlayers
    .filter((player) => player.userId !== user?.id)
    .map((player) => ({
      player,
      snapshot: raceSnapshots.find((snapshot) => snapshot.userId === player.userId),
    }));


  function handleInput() {
    if (state.isDead || isPaused) return;
    if (raceCode && (raceStartAt === null || Date.now() < raceStartAt)) return;
    resumeAudio();
    if (!state.hasStarted) hasStarted = true;
    state = flap(state);
    if (soundEnabled) playFlap();
  }

  function reset() {
    if (raceCode) {
      void leaveRace();
      return;
    }
    resetGameState();
  }

  function resetGameState() {
    state = createInitialState();
    pipeId = 0;
    score = 0;
    isDead = false;
    hasStarted = false;
    isNewHigh = false;
    isPaused = false;
  }

  function displayNameFor(player: User): string {
    const metadataName =
      player.user_metadata?.user_name ?? player.user_metadata?.preferred_username;
    return typeof metadataName === "string" && metadataName.length > 0
      ? metadataName.slice(0, 32)
      : player.email?.slice(0, 32) ?? "Player";
  }

  function setRaceStart(startedAt: number) {
    if (
      raceStartAt !== null ||
      state.hasStarted ||
      !Number.isFinite(startedAt) ||
      startedAt < Date.now() - 5000 ||
      startedAt > Date.now() + 30_000
    ) {
      return;
    }

    raceStartAt = startedAt;
    resetGameState();
    multiplayerOpen = false;
  }

  async function connectToRoom(code: string) {
    if (!supabase || !user) return;

    if (raceChannel) {
      const previousChannel = raceChannel;
      raceChannel = null;
      try {
        const removed = await supabase.removeChannel(previousChannel);
        if (removed !== "ok") {
          raceError = `Could not leave the previous room (${removed}).`;
          return;
        }
      } catch (error) {
        raceError = `Could not leave the previous room: ${error instanceof Error ? error.message : String(error)}`;
        return;
      }
    }

    raceError = "";
    raceCode = code;
    raceConnectionStatus = "connecting";
    racePlayers = [];
    raceSnapshots = [];
    raceStartAt = null;
    lastRaceBroadcastAt = 0;
    raceChannel = connectToRace(supabase, code, user, displayNameFor(user), {
      onPlayers: (players) => {
        racePlayers = players;
        raceSnapshots = raceSnapshots.filter((snapshot) =>
          players.some((player) => player.userId === snapshot.userId),
        );
      },
      onSnapshot: (snapshot) => {
        if (snapshot.userId === user?.id) return;
        raceSnapshots = [
          ...raceSnapshots.filter((existing) => existing.userId !== snapshot.userId),
          snapshot,
        ];
      },
      onStart: setRaceStart,
      onStatus: (status) => {
        raceConnectionStatus = status === "closed" ? "idle" : status;
      },
      onError: (message) => {
        raceError = message;
      },
    });

    const url = new URL(window.location.href);
    url.searchParams.set("race", code);
    window.history.replaceState({}, "", url);
  }

  function createRoom() {
    const code = createRaceCode();
    joinCode = code;
    void connectToRoom(code);
  }

  function joinRoom(value: string) {
    const code = normalizeRaceCode(value);
    if (!code) {
      raceError = "Enter a valid 32-character invite code or a Flappy Bird invite link.";
      return;
    }
    joinCode = code;
    void connectToRoom(code);
  }

  async function startRace() {
    if (!raceChannel || raceConnectionStatus !== "connected" || racePlayers.length < 2) return;

    const startedAt = Date.now() + 2500;
    try {
      await broadcastRaceStart(raceChannel, startedAt);
      setRaceStart(startedAt);
    } catch (error) {
      raceError = `Could not start the race: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  async function leaveRace() {
    const channel = raceChannel;
    raceChannel = null;
    raceCode = null;
    raceConnectionStatus = "idle";
    racePlayers = [];
    raceSnapshots = [];
    raceStartAt = null;
    multiplayerOpen = false;
    resetGameState();

    const url = new URL(window.location.href);
    url.searchParams.delete("race");
    window.history.replaceState({}, "", url);

    if (channel && supabase) {
      try {
        const removed = await supabase.removeChannel(channel);
        if (removed !== "ok") {
          raceError = `Could not leave the room cleanly (${removed}).`;
          multiplayerOpen = true;
        }
      } catch (error) {
        raceError = `Could not leave the room cleanly: ${error instanceof Error ? error.message : String(error)}`;
        multiplayerOpen = true;
      }
    }
  }

  async function signInWithGithub() {
    if (!supabase) return;

    isSigningIn = true;
    authError = "";
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "github",
        options: { redirectTo: window.location.href },
      });

      if (error) {
        authError = error.message;
        isSigningIn = false;
      }
    } catch (error) {
      authError = error instanceof Error ? error.message : String(error);
      isSigningIn = false;
    }
  }

  async function signOut() {
    try {
      await leaveRace();
      if (!supabase) return;

      const { error } = await supabase.auth.signOut();
      if (error) authError = error.message;
    } catch (error) {
      authError = error instanceof Error ? error.message : String(error);
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (multiplayerOpen) {
      if (e.code === "Escape") {
        e.preventDefault();
        multiplayerOpen = false;
      }
      return;
    }
    if (showCharSelect) {
      if (e.code === "Escape") {
        e.preventDefault();
        showCharSelect = false;
      }
      return;
    }
    if (e.code === "Space" || e.code === "ArrowUp") {
      e.preventDefault();
      if (state.isDead) {
        reset();
        return;
      }
      handleInput();
    } else if (e.code === "KeyP" || e.code === "Escape") {
      e.preventDefault();
      if (hasStarted && !isDead && !raceCode) isPaused = !isPaused;
    } else if (e.code === "KeyM") {
      e.preventDefault();
      soundEnabled = !soundEnabled;
    } else if (e.code === "Enter" && isDead) {
      e.preventDefault();
      reset();
    }
  }

  function handleCanvasPointer(e: PointerEvent) {
    e.preventDefault();
    handleInput();
  }

  onMount(() => {
    const saved = localStorage.getItem(HIGH_SCORE_KEY);
    if (saved) highScore = parseInt(saved, 10) || 0;

    const savedSound = localStorage.getItem("flappy-sound");
    if (savedSound !== null) soundEnabled = savedSound === "true";

    selectedCharacter = getSelectedCharacter();

    let authSubscription: { unsubscribe: () => void } | null = null;
    if (supabase) {
      const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        user = session?.user ?? null;
        authLoading = false;
      });
      authSubscription = data.subscription;

      void supabase.auth.getSession().then(
        ({ data: sessionData, error }) => {
          if (error) authError = error.message;
          user = sessionData.session?.user ?? null;
          authLoading = false;
        },
        (error: unknown) => {
          authError = error instanceof Error ? error.message : String(error);
          authLoading = false;
        },
      );

      const inviteCode = new URLSearchParams(window.location.search).get("race");
      if (inviteCode) {
        joinCode = inviteCode;
        multiplayerOpen = true;
      }
    } else {
      authLoading = false;
    }

    ctx = canvas.getContext("2d")!;

    const loop = () => {
      if (!isPaused) {
        if (raceStartAt !== null && !state.hasStarted && Date.now() >= raceStartAt) {
          state = flap(state);
          hasStarted = true;
        }

        const previousState = state;
        const { state: next } = tick(state, pipeId);

        if (next.score !== previousState.score) {
          score = next.score;
          if (soundEnabled) playScore();

          if (next.score > highScore) {
            highScore = next.score;
            isNewHigh = true;
            localStorage.setItem(HIGH_SCORE_KEY, String(next.score));
          }
        }

        if (next.hasStarted && !previousState.hasStarted) hasStarted = true;

        if (next.isDead && !previousState.isDead) {
          isDead = true;
          if (soundEnabled) {
            playHit();
            setTimeout(() => playDie(), 80);
          }
          if (isNewHigh && soundEnabled) setTimeout(() => playMedal(), 400);
        }

        state = next;

        if (
          raceChannel &&
          raceCode &&
          raceConnectionStatus === "connected" &&
          next.hasStarted &&
          Date.now() - lastRaceBroadcastAt >= 100
        ) {
          lastRaceBroadcastAt = Date.now();
          const snapshot: RaceSnapshot = {
            userId: user?.id ?? "",
            displayName: user ? displayNameFor(user) : "Player",
            score: next.score,
            isDead: next.isDead,
            hasStarted: next.hasStarted,
            birdY: next.birdY,
            updatedAt: lastRaceBroadcastAt,
          };
          const channel = raceChannel;
          void broadcastRaceSnapshot(channel, snapshot).catch((error: unknown) => {
            raceError = `Could not sync race state: ${error instanceof Error ? error.message : String(error)}`;
          });
        }
      }

      render(ctx, state, selectedCharacter);
      animFrame = requestAnimationFrame(loop);
    };

    animFrame = requestAnimationFrame(loop);

    window.addEventListener("keydown", handleKeydown);

    return () => {
      cancelAnimationFrame(animFrame);
      window.removeEventListener("keydown", handleKeydown);
      authSubscription?.unsubscribe();
      if (raceChannel && supabase) void supabase.removeChannel(raceChannel);
    };
  });

  function openMultiplayer() {
    multiplayerOpen = true;
    authError = "";
    raceError = "";
  }

  function openCharSelect() {
    showCharSelect = true;
  }

  function closeCharSelect() {
    showCharSelect = false;
  }

  function handleCharSelect(id: string) {
    setSelectedCharacter(id);
    selectedCharacter = CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
    showCharSelect = false;
  }

  function toggleSound() {
    soundEnabled = !soundEnabled;
    localStorage.setItem("flappy-sound", String(soundEnabled));
  }

  function togglePause() {
    if (hasStarted && !isDead && !raceCode) isPaused = !isPaused;
  }
</script>

<div class="outer">
  <div class="game-wrapper">
    <!-- Top bar -->
    <div class="top-bar">
      <button class="icon-btn" on:click={toggleSound} aria-label="Toggle sound">
        {#if soundEnabled}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
        {:else}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>
        {/if}
      </button>

      {#if raceCode}
        <button class="room-indicator" on:click={() => (multiplayerOpen = true)}>
          {raceConnectionStatus === "connected" ? "LIVE RACE" : "CONNECTING"}
        </button>
      {/if}

      {#if hasStarted && !isDead && !isPaused}
        <div class="live-score" transition:fade={{ duration: 200 }}>
          <span class="live-score-number">{score}</span>
        </div>
      {/if}

      <button
        class="icon-btn"
        on:click={togglePause}
        aria-label="Toggle pause"
        disabled={!hasStarted || isDead || Boolean(raceCode)}
      >
        {#if isPaused}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
        {:else}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
        {/if}
      </button>
    </div>

    {#if raceCode}
      <div class="race-scorebar" aria-live="polite">
        {#if raceOpponents.length === 0}
          <span>Waiting for another player…</span>
        {:else}
          {#each raceOpponents as opponent (opponent.player.userId)}
            <span>
              {opponent.player.displayName}: <strong>{opponent.snapshot?.score ?? "—"}</strong>
              {#if opponent.snapshot?.isDead}<em>finished</em>{:else if opponent.snapshot?.hasStarted}<em>playing</em>{:else}<em>ready</em>{/if}
            </span>
          {/each}
        {/if}
      </div>
    {/if}

    <!-- Game canvas -->
    <div class="game-container">
      <canvas
        bind:this={canvas}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        class="game-canvas"
        on:pointerdown={handleCanvasPointer}
      ></canvas>

      {#if !hasStarted && !isDead && !showCharSelect && !multiplayerOpen}
        <div class="overlay" transition:fade={{ duration: 200 }}>
          <StartScreen
            highScore={highScore}
            character={selectedCharacter}
            onOpenCharacterSelect={openCharSelect}
            onOpenMultiplayer={openMultiplayer}
          />
        </div>
      {/if}

      {#if multiplayerOpen}
        <div class="overlay multiplayer-overlay" transition:fade={{ duration: 200 }}>
          <MultiplayerPanel
            {user}
            {authLoading}
            configError={supabaseConfigError}
            {authError}
            isSigningIn={isSigningIn}
            roomCode={raceCode}
            {joinCode}
            inviteUrl={raceCode ? `${window.location.origin}${window.location.pathname}?race=${raceCode}` : ""}
            connectionStatus={raceConnectionStatus}
            players={racePlayers}
            raceStarted={raceStartAt !== null}
            {raceError}
            onClose={() => (multiplayerOpen = false)}
            onSignIn={signInWithGithub}
            onSignOut={signOut}
            onCreateRace={createRoom}
            onJoinRace={joinRoom}
            onStartRace={startRace}
            onLeaveRace={leaveRace}
          />
        </div>
      {/if}

      {#if showCharSelect}
        <div class="overlay" transition:fade={{ duration: 200 }}>
          <CharacterSelectScreen
            selectedId={selectedCharacter.id}
            onSelect={handleCharSelect}
            onBack={closeCharSelect}
          />
        </div>
      {/if}

      {#if isDead && !raceCode}
        <div class="overlay" transition:fade={{ duration: 300 }}>
          <div on:click={reset} role="button" tabindex="0" on:keydown={(e) => e.key === "Enter" && reset()}>
            <GameOverScreen {score} {highScore} {isNewHigh} />
          </div>
        </div>
      {/if}

      {#if isDead && raceCode}
        <div class="overlay" transition:fade={{ duration: 300 }}>
          <div class="race-result-card">
            <GameOverScreen {score} {highScore} {isNewHigh} showPlayAgain={false} />
            <div class="race-result-message">
              {#if raceOpponents.length === 0}
                <p>Your opponent disconnected.</p>
              {:else if raceOpponents.some((opponent) => !opponent.snapshot?.isDead)}
                <p>Waiting for your opponent to finish…</p>
              {:else if raceOpponents.every((opponent) => opponent.snapshot && opponent.snapshot.score <= score)}
                <p>You won the race!</p>
              {:else}
                <p>Race finished.</p>
              {/if}
              <button on:click={leaveRace}>Leave race</button>
            </div>
          </div>
        </div>
      {/if}

      {#if isPaused}
        <div class="overlay" transition:fade={{ duration: 200 }}>
          <div class="pause-card" in:scale={{ duration: 250, start: 0.8 }}>
            <h2 class="pause-title">Paused</h2>
            <p class="pause-hint">Press P to resume</p>
          </div>
        </div>
      {/if}
    </div>

    <!-- Footer hint -->
    <div class="footer-hint">
      <span>P to pause</span>
      <span>M to mute</span>
      <span>Enter to restart</span>
    </div>
  </div>
</div>

<style>
  .outer {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    background: linear-gradient(160deg, #1a3050 0%, #2a4d6e 50%, #1d3a5c 100%);
    padding: 16px;
  }

  .outer::before {
    content: "";
    position: fixed;
    inset: 0;
    background: radial-gradient(circle at 50% 30%, rgba(78, 192, 202, 0.08) 0%, transparent 60%);
    pointer-events: none;
  }

  .game-wrapper {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }

  .top-bar {
    width: 400px;
    max-width: 100vw;
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 36px;
    padding: 0 4px;
  }

  .icon-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    background: rgba(255, 255, 255, 0.1);
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 10px;
    color: rgba(255, 255, 255, 0.8);
    cursor: pointer;
    transition: all 0.15s ease;
    backdrop-filter: blur(4px);
  }

  .icon-btn:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.18);
    color: #fff;
    transform: translateY(-1px);
  }

  .icon-btn:active:not(:disabled) {
    transform: scale(0.92);
  }

  .icon-btn:disabled {
    opacity: 0.3;
    cursor: default;
  }

  .live-score {
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .room-indicator {
    padding: 6px 9px;
    border: 1px solid rgba(255, 255, 255, 0.2);
    border-radius: 8px;
    background: rgba(66, 185, 133, 0.22);
    color: #d7ffe9;
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.7px;
    cursor: pointer;
  }

  .race-scorebar {
    display: flex;
    justify-content: center;
    gap: 16px;
    max-width: 400px;
    color: rgba(255, 255, 255, 0.82);
    font-size: 11px;
  }

  .race-scorebar strong {
    color: #f7d51d;
    font-size: 13px;
  }

  .race-scorebar em {
    margin-left: 4px;
    color: rgba(255, 255, 255, 0.5);
    font-size: 9px;
    font-style: normal;
    text-transform: uppercase;
  }

  .live-score-number {
    font-size: 38px;
    font-weight: 800;
    color: #fff;
    text-shadow: 0 2px 0 rgba(0, 0, 0, 0.25), 0 4px 12px rgba(0, 0, 0, 0.4);
    line-height: 1;
  }

  .game-container {
    position: relative;
    width: 400px;
    height: 600px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 100px);
    aspect-ratio: 400 / 600;
    border-radius: 20px;
    overflow: hidden;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.08);
  }

  .game-canvas {
    display: block;
    width: 100%;
    height: 100%;
    cursor: pointer;
    image-rendering: auto;
    touch-action: none;
  }

  .overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.3);
    backdrop-filter: blur(3px);
  }

  .multiplayer-overlay {
    z-index: 3;
  }

  .race-result-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    max-height: 100%;
    overflow-y: auto;
  }

  .race-result-message {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    color: #fff;
    font-size: 14px;
    font-weight: 700;
    text-align: center;
  }

  .race-result-message button {
    padding: 9px 18px;
    border: 1px solid rgba(255, 255, 255, 0.45);
    border-radius: 9px;
    background: rgba(31, 54, 74, 0.8);
    color: #fff;
    font-weight: 700;
    cursor: pointer;
  }

  .pause-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    background: rgba(255, 255, 255, 0.95);
    border-radius: 16px;
    padding: 28px 48px;
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3);
  }

  .pause-title {
    font-size: 24px;
    font-weight: 800;
    color: #e8861c;
    letter-spacing: 1px;
    margin: 0;
  }

  .pause-hint {
    font-size: 13px;
    color: #999;
    font-weight: 500;
    margin: 0;
  }

  .footer-hint {
    display: flex;
    gap: 16px;
    font-size: 11px;
    color: rgba(255, 255, 255, 0.3);
    font-weight: 500;
    letter-spacing: 0.5px;
  }

  @media (max-width: 420px) {
    .top-bar {
      width: 100%;
    }

    .footer-hint {
      font-size: 10px;
      gap: 12px;
    }
  }
</style>
