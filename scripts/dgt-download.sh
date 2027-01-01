#!/bin/sh
# Downloads height models from DGT's data centre (https://cdd.dgterritorio.gov.pt), with the function
# dgt_lidar of GMT.jl, in a container of its own that is thrown away afterwards:
#   scripts/dgt-download.sh folder 'dgt_lidar(-9.1394, 38.7139; collection="MDS-50cm", output_dir="/work/tiffs", delay=2)'
# The login is read from ~/dgt.login (see docs/heights.md), which only this container gets to see. It is never printed.
# Files that are already there are not downloaded again, so it can be run again after an interruption.
set -eu
[ $# -eq 2 ] || { echo "Usage: $0 folder 'julia code'" >&2; exit 1; }
login="${DGT_LOGIN:-$HOME/dgt.login}"
[ -r "$login" ] || { echo "No login file at $login" >&2; exit 1; }
mkdir -p "$1/home/.julia"
folder=$(cd "$1" && pwd)
docker build -q -t ola-bus-dgt - <<'D' >/dev/null
FROM julia:1.11
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
D
docker run --rm --name ola-bus-dgt --user "$(id -u):$(id -g)" --memory 3g --cpus 2 \
  -e HOME=/work/home -e JULIA_DEPOT_PATH=/work/home/.julia \
  -v "$folder:/work" -v "$login:/work/home/.dgt:ro" \
  ola-bus-dgt julia -e "using Pkg; Base.find_package(\"GMT\") === nothing && Pkg.add(\"GMT\"); using GMT; $2"
