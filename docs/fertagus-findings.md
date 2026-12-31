# What Fertagus publishes

Checked on 31 December 2026, on Fertagus's own timetable.

| Question | Fertagus |
|---|---|
| Timetable (GTFS) | `https://www.fertagus.pt/GTFSTMLzip/Fertagus_GTFS.zip`, 88 KB, valid from 28 December 2026 to 28 June 2027 |
| Licence | None stated in the file or on its [Mobility Database page](https://mobilitydatabase.org/feeds/gtfs/tld-715) |
| Train positions and delays | Not in the file, and we found no public source. [comboios.live](https://comboios.live) shows them, through its author's own server, without naming the source, so the app does not use them |
| Line | One, with trains to Setúbal and Coina, and 14 stations. A third route, to Fogueteiro, has no trains |
| Path between stations | Yes, and a good one: beside CP's tracks it is typically 3 m from those in OpenStreetMap |
| Times | To the minute, one time per station |
| Which train, and how long | The file lists 18 trains, but not which of them runs a trip |

## Consequences

- **Trains are drawn by timetable and always labelled so.** A delay or a cancellation does not show. On a strike day, switch on a notice for `fertagus`, see [notices.md](notices.md).
- **It is a source of its own**, at `/api/fertagus/`, apart from CP's `/api/train/`. If one fails, the other stays. In the page both are under "Trains".
- Stations that both serve, such as Entrecampos, are on the map twice, once per operator. "Go here" walks from one to the other.
- If Fertagus does not answer, the server takes the copy at the Mobility Database, which was the same file on the day of the check.
- **After midnight** Fertagus writes 24:23, under the evening before, as the standard asks.

## What is assumed

- Between stations a train sets off and brakes gently. The real speed is not known.
- It appears a minute before leaving and stays a minute after arriving. At a station on the way it stands up to 30 seconds.
- Trains have four cars and are 100 m long. The length is ours, and whether some trains are two coupled together is not known.
- They keep to the left, as trains do in Portugal.
- The model is our own, after a photo, without the operator's logo. The red of the line is the colour in the file.
- "Sete-Rios" is written "Sete Rios", as CP does.
