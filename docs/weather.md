# The weather on the map

Clouds with moving shadows, rain and fog, drawn over the map to match the weather in each city. The **Clouds and rain** switch in the ☰ menu, and on the weather card, turns them on. They start off. The choice stays in the browser. The small button at the bottom of the map shows the temperature and opens the card.

## Source

Everything comes from [IPMA](https://www.ipma.pt), the Portuguese weather institute. No key is needed. Its terms ask for the source to be named, and ask those who use the API to tell webmaster@ipma.pt what for.

| What | File on api.ipma.pt | Used for |
|---|---|---|
| Measurements of each station, every hour | `open-data/observation/meteorology/stations/observations.json` | Temperature, and whether it rains |
| Forecast for each hour | `public-data/forecast/aggregate/<place>.json` | Kind of sky, fog, wind |
| Warnings | `open-data/forecast/warnings/warnings_www.json` | The card, and the coloured dot on the button |

The server asks at most every 10 minutes, for everybody together, and only while somebody has the map open. Browsers never talk to IPMA.

Seen on 31 December 2026:

- Measurements come late: those of 10:00 were published at 10:35, and the next follow an hour later. So rain on the map starts and stops up to an hour and a half late.
- Stations do not report clouds. The kind of sky is only a forecast.
- The hourly forecast is not in IPMA's API guide. If it changes or goes away, the clouds disappear and the rest stays.
- `-99` means "not measured".

Stations: in Lisbon Relógio, Geofísico, Amoreiras, Ajuda and Carnide; in Porto Massarelos, Serra do Pilar and S. Gens. The map uses the mean of those that measured.

## What is real and what is not

- **Rain** falls only when those stations measured some in the newest hour, at most 2 hours and 15 minutes old. How hard follows the amount. If rain is forecast and none was measured, only clouds show, and the card says so.
- **Clouds** are an illustration. IPMA gives words such as "partly cloudy". How much of the sky each covers is our choice, in `core/weather.js`. Where each cloud is, nobody publishes.
- **Wind:** clouds move with the forecast wind, five times faster, or nobody would see it.
- **Not drawn:** lightning, because flashes can harm some people, and snow and hail, which show as clouds, or as rain if the gauges measure some.

## On the screen

- Vehicles, badges and names are always in front of clouds. Clouds thin out in the middle of the screen, and give way when zooming in, until only shadows are left.
- With a clear sky there is nothing to draw, so it costs nothing.
- If the device asks for less motion, clouds stand still and no rain falls.
- Clouds are worked out at half resolution. On a computer without a graphics card, drawing the whole map took up to about a quarter longer with heavy rain, and about the same with clouds, which is within the error of that test. **Not measured on a real phone.**
- While it rains the map is drawn 25 times a second at every zoom. Without rain that is 22 times close up and 4 from far away, so rain costs more battery when zoomed out.

## Look at any weather

Add `?weather=` with `clear`, `few`, `clouds`, `overcast`, `rain`, `heavy` or `fog`, such as `/?weather=heavy` or `/porto?weather=fog`. This shows them also when the switch was off. The card says that it is an example.

## To check later

IPMA writes its times without a zone. They are read as UTC, which in winter is also Portuguese time. **Check after the clocks change on 28 March 2027** that the hour on the card is right.
