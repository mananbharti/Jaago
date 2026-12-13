# Put Jaago online for free

One free web service on Render runs the server, the web app (the iPhone app too) and wake
links on one address. Render's free disk is wiped whenever the service restarts or sleeps, so
Jaago keeps a copy of its data in a free Postgres database and restores it on start.

Both services are free and need no card. Making the accounts is yours to do.

## 1. Free database (Neon)

1. Sign up at neon.com (GitHub sign-in works) and create a project. Pick a Singapore
   region to sit next to the server.
2. On the project's dashboard, press **Connect** and copy the connection string. It starts
   with `postgresql://` and ends with `sslmode=require`. Keep it private: it is the password
   to your data.

Free limits: 1 GB storage and 100 compute hours a month per project. The database sleeps
after 5 minutes without use and wakes on the next request. Jaago's data is a few hundred KB
and it only writes when something changes, so it stays well inside the limits.

## 2. Free server (Render)

1. Open `https://render.com/deploy?repo=https://github.com/mananbharti/jaago` and sign in to
   Render with GitHub.
2. Render reads `render.yaml` and asks for `DATABASE_URL`: paste the Neon string.
3. Press **Deploy Blueprint**. The first build takes about 5 minutes.
4. Your address is shown at the top, like `https://jaago-xxxx.onrender.com`. Open it on any
   phone or laptop, or type it into the laptop and Android apps under **You → Jaago server**.

## How the free plan behaves

* The server sleeps after 15 minutes with nobody connected and wakes when someone opens the
  address or a wake link, which takes up to a minute. While a laptop or phone with Jaago is
  online it stays awake.
* While any alarm is due within the next 12 hours, the server visits its own address every
  10 minutes so it is awake to send the Web Push that rings an iPhone web app. With nothing
  coming up it is allowed to sleep. Render's free plan gives 750 hours a month, enough for
  one service that never sleeps. Set `KEEP_AWAKE=0` to turn this off.
* Alarms always ring from the device itself. The server is only needed to sync, for wake
  links and for AI assistants.
* Every push to `main` redeploys automatically.
* Data is saved to Neon a few seconds after each change and when Render stops the server.
