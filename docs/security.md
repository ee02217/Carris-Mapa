# Security

There are no accounts, passwords or cookies, and no personal data is stored. Visitors' addresses are only in memory, for the limits below. Where somebody is and where they want to go
never leaves their browser. Saved stops and map choices are stored in the browser too, not on the server. To show departures, the page asks the server
about the saved stops that are on screen, exactly as when somebody taps a stop, and the server does not log it. Lines and stops that somebody opens are only added to totals of the day, without who. What is left to protect is the visitor's browser, the server's time, and the home network behind it.

## What the app does

| Risk | Protection |
|---|---|
| Foreign code in the page | A content security policy: only our own code runs, and the page talks only to us and the base map |
| Another site showing the map inside its own page | Framing is refused |
| Reading files of the server | Only `web/`, `core/` and the map library are served, checked by tests |
| One visitor asking far too much | Each visitor has a budget: 600 at once, then 30 a second, and large answers cost more. An open page needs about 0.3 a second |
| One visitor running up the visit count | At most 100 open pages count for one address at a time. The addresses are forgotten about two minutes after a page's last call |
| One visitor pushing a line up the public list | One address can add 100 opened lines or stops, then one a minute, and only real ones count. Somebody determined can still move the list, and nothing depends on it |
| Made-up questions that each need a new answer | Only what a page can really have had from us is answered separately. The memory for shared answers is limited |
| Somebody putting up a false strike notice | Notices come from a file in the data folder. No address can write it, and the words of our own notices are fixed in the page |
| The key of the Lisbon metro's service | It is a setting of the server, sent only to the metro over a secure connection, and never to a page or the log |
| A data source sending something huge | Downloads stop at 250 MB, live data at 20 MB |

The code is in `server/protect.js`.

**The budget needs Cloudflare.** It tells visitors apart by the `CF-Connecting-IP` header that Cloudflare adds.
Without that header, as on your own network, there is no limit. On a server without Cloudflare, put another proxy with a limit in front.

## What GitHub does

- `security.yml` runs CodeQL on the code and checks the packages for known holes, on every pull request and each Monday.
- Dependabot proposes updates once a month.

Turn on in the repository, under Settings, Advanced Security: **Private vulnerability reporting**, **Dependabot alerts** and **Dependabot security updates**.
Under Settings, Rules, Rulesets, a branch ruleset for `main` with **Require a pull request before merging** and **Require status checks to pass** stops mistakes from going straight in.

## Checklist for the home server

1. **Close the port.** The tunnel connects outwards, so the router needs no port forwarding: remove any for this app. If `cloudflared` runs on the same computer but not in Docker, publish the port only there, with `-p 127.0.0.1:8080:8080`. If it runs in Docker, put both on one Docker network and leave out `-p` altogether.
2. **Give the container only what it needs.** It writes to its data folder only:

   ```sh
   docker build --pull -t ola-bus .
   docker rm -f ola-bus
   docker run -d --name ola-bus --restart unless-stopped -p 127.0.0.1:8080:8080 -v ola-bus-data:/app/data \
     --read-only --cap-drop ALL --security-opt no-new-privileges --memory 1g --pids-limit 200 ola-bus
   ```

   GitHub starts the app with these same limits on every pull request. Memory reached about 550 MB in a test with both cities and Carris Metropolitana.
   With `127.0.0.1`, other devices at home can no longer open it by the computer's own address.
3. **Keep it up to date.** Turn on automatic security updates of the system, update `cloudflared`, and build again with `--pull` once a month, which also brings a patched Node.
4. **Keep the tunnel token and the metro key secret.** Never put them in the repository. If one was ever shown somewhere, make a new one, in the Cloudflare dashboard or the metro's API store.
5. **Close remote access.** No SSH from the internet, and SSH at home with keys instead of passwords.

## Checklist for Cloudflare

1. Two-factor sign-in on the Cloudflare account, and on the GitHub account.
2. SSL/TLS, Edge Certificates: **Always Use HTTPS** on, Minimum TLS Version **1.2**.
3. Security, Security rules, one rate limiting rule. The free plan has one, counts over 10 seconds and blocks for 10:

   | Setting | Value |
   |---|---|
   | When | URI Path starts with `/` |
   | Same visitor | IP |
   | Limit | 600 requests in 10 seconds |
   | Then | Block for 10 seconds |

   It stops a flood before it reaches the home connection. The app's own budget works without it. Keep it this wide, because many phones of one operator share an address.
4. The tunnel should publish only this app's hostname. Other things on the home server should have Cloudflare Access in front.

If somebody attacks the site: Cloudflare dashboard, the domain, Overview, **Under Attack Mode**. If all else fails, `docker stop ola-bus`.

Sources: [Cloudflare rate limiting](https://developers.cloudflare.com/waf/rate-limiting-rules/),
[its headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/),
[its bot script and content policies](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/).
