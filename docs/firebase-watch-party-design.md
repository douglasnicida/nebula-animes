# Firebase storage and shared watch design

## Approaches

- Firebase Realtime Database for profiles, episode progress, room state, and presence. One provider and browser SDK, with built-in listeners and anonymous authentication. **Selected** because it directly addresses the Free-tier pause concern and fits this small, collaborative data set.
- Firebase Realtime Database. One backend stores profiles, episode progress, and watch-room playback state, which keeps shared sessions simple for this project.
- MongoDB Atlas plus a realtime server. Adds a server and a second service; Atlas Free also pauses after longer inactivity, so it does not remove the underlying problem.

## Data and behavior

- Anonymous Firebase Auth runs without a login screen. Database rules require an authenticated client.
- Profiles and episode progress are stored in Firebase Realtime Database. The app also keeps a local browser cache for quick reads and offline continuity.
- Store progress under a profile and anime/episode key. Keep a local cache for fast startup and offline playback; sync updates to Realtime Database.
- Each watch room has an unguessable ID, a host, current anime/episode, play state, media position and server timestamp, plus participant presence. Only the host changes playback state; participants may join/leave.
- Clients load the episode independently in the existing AnimeEmbed iframe. Realtime carries controls and periodic position snapshots, never video segments.
- A room joiner loads the same episode and seeks to the room's current position. Reconcile drift only after a meaningful difference to avoid repeated iframe reloads/seeks.

## Setup boundary

The app uses Firebase Realtime Database, Firebase anonymous authentication, and database rules. Create/configure a Firebase project, enable Realtime Database and anonymous sign-in, then add the Firebase web config and database URL to `.env.local` as described in `firebase-setup.md`.

## Alternatives not included

Tailscale is unnecessary for hosted Firebase and would require each tablet to install the client. An embedded ad blocker cannot control ads inside a cross-origin third-party player; this design does not proxy or alter the video source.
