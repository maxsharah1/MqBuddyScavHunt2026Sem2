# Campus Quest 

A mobile-first scavenger hunt for iPhone and Android browsers. Players scan QR codes with their phone's built-in camera, answer clues, earn one point per clue, and see a shared leaderboard. Organisers can create clues, download printable SVG QR codes, pause clues, and grant admin rights to another player. No location data is collected.

## Quick start on your Mac

1. Install Node.js 24 or newer (`node --version`).
2. Unzip this folder and open Terminal in the `campus-quest` folder.
3. Set a strong admin password and start the server:

   ```sh
   export ADMIN_PASSWORD='choose-a-long-private-password'
   npm start
   ```

4. Open `http://localhost:3000` in a browser. Join as a player, open **Admin**, and enter the password. Create a clue and download its QR.

No `npm install` is needed. Game data is stored in `data/hunt.sqlite` (and its WAL files). Back up the `data` folder; do not commit it or share it in a public archive.

## Let players join from their phones

### Option A: public URL, recommended for campus-wide play

This makes the game accessible from many phones, including phones on mobile data or separate Wi-Fi networks. One workable host is Railway:

Players connect to Railway's public HTTPS address. They never connect to your Mac, so you do not need to share your Mac's IP, leave it running, or open a port on your home router.

1. Create a **private GitHub repository** containing the files *inside* the `campus-quest` folder. The `Dockerfile` must be at the repository root. Do not upload the `data` folder or your admin password.
2. On [Railway](https://railway.com), create a project and choose **Deploy from GitHub repo**. Select the repository. The included Dockerfile builds the app.
3. Under the service's **Variables**, add `ADMIN_PASSWORD` with a private password at least 12 characters long.
4. Attach a persistent **Volume** to the service, mounted at `/app/data`. The SQLite game database is written there. Do this before you invite players so deployments preserve scores and clues.
5. Under the service's **Settings → Networking**, select **Generate Domain**. Railway supplies the public HTTPS domain to the app automatically. After the service is redeployed, open that URL on two different phones.
6. Join on your own phone, open **Admin**, enter your password, and create a clue. Download a QR and scan it from another phone **before printing copies**. Share the public game URL with players.

If you add a custom domain, set `APP_BASE_URL=https://your-domain.example` in Railway Variables and redeploy so new QR codes point at it. Download and reprint QRs after changing domains. Run only one app instance when using the included SQLite database. Hosting may incur charges.

**100+ player check:** `npm test` includes a local burst of 120 independent players performing 480 requests (joining, opening, solving, and reading the leaderboard). This checks game logic under simultaneous requests; it cannot predict mobile network latency or a hosting plan's limits. The included SQLite database is appropriate for a single modest event server; keep the Railway service at **one replica** with a persistent volume. Back up the volume before and after the event. For a larger event needing multiple replicas, move storage to a shared database such as Postgres.

### Option B: same Wi-Fi for a quick test

Your Mac can host the game for phones on the same network. `localhost` only works on the Mac itself: on a phone it means that phone. Find your Mac's LAN address using `ipconfig getifaddr en0` (or the address shown in Network Settings), then in Terminal run:

```sh
export ADMIN_PASSWORD='choose-a-long-private-password'
export APP_BASE_URL='http://YOUR_MAC_IP:3000'
npm start
```

Open `http://YOUR_MAC_IP:3000` on each phone. Accept the macOS incoming connection prompt and keep the Mac awake. Some university Wi-Fi networks block devices from connecting to one another; use the public URL option in that case. Generate the QR codes *after* setting the reachable address.

### Other hosts

You can use any host that runs Node 24 or the included Dockerfile and provides a public HTTPS address and persistent disk. Set:

```sh
ADMIN_PASSWORD='your-long-private-password'
APP_BASE_URL='https://your-hunt.example'
SECURE_COOKIES=1
DB_PATH='/path/on/persistent-disk/hunt.sqlite'
PORT=3000
```

Route the public domain to the app port, open the public URL on a phone, and confirm a downloaded QR points to that same URL **before printing**. The server accepts `0.0.0.0` connections; only expose it through HTTPS for a real event. Do not publish the admin password.

### Playing

Join with a unique name once per browser. Scan the printed QR with the built-in camera, open its link and answer. Alternatively, enter the code printed below each QR from the admin list. Each player has five tries per clue. Capitalisation and repeated spaces do not affect matching. Scores are kept on the server. A player's session lives on that browser; clearing browser data or changing devices loses access to that name. An organiser can create another name but there is no account recovery in this starter version. The leaderboard shows the top 100 players.

### Printing

Create each clue in Admin, download its SVG QR, and print the SVG with its title; the manual code is included beneath the QR. Admin can use the browser Print command on the Admin screen to print a simple two-column sheet of all codes. QR codes embed the clue URL, so update your hosting address **before** printing. Answer strings are kept server-side and never included in QR codes or public clue responses.

### Security and event notes

Admin access begins with the `ADMIN_PASSWORD` environment variable; an admin can promote or demote other joined players. All admins have full clue and permissions access. Use a strong private password; admin password attempts are limited to eight per IP address every 15 minutes (the counter resets on server restart). Share public clue links only once the hunt starts if you want players to find the physical QRs. Five attempts limits casual answer guessing, but players can share answers or make fresh accounts; this is a casual game, not a tamper-proof competition. Create a new database to start a new event.

QR encoding includes third-party QRCode JavaScript by Kazuhiko Arase as distributed in `qrcode-terminal`; see `vendor/LICENSE-qrcode-terminal.txt` and the upstream copyright headers.
