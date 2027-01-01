# How Olá Bus works

How vehicles move, how arrivals and trips are worked out, and what happens when a source fails. To run it, see [running.md](running.md).

## How movement works

1. The server polls Carris every 5 seconds, STCP every 10 and Carris Metropolitana every 15, for everybody, and only while someone has the page open, unless it [saves travel times](#real-travel-times).
2. Each GPS position is snapped to the trip's path. Where a path doubles back, several answers are kept until movement settles it.
3. **Estimated now**, the usual view: from its last GPS position, a vehicle drives on at the pace of its timetable and of the vehicles before it, but only to the next stop. There it waits until GPS confirms it has moved on. In Porto it may go two stops, because positions come only once a minute. Corrections make it wait or catch up, never drive backwards.
4. **GPS, 2 min behind**, the other view: movement is played 120 seconds late, between two positions that were both really received. Nothing is guessed.
5. More than 75 m from its path, a vehicle is shown at its raw GPS position.
6. Data older than 2 minutes fades. After 5 minutes the vehicle is removed.

## Carris Metropolitana

Its buses, around Lisbon, more than double what the page has to load, so they load after Carris's, and a switch in the ☰ menu turns them off. The browser remembers the choice.
Then they work like Carris's buses: live positions, on-time marks, next stops, saved stops and "Go here". Both operators have yellow buses. Those of Carris have a blue-grey skirt and a white roof, and these are a brighter yellow with a yellow edge round the roof. Their numbers, stops and routes are red.
The operator's own alerts are shown on what they affect, see [notices.md](notices.md#carris-metropolitanas-alerts).
What the operator publishes, and what was measured, is in [metropolitana-findings.md](metropolitana-findings.md).

## How arrival estimates work

From the last GPS position, the vehicle is assumed to need the time its own timetable allows up to the stop,
corrected by how fast vehicles have really been going on that line in about the last 20 minutes.
That correction needs trips that are in the published timetable, so for now it does nothing in Porto.
Where vehicles of any line have just driven from one stop to the next, the time they took counts most. So a jam delays the next bus too. What this gains is in [travel-times.md](travel-times.md).
A vehicle still waiting at its first stop is expected after its timetabled departure.
The page marks them as estimates, gives the age of the GPS position, and keeps them apart from timetabled departures.

Tap a vehicle to see the stops ahead of it, the first three at first and then all. They use the same estimates, so the vehicle and the stop always say the same.
From 5 minutes ahead each has a margin, such as ± 3 min, which held 9 in 10 of the estimates we measured that far ahead (`margins` in `web/city.js`).
The page asks the server only for the vehicle that is open, and again only once it has sent a new position: under half a kilobyte, about once a minute.

- **May have passed:** by the estimate it reached the stop over half a minute ago, but no newer position has confirmed it. The stop itself still says "arriving".
- **May not come here:** the line has several routes, some of which end or turn off before this stop, and the bus has not yet shown which it is on. This happens in Porto, where the live trips are not in the published timetable. The stops are those of the likeliest route. "Go here" and the saved stops leave these buses out.
- **Without times:** vehicles off their route, on a line without a published path or real times, or silent for 4 minutes. The stops are listed on their own.
- **Without stops:** vehicles whose route is not known, or that drive the opposite way of the trip they report. About 1 in 100 in Lisbon does, often to get to where its trip begins. No stop expects it until it is there.
- **Lisbon's metro, with its key set:** the waiting times it announces at each platform, see [metro-findings.md](metro-findings.md#lisbons-trains). Estimated, and labelled so.
- **The urban trains of CP and Fertagus, Porto's metro, the ferries and Porto's trams, and Lisbon's metro without waiting times:** the arrival times of the timetable, and labelled so.

Measurements behind these numbers are in [travel-times.md](travel-times.md), and older ones in [feed-findings.md](feed-findings.md) and [porto-findings.md](porto-findings.md).

## Real travel times

With `COLLECT=on`, the server saves a line for every stretch from one stop to the next that a vehicle drives, see `server/learn.js`:

`time,journey,line,from,to,metres,plan,seconds,stood`

- **time** is when it passed the first of the two stops, worked out between the GPS positions before and after. **seconds** is what it took to the next, and **plan** what its timetable allows.
- Stops are the operator's own numbers, so lines that share a street share its stretches.
- **stood** is how much of the time it was seen standing within 40 m of a stop. Only a lower limit: Carris sends a position every 40 seconds, STCP every minute, and most stops are shorter than that.
- **journey** is a number made up for one trip, to put its stretches together again. The vehicle's own number is not saved, so nobody can follow a vehicle or its driver through the day.
- Left out: the stretch from the first stop, where vehicles wait to leave, silences of over 2 minutes, vehicles off their route, and those driving against it.

## On time, late or early

The server compares the time of the last GPS position with when that trip's timetable puts the vehicle at the same place, interpolating between stops.
On time is from 1 minute early to 5 minutes late, rounded to whole minutes. Nothing is shown, rather than a guess, when:

- the trip is not in the published timetable, or does not run today
- the vehicle is off its route, or waiting to leave
- it would be more than an hour off, which means it is really running another trip
- most vehicles do not follow the published timetable, as in Porto for now. It appears there by itself once they do

The metros, the trains and the ferries are drawn from the timetable, so they carry no such mark. In the demo it is made up, and says so.

## How trips are planned

The page does it, not the server, so neither the start nor the destination is sent anywhere. The server only sends the timetable
of the next five hours, about 60 KB, the same for everybody and cached for ten minutes. After you choose a way, the page asks for the vehicles coming to the stop
where you get on, as when you tap a stop.

- `core/planner.js` finds the earliest arrival with one, two, three and four vehicles, and a second time with little walking. It shows the most sensible of these, with a penalty of six minutes for each change.
- Times are from the published timetable. In Porto the page warns when the buses on the road do not follow it. Without a timetable for today, it says so and suggests nothing.
- Walking is a straight line plus 30%, at 1.2 m/s. The page has no street map to walk by, so hills and detours are not known. It never walks across the Tagus.
- Places and streets come from OpenStreetMap, in `web/places-<city>.json`, downloaded at the first search (about 390 KB for Lisbon). Near railway stations further away, only areas, sights, hospitals, stations and parks. House numbers are not included. Refresh them with `node scripts/make-places.js`.

## Saved stops

- The star on a stop's card saves it in the browser's own storage, apart for Lisbon and Porto. The map then opens with the next three departures of each saved stop, unless the address opens a line or a stop. Without saved stops, nothing about them shows on the map.
- Departures come from the same shared answer as the card of a stop. The page asks every 20 seconds, only for the saved stops that can be seen in the open panel, and not while the page is hidden or the panel folded.
- `~` marks an estimate from GPS. Times from the timetable say so.
- The name and place are saved with the id. If a new timetable gives the stop another id, the page finds it again by its name, within 150 m. If it is gone, the panel says so and offers to remove it.
- Clearing the browser's data deletes the list, and so may the browser itself. Safari does it after seven days of use without a visit to the site, but not for a site added to the home screen.

## How visits are counted

- **Here now** is the number of maps on a screen in Lisbon and Porto together. Each page calls the server once a minute while it is visible, and once more when it is closed or put in the background. A page that goes silent is forgotten after about two minutes. After a restart the number stays hidden for about a minute, until every open page has called again.
- **Visits** is the total since the day shown in the information panel. A visit is opening the site in a tab. Reloading, or changing city, in the same tab does not count again. It counts visits, not different people: the same person tomorrow is another visit.
- There are no cookies. A page stands for itself with a random number made up at each load. The tab remembers only that it was counted.
- The total is in `visits.json` in the data folder, saved every 30 seconds and when the server stops, so it survives restarts and updates as long as that folder does. If the file is damaged, no total is shown and the file is left alone.
- Automatic programs that run the whole page are counted too.

## How opened lines are counted

- The once a minute call, and the one when the page closes, also say which lines and stops were opened, and whether four features were used: "Go here", changing city, switching the weather on, and switching the more realistic map off. Opening a vehicle counts as its line. Nothing else is counted: no searches, destinations, places on the map or single vehicles. The demo does not count.
- Each counts once a visit. The tab remembers what it has sent, and forgets when it is closed.
- The server adds one to the total of the day. It does not keep which page or address sent it, nor what was opened together. Only lines and stops of today's timetables count, and one address can add 100, then one a minute.
- **Most viewed lines**, in the ☰ menu, shows everybody the ten lines opened in most visits over the last 30 days, apart for Lisbon and Porto. A line needs 5 visits to be listed, so that a small number does not point to one person's habits. The answer comes from `/api/top` and `/api/porto/top`.
- Stops and features are not shown on the site. See them on the computer that runs the app, for the last 30 days or as many as you say. Totals under 5 are left out there too:

  ```sh
  docker exec ola-bus node scripts/views.js
  docker exec ola-bus node scripts/views.js 7
  ```

- The totals are in `views.json` in the data folder, saved like the visits and kept for 400 days.

## The game: driving a bus

**Drive** on the card of a bus, or **Drive a bus** in the ☰ menu, starts `web/drive.js`. It is only downloaded then. Nothing about the drive is sent to the server.

- **Streets, walls and water** come from the tiles the map already uses, read by `core/streets.js` in a worker. The tiles do not say how wide a street is, so the widths in `HALF_WIDTH` are ours.
- **Movement** is in `core/drive.js`: a bus 12 m long that steers with its front wheels, with up to 50 km/h on streets and 15 km/h elsewhere. Walls stop it, or turn it when it only touches them. It does not enter the water except on a bridge. Close to the middle of a street walls do not count, because some streets on the map are narrower than a bus or pass through an arch.
- **Steering help** follows the street when nobody steers, and goes straight on at a crossing. A push of the wheel, or an arrow key, chooses the next street on that side: an arrow shows it on the road, and the bus brakes and turns by itself. The streets of the route come first, and a push the other way cancels it. It can be switched off, and then all steering is by hand.
- **The shift** is in `core/shift.js`. It uses the stops still ahead of the real bus, up to ten, in the order of its trip. The doors open when the bus stands still with its front door within 12 m of the stop. Points: 100 within 1.5 m, 70 within 5 m, else 40, then 50 for being in time and 10 for each passenger who gets on. Hitting a wall costs 20. A stop passed by more than 25 m is missed.
- The time for each stretch follows the arrival estimates of the real bus, but always leaves enough to drive it. Who waits at a stop is made up. The best score stays in the browser.
- When the stops ahead are not known, such as for a bus off its route, the game is a free drive.
- **Not simulated:** hills, one-way streets, traffic lights, and touching other vehicles. The live buses still show, and the bus drives through them.
- While driving, streets are drawn as wide as they are, and the camera may look up to the horizon. Leaving the game puts both back.
- If the device is too slow with the more realistic map, the game switches to the simple one and back again at the end.

Trams and trains are left out because they run on rails.

## Credits on the map

The map always shows "© OpenMapTiles © OpenStreetMap", because their licences ask for a credit on the map that does not start hidden ([OpenStreetMap](https://osmfoundation.org/wiki/Attribution), [OpenMapTiles](https://github.com/openmaptiles/openmaptiles/blob/master/LICENSE.md)). All sources, with their links, are in the information panel.

## When something fails

- **A strike or a stopped line:** a notice, by hand or from the Lisbon metro itself, takes away what would not run. See [notices.md](notices.md).
- **Carris is down, or keeps sending old positions:** the page says so, and vehicles fade as their data ages. Stops, routes and timetabled departures keep working. One failed download changes nothing, because two minutes of movement are still to be shown. The server asks less and less often until Carris answers.
- **IPMA does not answer:** the temperature, clouds and rain go away once the last data is too old. See [weather.md](weather.md).
- **A new timetable is broken:** the last good one stays in use, and the download is tried again every hour.
- **The browser has no WebGL 2:** the page says what to turn on.
- **The base map is down:** vehicles, routes and stops are shown on a plain background.
