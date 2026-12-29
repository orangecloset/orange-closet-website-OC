import { useEffect, useRef } from "react";
import { Map as MapLibreMap, Marker, type IControl, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

type StoreMapProps = {
  lat: number;
  lng: number;
  label?: string;
};

const PIN_HTML = `
<svg width="32" height="42" viewBox="0 0 32 42" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M16 1C7.716 1 1 7.716 1 16c0 10.5 15 25 15 25s15-14.5 15-25C31 7.716 24.284 1 16 1Z" fill="#111111" stroke="#ffffff" stroke-width="2"/>
  <circle cx="16" cy="16" r="5" fill="#ffffff"/>
</svg>`;

const POI_ZOOM = 17.5;

type ClassPair = string | number | (string | number)[];

const byClass = (pairs: ClassPair[], other: string | number) =>
  ["match", ["get", "class"], ...pairs, other] as never;

const width = (k: number) =>
  [
    "interpolate",
    ["exponential", 1.6],
    ["zoom"],
    13,
    byClass([["trunk", "primary", "motorway"], 3 * k, ["secondary", "tertiary"], 2.5 * k], 1 * k),
    18,
    byClass(
      [
        ["trunk", "primary", "motorway"],
        26 * k,
        ["secondary", "tertiary"],
        22 * k,
        "minor",
        15 * k,
      ],
      7 * k,
    ),
  ] as never;

const area = (
  id: string,
  layer: string,
  color: unknown,
  filter?: unknown,
): Record<string, unknown> => ({
  id,
  type: "fill",
  source: "omt",
  "source-layer": layer,
  paint: { "fill-color": color },
  ...(filter ? { filter } : {}),
});

const road = (id: string, color: unknown, k: number) => ({
  id,
  type: "line",
  source: "omt",
  "source-layer": "transportation",
  filter: [
    "in",
    ["get", "class"],
    ["literal", ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service"]],
  ],
  layout: {
    "line-cap": "round",
    "line-join": "round",
    "line-sort-key": byClass(
      [
        ["motorway", "trunk"],
        5,
        "primary",
        4,
        "secondary",
        3,
        "tertiary",
        2,
      ],
      1,
    ),
  },
  paint: { "line-color": color, "line-width": width(k) },
});

const label = (
  id: string,
  layer: string,
  size: number,
  color: unknown,
  extra: { minzoom?: number; layout?: Record<string, unknown> } = {},
) => ({
  id,
  type: "symbol",
  source: "omt",
  "source-layer": layer,
  ...(extra.minzoom !== undefined ? { minzoom: extra.minzoom } : {}),
  layout: {
    "text-field": ["get", "name"],
    "text-font": ["Noto Sans Regular"],
    "text-size": size,
    "text-max-width": 8,
    ...extra.layout,
  },
  paint: { "text-color": color, "text-halo-color": "#fff", "text-halo-width": 1.5 },
});

const MAP_STYLE = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: { omt: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#f2efe9" } },
    area(
      "landuse",
      "landuse",
      byClass(
        [
          "residential",
          "#e0dfdf",
          "commercial",
          "#f2dad9",
          "retail",
          "#ffd6d1",
          ["school", "college", "university", "hospital"],
          "#ffffe5",
        ],
        "#f2efe9",
      ),
    ),
    area("grass", "landcover", "#cdebb0", ["==", ["get", "class"], "grass"]),
    area("park", "park", "#c8facc"),
    area("water", "water", "#aad3df"),
    {
      id: "stream",
      type: "line",
      source: "omt",
      "source-layer": "waterway",
      paint: { "line-color": "#aad3df", "line-width": 2 },
    },
    area("building", "building", "#d9d0c9"),
    road(
      "casing",
      byClass(
        [
          ["motorway", "trunk"],
          "#c84e2f",
          "primary",
          "#a06b00",
          "secondary",
          "#707d05",
        ],
        "#bbb",
      ),
      1.15,
    ),
    road(
      "fill",
      byClass(
        [
          ["motorway", "trunk"],
          "#f9b29c",
          "primary",
          "#fcd6a4",
          "secondary",
          "#f7fabf",
        ],
        "#fff",
      ),
      0.9,
    ),
    label("road-name", "transportation_name", 12, "#222", {
      minzoom: 15,
      layout: { "symbol-placement": "line", "symbol-spacing": 400 },
    }),
    label(
      "poi-name",
      "poi",
      11,
      byClass(
        [
          "hospital",
          "#bf0000",
          ["bus", "parking"],
          "#0066cc",
          ["shop", "grocery", "clothing_store"],
          "#8a2be2",
        ],
        "#5c4a3d",
      ),
      {
        minzoom: POI_ZOOM,
        layout: { "text-padding": 12, "symbol-sort-key": ["get", "rank"] },
      },
    ),
    label("place-name", "place", 14, "#444"),
  ],
} as unknown as StyleSpecification;

class StoreZoomControl implements IControl {
  private map: MapLibreMap | null = null;
  private container: HTMLDivElement | null = null;
  private zoomInButton: HTMLButtonElement | null = null;
  private zoomOutButton: HTMLButtonElement | null = null;

  private updateButtons = () => {
    const map = this.map;
    if (!map) return;
    const zoom = map.getZoom();
    if (this.zoomInButton) this.zoomInButton.disabled = zoom >= map.getMaxZoom();
    if (this.zoomOutButton) this.zoomOutButton.disabled = zoom <= map.getMinZoom();
  };

  onAdd(map: MapLibreMap) {
    this.map = map;

    const container = document.createElement("div");
    container.className = "store-map-zoom";

    const zoomInButton = document.createElement("button");
    zoomInButton.type = "button";
    zoomInButton.title = "Zoom in";
    zoomInButton.setAttribute("aria-label", "Zoom in");
    zoomInButton.textContent = "+";
    zoomInButton.addEventListener("click", () => map.zoomIn());

    const zoomOutButton = document.createElement("button");
    zoomOutButton.type = "button";
    zoomOutButton.title = "Zoom out";
    zoomOutButton.setAttribute("aria-label", "Zoom out");
    zoomOutButton.textContent = "\u2212";
    zoomOutButton.addEventListener("click", () => map.zoomOut());

    container.append(zoomInButton, zoomOutButton);
    this.container = container;
    this.zoomInButton = zoomInButton;
    this.zoomOutButton = zoomOutButton;

    map.on("zoom", this.updateButtons);
    this.updateButtons();

    return container;
  }

  onRemove(map: MapLibreMap) {
    map.off("zoom", this.updateButtons);
    this.container?.remove();
    this.container = null;
    this.zoomInButton = null;
    this.zoomOutButton = null;
    this.map = null;
  }
}

export default function StoreMap({ lat, lng, label: markerLabel }: StoreMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new MapLibreMap({
      container,
      style: MAP_STYLE,
      center: [lng, lat],
      zoom: 13,
      scrollZoom: false,
      attributionControl: false,
    });

    map.addControl(new StoreZoomControl(), "top-left");

    const pin = document.createElement("div");
    pin.innerHTML = PIN_HTML;
    pin.title = markerLabel ?? "";
    new Marker({ element: pin, anchor: "bottom" }).setLngLat([lng, lat]).addTo(map);

    const enableScrollZoom = () => map.scrollZoom.enable();
    const disableScrollZoom = () => map.scrollZoom.disable();
    container.addEventListener("click", enableScrollZoom);
    container.addEventListener("focus", enableScrollZoom);
    container.addEventListener("blur", disableScrollZoom);
    container.addEventListener("mouseout", disableScrollZoom);

    const observer = new ResizeObserver(() => map.resize());
    observer.observe(container);

    return () => {
      observer.disconnect();
      container.removeEventListener("click", enableScrollZoom);
      container.removeEventListener("focus", enableScrollZoom);
      container.removeEventListener("blur", disableScrollZoom);
      container.removeEventListener("mouseout", disableScrollZoom);
      map.remove();
    };
  }, [lat, lng, markerLabel]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full bg-gray-100"
      role="region"
      aria-label="Store location map"
    />
  );
}
