<script lang="ts">
  import type { User } from "@supabase/supabase-js";
  import type { RacePlayer } from "../lib/race";

  export let user: User | null = null;
  export let authLoading = false;
  export let configError: string | null = null;
  export let authError = "";
  export let isSigningIn = false;
  export let roomCode: string | null = null;
  export let joinCode = "";
  export let inviteUrl = "";
  export let connectionStatus: "idle" | "connecting" | "connected" = "idle";
  export let players: RacePlayer[] = [];
  export let raceStarted = false;
  export let raceError = "";
  export let onClose: () => void;
  export let onSignIn: () => void;
  export let onSignOut: () => void;
  export let onCreateRace: () => void;
  export let onJoinRace: (code: string) => void;
  export let onStartRace: () => void;
  export let onLeaveRace: () => void;

  let roomInput = "";
  let copyMessage = "";

  $: if (joinCode && !roomInput) roomInput = joinCode;
  $: displayName =
    user?.user_metadata?.user_name ??
    user?.user_metadata?.preferred_username ??
    user?.email ??
    "Player";
  $: canStart = connectionStatus === "connected" && players.length > 1 && !raceStarted;

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      copyMessage = "Invite link copied.";
    } catch (error) {
      copyMessage = `Could not copy invite link: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  function joinRoom() {
    onJoinRace(roomInput);
  }
</script>

<section class="panel" aria-labelledby="multiplayer-title">
  <button class="close" type="button" on:click={onClose} aria-label="Close multiplayer panel">×</button>
  <p class="eyebrow">ONLINE MODE</p>
  <h2 id="multiplayer-title">Race a friend</h2>
  <p class="intro">Play separate rounds together and follow each other's score live.</p>

  {#if configError}
    <div class="notice error" role="alert">
      <strong>Supabase isn't configured yet.</strong>
      <span>{configError}</span>
    </div>
  {:else if authLoading}
    <p class="status">Checking your session…</p>
  {:else if !user}
    <button class="primary" type="button" on:click={onSignIn} disabled={isSigningIn}>
      {isSigningIn ? "Opening GitHub…" : "Continue with GitHub"}
    </button>
    <p class="fine-print">GitHub sign-in creates your game account on first use.</p>
  {:else}
    <div class="user-row">
      <span>Signed in as <strong>{displayName}</strong></span>
      <button class="text-button" type="button" on:click={onSignOut}>Sign out</button>
    </div>

    {#if roomCode}
      <div class="room-card">
        <p class="room-label">INVITE CODE</p>
        <code>{roomCode}</code>
        <button class="secondary copy-button" type="button" on:click={copyInvite}>Copy invite link</button>
        {#if copyMessage}<p class="fine-print" role="status">{copyMessage}</p>{/if}

        <div class="players">
          <div class="players-heading">
            <strong>Players</strong>
            <span>{connectionStatus === "connected" ? "Live" : connectionStatus}</span>
          </div>
          {#each players as player (player.userId)}
            <div class="player-row">
              <span class="online-dot"></span>
              <span>{player.displayName}{player.userId === user.id ? " (you)" : ""}</span>
            </div>
          {:else}
            <p class="fine-print">Connecting to the room…</p>
          {/each}
        </div>

        {#if raceStarted}
          <p class="status" role="status">Race in progress — close this panel to play.</p>
        {:else}
          <button class="primary" type="button" on:click={onStartRace} disabled={!canStart}>
            {players.length < 2 ? "Waiting for a friend…" : "Start race"}
          </button>
        {/if}
        <button class="text-button leave-button" type="button" on:click={onLeaveRace}>Leave room</button>
      </div>
    {:else}
      <button class="primary" type="button" on:click={onCreateRace}>Create invite room</button>
      <div class="divider"><span>or join with a code/link</span></div>
      <label class="sr-only" for="room-code">Invite code or link</label>
      <input
        id="room-code"
        bind:value={roomInput}
        placeholder="Paste invite code or link"
        autocomplete="off"
        spellcheck="false"
      />
      <button class="secondary" type="button" on:click={joinRoom}>Join room</button>
    {/if}
  {/if}

  {#if authError}<p class="notice error" role="alert">{authError}</p>{/if}
  {#if raceError}<p class="notice error" role="alert">{raceError}</p>{/if}
</section>

<style>
  .panel {
    position: relative;
    width: min(350px, calc(100vw - 56px));
    max-height: calc(100% - 32px);
    overflow-y: auto;
    padding: 28px;
    border: 1px solid rgba(255, 255, 255, 0.45);
    border-radius: 20px;
    background: rgba(255, 255, 255, 0.97);
    color: #23364a;
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.28);
  }

  .close {
    position: absolute;
    top: 10px;
    right: 12px;
    border: 0;
    background: transparent;
    color: #758398;
    font-size: 26px;
    cursor: pointer;
  }

  .eyebrow,
  .room-label {
    color: #d77820;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 1.5px;
  }

  h2 {
    margin: 4px 0 6px;
    font-size: 25px;
    font-weight: 800;
  }

  .intro {
    margin-bottom: 20px;
    color: #6d7b8d;
    font-size: 13px;
    line-height: 1.5;
  }

  button,
  input {
    font: inherit;
  }

  .primary,
  .secondary {
    width: 100%;
    min-height: 42px;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
  }

  .primary {
    border: 0;
    background: linear-gradient(180deg, #f7d51d, #f29030);
    color: #fff;
    box-shadow: 0 4px 12px rgba(242, 144, 48, 0.25);
  }

  .primary:disabled {
    cursor: default;
    opacity: 0.58;
    box-shadow: none;
  }

  .secondary {
    border: 1px solid #d5dce4;
    background: #fff;
    color: #3a516a;
  }

  .secondary:hover:not(:disabled) {
    background: #f4f7fa;
  }

  .fine-print,
  .status {
    margin-top: 10px;
    color: #728195;
    font-size: 11px;
    line-height: 1.45;
  }

  .user-row,
  .players-heading,
  .player-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .user-row {
    margin: 14px 0;
    font-size: 12px;
  }

  .text-button {
    border: 0;
    background: transparent;
    color: #53738f;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }

  .divider {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 18px 0 12px;
    color: #96a1ae;
    font-size: 11px;
  }

  .divider::before,
  .divider::after {
    flex: 1;
    height: 1px;
    background: #e4e9ee;
    content: "";
  }

  input {
    width: 100%;
    height: 42px;
    margin-bottom: 8px;
    padding: 0 12px;
    border: 1px solid #d5dce4;
    border-radius: 10px;
    color: #23364a;
    font-size: 12px;
  }

  input:focus {
    outline: 2px solid rgba(84, 146, 190, 0.3);
    border-color: #6da0c2;
  }

  .room-card {
    margin-top: 16px;
    padding: 14px;
    border: 1px solid #e6ebf0;
    border-radius: 14px;
    background: #f9fbfc;
  }

  .room-label {
    margin-bottom: 7px;
  }

  code {
    display: block;
    overflow-wrap: anywhere;
    margin-bottom: 12px;
    color: #354c62;
    font-size: 13px;
    font-weight: 700;
  }

  .copy-button {
    min-height: 36px;
    font-size: 12px;
  }

  .players {
    margin: 16px 0;
    padding-top: 12px;
    border-top: 1px solid #e6ebf0;
  }

  .players-heading {
    margin-bottom: 9px;
    font-size: 12px;
  }

  .players-heading span {
    color: #46885c;
    font-size: 10px;
    text-transform: capitalize;
  }

  .player-row {
    justify-content: flex-start;
    margin: 7px 0;
    font-size: 12px;
  }

  .online-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #54b878;
  }

  .leave-button {
    display: block;
    margin: 12px auto 0;
    color: #a64c46;
  }

  .notice {
    margin-top: 12px;
    padding: 10px;
    border-radius: 8px;
    font-size: 11px;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .notice.error {
    background: #fff1ef;
    color: #a23d32;
  }

  .notice strong,
  .notice span {
    display: block;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    clip-path: inset(50%);
  }
</style>
