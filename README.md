# FlappyBird

[![Open in Bolt](https://bolt.new/static/open-in-bolt.svg)](https://bolt.new/~/vitejs-vite-qne5bssx)

## Supabase multiplayer setup

The online mode uses Supabase Auth with GitHub, private Realtime channels for invite rooms, Presence for room membership, and Broadcast for live race status. Create an invite room in the game and share its link with another signed-in player.

### Configure the project

1. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_PUBLISHABLE_KEY` from the Supabase project's Connect dialog. The key is intended for browser use; never put a `service_role` or secret key in this app.
2. In Supabase Auth settings, enable GitHub and enter the GitHub OAuth app's client ID and secret. Use `https://vdutlrufxrxdevsxixmh.supabase.co/auth/v1/callback` as the GitHub OAuth callback URL. Keep the GitHub client secret in Supabase, not in this repository.
3. In Supabase Auth URL Configuration, allow `http://localhost:5173/**` and `http://127.0.0.1:5173/**` for local redirects, plus the deployed app URL with `/**`. Add the deployed URL to the allow list before production sign-in.
4. Apply the private Realtime policies in [`supabase/migrations/20261130082144_multiplayer_realtime_policies.sql`](./supabase/migrations/20261130082144_multiplayer_realtime_policies.sql). With the Supabase CLI, run `npx supabase login`, `npx supabase link --project-ref vdutlrufxrxdevsxixmh`, then `npx supabase db push` and confirm the hosted migration. The same SQL can be run in the Supabase SQL Editor.
5. In Supabase Realtime settings, disable **Allow public access** so the app's private channels are enforced.
6. Run `pnpm dev` and use **Online Race** from the start screen.

Race rooms are ephemeral: the invite code is a random 128-bit token, and the room exists while players are connected. Race scores are client-reported and are not persisted or suitable for a trusted leaderboard; use a server-authoritative game simulation before relying on scores for rewards or competition.
