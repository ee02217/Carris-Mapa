# Real building heights

The base map does not know how tall most buildings are. DGT, the Portuguese mapping agency, measured the country from the air with lasers. Roof (**MDS**) minus ground (**MDT**) is the height of a building. Licence: [CC BY 4.0](https://www.dgterritorio.gov.pt/sites/default/files/ficheiros-artigos/Apresentacoes/2025/5-Webinar_LiDAR_15jul2025.pdf), so DGT has to be credited.

This is done once, on a computer with Docker, Node and a free account at [cdd.dgterritorio.gov.pt](https://cdd.dgterritorio.gov.pt/). Phones only ever get the small result.

## 1. The login

Run this in a terminal. It asks for the e-mail and the password, without showing the password:

```sh
bash -c 'read -rp "DGT e-mail: " u; read -rsp "DGT password: " p; echo; umask 077; printf "# DGT\nlogin %s\npassword %s\n" "$u" "$p" > ~/dgt.login; echo Saved'
```

## 2. Download and measure

```sh
npm ci && npm install --no-save geotiff@3.0.5
scripts/dgt-download.sh ~/dgt-work 'for c in ("MDS-50cm", "MDT-50cm") dgt_lidar(-9.1394, 38.7139; collection=c, output_dir="/work/baixa", delay=2) end'
node scripts/building-heights.js ~/dgt-work/baixa baixa.csv.gz
```

A whole city is a box of west, east, south, north:

| City | Box |
|---|---|
| Lisbon | `[-9.24, -9.085, 38.688, 38.80]` |
| Porto | `[-8.695, -8.55, 41.13, 41.19]` |

`dry=true` only asks the catalogue, without downloading. The function is described in the [GMT.jl guide](https://www.generic-mapping-tools.org/GMTjl_doc/tutorials/dgt_lidar/tut_dgt_lidar.html).

For Lisbon, add the city's trees as a third argument: `node scripts/building-heights.js ~/dgt-work/lisboa lisboa.csv.gz trees.geojson`. They are the data set [Arvoredo](https://dados.cm-lisboa.pt/dataset/arvoredo), all records as GeoJSON. They tell which small buildings stand under a tree, see below.

## 3. Put them on the map

```sh
node scripts/make-heights.js lisboa lisboa.csv.gz
```

This writes `web/heights-lisboa.bin`: one point inside each building, with its height in steps of half a metre. The page matches them to the buildings of the base map, so they still fit when that is updated. A building without a measurement, or lower than 2 m, keeps the height of the base map. It is downloaded after the first live vehicles, unless the **More realistic map** is off.

The 2 m files are enough: in the Baixa 94% of the buildings came out within 1 m of what the 50 cm files give.

## 4. Clean up

```sh
rm -r ~/dgt-work ~/dgt.login
docker image rm ola-bus-dgt
```

**Kiosks, shelters and sheds.** A building of less than 60 m² that touches no other is drawn 2.5 to 3.5 m high, as the survey is too coarse for many of them and measures the top of the tree over others. It keeps its measured height if that is more than 4.5 m and nothing points to a tree: none of the city's list within 7 m, and an even top. So towers and chimneys stay tall. Small ones with six or more corners get the roof of a kiosk. What is not higher than 3.5 m has no lit windows.
