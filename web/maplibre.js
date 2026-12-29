import * as maplibregl from '/vendor/maplibre/maplibre-gl.mjs';

maplibregl.setWorkerUrl(new URL('/vendor/maplibre/maplibre-gl-worker.mjs', location.href).href);
export default maplibregl;
