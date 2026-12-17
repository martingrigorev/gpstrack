import * as L from 'leaflet';
import type { MapConfig } from '../types/tracker';

export function createOsmTileLayer(mapConfig: MapConfig): L.TileLayer {
  return L.tileLayer(mapConfig.tile_url, {
    maxZoom: 19,
    attribution: mapConfig.attribution,
    className: 'osm-base-tiles',
  });
}
