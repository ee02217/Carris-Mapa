<div align="center">

<img src="docs/images/logo.svg" width="80" height="80" alt="">

# Olá Bus

**Lisbon and Porto on the move, on a live 3D map.**<br>
Buses, trams, metro, urban trains and ferries, and how to get where you are going.

*Os autocarros de Lisboa e do Porto e os elétricos de Lisboa, ao vivo num mapa 3D.*

<a href="https://olabus.sasnas.org/"><img src="docs/images/open-map.svg" width="280" height="56" alt="Open the live map"></a>

**[olabus.sasnas.org](https://olabus.sasnas.org/)** · [Porto](https://olabus.sasnas.org/porto) · [Tram 28E](https://olabus.sasnas.org/?line=28E)

Nothing to install and no account. Made for phones, in Portuguese and English.

<a href="https://olabus.sasnas.org/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/lisbon-night.jpg">
    <img src="docs/images/lisbon-day.jpg" alt="Central Lisbon in 3D, with buses, trams and metro trains, each with its line number">
  </picture>
</a>

</div>

## See it move

| Lisbon | Porto |
|:---:|:---:|
| <a href="https://olabus.sasnas.org/"><img src="docs/images/video-lisbon.webp" width="360" alt="Video of Lisbon: buses and trams in Baixa, riding along with tram 28E, a trip to Mosteiro dos Jerónimos, and a look at Porto"></a> | <a href="https://olabus.sasnas.org/porto"><img src="docs/images/video-porto.webp" width="360" alt="Video of Porto: buses and metro in the centre, riding along with bus 500, historic tram 1 by the river, and a metro trip to Casa da Música"></a> |

Filmed in the app in Portuguese, at real speed, with data recorded on 30 December 2026. Tap one to open that city's map.

## What you can do

| Plan a trip | Check a stop | Follow a tram | Switch to Porto |
|:---:|:---:|:---:|:---:|
| ![Three ways to get to Torre de Belém, with times](docs/images/trip.jpg) | ![A stop with its lines and the vehicles on the way](docs/images/stop.jpg) | ![A 28E tram on the night map](docs/images/tram-night.jpg) | ![Blue STCP buses and the metro in the centre of Porto](docs/images/porto.jpg) |
| Up to three ways to get there, with walking and changes | What is coming, in about how many minutes, and if it is late | See its route and last stop, or ride along | Every STCP bus, the metro and the historic trams |

- **Go here** (**Ir para aqui**) works on any place, street, stop or point on the map.
- **On time, late or early:** Lisbon's buses and trams say which. On the map, a red `+8` above the line number means 8 minutes late.
- **Next stops:** tap any vehicle to see the stops ahead of it, and in about how many minutes. Tap a stop to open it.
- **Carris Metropolitana**, around Lisbon, has red numbers. Its detours and delays show on the lines they affect. The ☰ menu can take its buses off the map, which uses less data.
- **Filter** by trams, buses, metro, trains or ferries, or search for a line.
- **Find the stops near you.**
- **Save your stops** with the star on their card. Next time, the map opens with their next departures. The list stays in your browser, with no account.
- **On a phone**, press **See on map**, or swipe any panel down, to fold it and see the map.
- **Day and night maps** change at the city's real sunrise and sunset. **Dark map** in the ☰ menu overrides that until the next one.
- **A more realistic map:** the real heights of the buildings and, on the dark map, lit windows and street lights. In Lisbon the street lamps stand where they really are, and a small sign marks the junctions with traffic lights, without saying which light is on. Its trees stand in their places too, in eight simple shapes. Which windows are lit is an illustration. It is on at first, and a switch in the ☰ menu turns it off. It goes off by itself on a device that draws it too slowly, and stays off when the browser asks to save data.
- **Drive a bus:** a game. Tap a bus and press **Drive** (**Conduzir**), or choose **Drive a bus** in the ☰ menu, and take it through the real streets by touch or with the arrow keys. There are four views: from behind, from the driver's seat, from above and all around. Follow the line's route, stop inside the green box at its real stops to pick up passengers, and score points for stopping neatly and on time. The driven bus is a copy with a purple badge that says GAME, and the real one carries on with its trip.
- **Signs for every stop:** buses, trams, metro, trains and ferries each have a shape of their own, in the colours of the real ones in each city. See [stop-signs.md](docs/stop-signs.md).
- **Weather:** clouds with moving shadows, rain and fog follow the weather in each city, with the temperature and IPMA's warnings. The clouds are an illustration. A switch in the ☰ menu turns them on. See [weather.md](docs/weather.md).
- **Visitors:** how many people have the map open now, and the total of visits, counted without cookies.
- **Most viewed lines**, in the ☰ menu: the ten lines people open most in each city. Only totals are kept, never who opened what.
- **Strikes and disruptions:** a notice says what may not run, and takes it off the map and out of the routes.
- **Private:** your location, your searches and your list of saved stops stay in the browser.

## What is live and what is not

| | Lisbon | Porto |
|---|---|---|
| Buses | **Live**, Carris, and Carris Metropolitana | **Live**, STCP |
| Trams | **Live**, Carris | By timetable, lines 1, 18 and 22 |
| Metro | Estimated from the metro's own waiting times, or by timetable without them | By timetable |
| Urban trains | By timetable, CP: Sintra, Azambuja, Cascais and Sado lines, and Fertagus | By timetable, CP: Aveiro, Braga, Guimarães, Marco and Leixões lines |
| Ferries | By timetable, Transtejo Soflusa | |

- **Live** vehicles are shown at an estimate of where they are now, from their last GPS position. A button switches to real GPS positions, 2 minutes behind. Tap a vehicle to see how old its data is.
- **By timetable** means where the timetable puts them, not where they really are. We found no public data that we may use on where the trains, ferries and Porto trams are, and the page says so.
- CP's regional and long-distance trains are not shown.
- Carris's funiculars and the Santa Justa lift are not shown.

## Run your own

Needs Node 24.22.3 or later.

```sh
git clone https://github.com/ee02217/ola-bus.git
cd ola-bus
npm install
npm start
```

Then open http://localhost:8080, or http://localhost:8080/porto for Porto.
The first start downloads the timetables (about 200 MB for Lisbon, of which 150 MB are Carris Metropolitana, and 6 MB for Porto), so give it a few minutes. [`METROPOLITANA=off`](docs/running.md#settings) leaves those out. After that it refreshes daily.
On a new visit, vehicles stand still for up to a minute or so until each has sent a second position.

No connection to the feeds? http://localhost:8080/?demo=1 and http://localhost:8080/porto?demo=1 show simulated vehicles, clearly labelled.

To keep it running at home with Docker:

```sh
docker build -t ola-bus .
docker run -d --name ola-bus --restart unless-stopped -p 8080:8080 -v ola-bus-data:/app/data ola-bus
```

## Learn more

| Guide | What is in it |
|---|---|
| [How it works](docs/how-it-works.md) | Movement, arrival estimates, delays, trip planning, and what happens when a source fails |
| [Running it](docs/running.md) | Settings, Docker, tests and measurements |
| [Strikes and disruptions](docs/notices.md) | How to switch a notice on, and the Lisbon metro's own messages |
| [Hosting](docs/hosting.md) | Where to host it, how many people one server takes, and the Cloudflare cache |
| [Security](docs/security.md) | What protects the app, and a checklist for a home server and Cloudflare |
| What the feeds contain | [Carris](docs/feed-findings.md), [Carris Metropolitana](docs/metropolitana-findings.md), [STCP](docs/porto-findings.md), [Porto's trams](docs/porto-trams.md), [the metros](docs/metro-findings.md), [CP's trains](docs/cp-findings.md), [Fertagus](docs/fertagus-findings.md) and [the ferries](docs/ferry-findings.md) |

## Inside the code

| Path | Purpose |
|---|---|
| `server/tracks/` | The metro, railway and Porto tram tracks between stations, from OpenStreetMap, made by `scripts/make-tracks.js` |
| `server/trams/` | Stops and times of the Porto trams, copied by hand |
| `core/` | Feed decoding, timetable reading, snapping and playback. Shared by server and page where needed |
| `server/` | Daily timetable, shared live poll, web server |
| `web/` | The page: MapLibre map and one instanced WebGL2 layer for all vehicles |
| `demo/` | Three real lines per city, so the demo works even when the feeds cannot be reached |
| `scripts/` | Feed measurement, movement replay, estimate check, demo data |

To change the words of the information panel, edit `web/about.js`.

## Credits

The idea comes from [metropolitano.pt](https://metropolitano.pt), a live 3D map of the Lisbon metro by Jose Maria Martins
([source](https://github.com/Jose-Maria-Martins/metrolisboa)). This project is a separate implementation and uses none of its code.

Transit data:

- Lisbon: [Carris](https://www.carris.pt), and [Metropolitano de Lisboa](https://www.metrolisboa.pt/dados-abertos/) (timetable, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)). If the metro's site does not answer, the server takes the copy kept by the [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/tld-716).
- Around Lisbon: [Carris Metropolitana](https://www.carrismetropolitana.pt), data of Transportes Metropolitanos de Lisboa (TML) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We change it: simpler paths, shorter alert titles, tidied stop names and estimated positions. If its site does not answer, the server takes the timetable copy kept by the [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/mdb-2027).
- Tagus ferries: [Transtejo Soflusa](https://ttsl.pt) (timetable, no licence stated in the file). If its server does not answer, the server takes the copy kept by the [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/mdb-2921).
- Porto: [STCP](https://dadosabertos.cm-porto.pt/dataset/horarios-paragens-e-rotas-stcp) through Porto Digital (CC0), and [Metro do Porto](https://www.metrodoporto.pt/pages/337) (timetable, no licence stated on its page). The trams: times and stops from the [STCP website](https://stcp.pt/pt/linhas), copied by hand.
- Urban trains: [CP - Comboios de Portugal](https://www.cp.pt) (timetable, no licence stated in the file). If its server does not answer, the server takes the copy kept by the [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/mdb-2057). [Fertagus](https://www.fertagus.pt) (timetable and path, no licence stated in the file), with a [copy](https://mobilitydatabase.org/feeds/gtfs/tld-715) in the same way.

Weather: [IPMA](https://www.ipma.pt), Instituto Português do Mar e da Atmosfera.

Metro, railway and tram tracks, in `server/tracks/`: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright).

Map data: OpenStreetMap contributors. Tiles: OpenFreeMap, using the OpenMapTiles schema.
Vehicle models are original. This is not an official product of Carris, Carris Metropolitana, STCP, CP, Fertagus, Transtejo Soflusa or either metro.

## Licence

The code is under the [MIT licence](LICENSE): use it freely, and keep the copyright notice in copies.
It does not cover the transit data, including the copies in `demo/`, the metro, railway and tram tracks in `server/tracks/`, the places in `web/places-*.json` (OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/)), or the map data and style, which have their own terms.
