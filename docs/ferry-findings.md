# What the Tagus ferries publish

Checked on 30 December 2026, on Transtejo Soflusa's own timetable.

| Question | Transtejo Soflusa |
|---|---|
| Timetable (GTFS) | `https://api.ttsl.pt/files/GTFS.zip`, version 20261230, information valid to 1 December 2027 |
| Licence | None stated in the file. The [Mobility Database page](https://mobilitydatabase.org/feeds/gtfs/mdb-2921) links to a page of Carris Metropolitana, so it does not settle it |
| Boat positions | No public source found |
| Lines | Cacilhas (CA), Barreiro (BR), Seixal (SX), Montijo (MT), and two between Trafaria, Porto Brandão, Belém and Algés |
| Path across the river | Yes, with a few points per crossing |
| Which boat | Not given: `vehicles.txt` is there but empty |

## Consequences

- **Boats are drawn by timetable and always labelled so**, like the metro trains. The GPS switch does not apply to them.
- **The address moved.** The Mobility Database lists `https://api.transtejo.pt/files/GTFS.zip`, which now answers with a certificate for `ttsl.pt`,
  so a secure connection to it fails. Its own copy stopped in August 2026. The server uses the new address, and that copy only when the operator does not answer.
- **Extra crossings on special days may be missing.** For 31 December 2026 the file has the Saturday service that was announced, but the number of
  crossings to Barreiro is that of a normal Saturday, without the [26 extra ones announced](https://away.iol.pt/transtejo-soflusa/passagem-de-ano/atencao-para-quem-vai-passar-o-reveillon-em-lisboa-ha-novidades-sobre-os-barcos-que-fazem-a-travessia-do-tejo-que-deve-ter-em-conta/20261229/6b3390440cf2c49bb0c8f5e8).
- Some trips of the Seixal and Trafaria lines are round trips that end where they began. They keep the destination the operator writes.

## What is assumed

- A boat sets off and slows down gently. Its real speed is not known.
- It appears a minute before leaving and stays a minute after arriving. At a terminal on the way with one time only, it stands up to a minute.
- Boats keep to the right of the line, only so that two can pass.
- The timetable places each terminal on its building, up to about 80 m from the water. Boats stop at a point on the water in front of it,
  measured on the base map (`BERTHS` in `server/cities.js`). Algés was set by hand. The real berth may be another one of the same terminal.
- The model is our own, in the style of the river's catamarans, 44 m long and without the operator's logo. Its roof stripe shows the line.
