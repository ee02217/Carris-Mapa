# Strikes and disruptions

The metros, the trains, the ferries and Porto's trams are shown by timetable, and a timetable knows nothing of a strike. Two things correct it, and a third, for buses, only informs:

1. **A notice switched on by hand**, for any operator.
2. **The Lisbon metro's own service**, which says by itself when a line has trouble. It needs a free key.
3. **The alerts of Carris Metropolitana**, shown on the lines, buses and stops they are about.

## Switch a notice on and off

On the computer that runs the app. Open maps change within about 15 seconds, with no restart.

```sh
docker exec ola-bus node scripts/notice.js on ferries --until "2026-12-31 23:59"
docker exec ola-bus node scripts/notice.js list
docker exec ola-bus node scripts/notice.js off ferries
```

Without Docker, leave out `docker exec ola-bus`.

| Part | Meaning |
|---|---|
| Who | `carris`, `metropolitana`, `metro-lisboa`, `trains-lisboa`, `fertagus`, `ferries`, `stcp`, `metro-porto`, `trains-porto` or `trams-porto`. A CP strike needs both `trains-` ones, and `fertagus` is apart |
| `--until` | When it ends, in Lisbon time. `23:59` alone means today. Always needed, and at most 31 days after it begins, so a forgotten notice ends by itself |
| `--from` | When it begins, to prepare it the day before. Now, if left out |
| `--lines` | Only some lines, such as `28E,15E`, or `CA` for the Cacilhas ferry. A wrong name is refused, with the list of right ones |
| `--reason` | `strike`, if left out, or `disruption` |
| `--warn` | Only show the notice, and leave vehicles and times as they are. For delays, or a strike with much of the service running |

While a notice is on:

- The map says so in Portuguese or English, with its end. So do the cards of the lines and stops, the saved stops and "Go here".
- Vehicles drawn by timetable disappear. **Buses and Lisbon's trams stay**, because each one sends GPS and is really there. So do trains of the Lisbon metro placed by its waiting times, because the metro is announcing them.
- Planned times are left out at stops and in "Go here". Estimates from GPS stay.
- A trip that would run into the notice is left out too.

The notices are in `notices.json` in the data folder. No address of the site can change them. If the file is damaged, the notices already known stay, and the log says so.

## The Lisbon metro's own service

1. Create a free account in the [metro's API store](https://api.metrolisboa.pt/store/), subscribe to **EstadoServicoML**, and generate the key and the secret.
2. On the computer that runs the app, make a file for them that only you can read:

   ```sh
   (umask 077; touch ~/ola-bus.env)
   nano ~/ola-bus.env
   ```

   with these two lines, without quotes:

   ```
   METRO_LISBOA_KEY=your consumer key
   METRO_LISBOA_SECRET=your consumer secret
   ```

3. Start the container again with the same `docker run` command as always, plus `--env-file ~/ola-bus.env` right after `docker run -d`.
4. Check it. This never shows the key:

   ```sh
   docker exec ola-bus node scripts/check-metro.js
   ```

Never put the key in the repository or in a chat. The server sends it only to the metro, and neither to a page nor to the log.

With the key, trains are also placed by the metro's waiting times, see [metro-findings.md](metro-findings.md#lisbons-trains).

The server then asks for the state of the lines once a minute, for everybody, and only while somebody has the map open:

- **A line is not normal:** the page shows the metro's own words, in Portuguese.
- **Trains disappear** when, in two looks in a row, no platform of a line expects one, also if the metro still calls the line normal, as it might in a strike. The timetable must then have at least 3 trains under way there, so the first and last of the day prove nothing. Planned times of the next hour are left out too, and return when the line does.
- **The service fails:** the server asks the metro's [other address for the state of the lines](https://app.metrolisboa.pt/status/getLinhas.php), which needs no key. What either last said counts for 5 minutes. The other address has no waiting times, so it never takes trains away or places them: a line with trouble shows the metro's words, and the map still warns. If it answers, the warning says so.
  After 5 minutes of failures trains follow the timetable, and the map warns that they may not be running. The app cannot tell a strike from a normal day then, so on a strike day also switch on a notice by hand. The server tries less and less often, up to once in 5 minutes.

**The other address** is not documented. On 1 January 2027 it answered as `estadoLinha/todos` does, without the short texts, while the service itself had been silent since 30 December. Its words for a stopped line have not been seen either, and whether it says "Ok" in a strike is not known.

**What is assumed:** on 30 December 2026 all lines were normal, so how the service describes a stopped line has not been seen yet. We take anything other than "Ok" and "normal" as trouble,
and `--` in place of a waiting time as no train, as at three unused platforms that day. If a stopped line keeps old numbers instead, its trains stay on the map beside the metro's message: then switch on a notice by hand.
When a line has trouble, `check-metro.js` also prints the answer as it came, and with `--raw` it always prints all of them. Keep them: they settle this.

**The strike of 31 December 2026** did not settle it. From 19:14 the evening before, the service gave the home server nothing at all, and on the day it did not answer a laptop within the time allowed either.

## Carris Metropolitana's alerts

The operator publishes its detours, delays and timetable changes. No key or setting is needed. They show unless the visitor has switched **Metropolitana** off:

| Where | Which alerts |
|---|---|
| Card of a line | In force, or beginning within 7 days |
| Card of a stop | Of its lines, in force or beginning within 24 hours. Those that name the stop come first |
| Card of a bus | Of its line, in force or beginning within 3 hours |
| "Go here", after choosing a way | In force while that ride is planned |

- **Short first:** the title without its list of lines, and when it applies. Tap it for the full text, in which the number of the open line is in bold.
- **Not begun yet:** grey, with a dashed edge, and it says from when.
- **They only inform.** No vehicle or time is taken away, because which trips are cut is written only in the text. If a line really stops, add a notice by hand.
- **The words are the operator's**, in Portuguese. In English only the kind of alert and its dates are translated.
- The server asks once every 5 minutes for everybody, and only while somebody has these buses on. If the operator does not answer, the last alerts stay for an hour, and then the cards say that they are not available.

To check it: `/api/cm/health` gives the number of `alerts`, and `alertsError`, which is null when all is well.
