import { useEffect, useRef } from "react";
import { Map, Marker, NavigationControl, type MapOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./StoreMap.css";

type StoreMapProps = {
  lat: number;
  lng: number;
  label?: string;
};

const POI_ZOOM = 17.5;

type MapStyle = Exclude<NonNullable<MapOptions["style"]>, string>;
type MapLayer = MapStyle["layers"][number];
type FillLayer = Extract<MapLayer, { type: "fill" }>;
type LineLayer = Extract<MapLayer, { type: "line" }>;
type SymbolLayer = Extract<MapLayer, { type: "symbol" }>;
type StyleExpression = Extract<
  NonNullable<NonNullable<FillLayer["paint"]>["fill-color"]>,
  unknown[]
>;
type MatchPair = [string | string[], string | number];

const byClass = (pairs: MatchPair[], fallback: string | number): StyleExpression => {
  const [[firstClass, firstValue], ...remainingPairs] = pairs;
  return [
    "match",
    ["get", "class"],
    firstClass,
    firstValue,
    ...remainingPairs.flat(),
    fallback,
  ];
};

const lineWidth = (scale: number): StyleExpression => [
  "interpolate",
  ["exponential", 1.6],
  ["zoom"],
  13,
  byClass(
    [
      [["trunk", "primary", "motorway"], 3 * scale],
      [["secondary", "tertiary"], 2.5 * scale],
    ],
    scale,
  ),
  18,
  byClass(
    [
      [["trunk", "primary", "motorway"], 26 * scale],
      [["secondary", "tertiary"], 22 * scale],
      ["minor", 15 * scale],
    ],
    7 * scale,
  ),
] as StyleExpression;

const areaLayer = (
  id: string,
  sourceLayer: string,
  color: NonNullable<NonNullable<FillLayer["paint"]>["fill-color"]>,
  filter?: NonNullable<FillLayer["filter"]>,
): FillLayer => ({
  id,
  type: "fill" as const,
  source: "omt",
  "source-layer": sourceLayer,
  paint: { "fill-color": color },
  ...(filter ? { filter } : {}),
});

const roadLayer = (
  id: string,
  color: NonNullable<NonNullable<LineLayer["paint"]>["line-color"]>,
  scale: number,
): LineLayer => ({
  id,
  type: "line" as const,
  source: "omt",
  "source-layer": "transportation",
  filter: [
    "in",
    ["get", "class"],
    ["literal", ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service"]],
  ],
  layout: {
    "line-cap": "round" as const,
    "line-join": "round" as const,
    "line-sort-key": byClass(
      [
        [["motorway", "trunk"], 5],
        ["primary", 4],
        ["secondary", 3],
        ["tertiary", 2],
      ],
      1,
    ),
  },
  paint: { "line-color": color, "line-width": lineWidth(scale) },
});

const labelLayer = (
  id: string,
  sourceLayer: string,
  size: number,
  color: NonNullable<NonNullable<SymbolLayer["paint"]>["text-color"]>,
  options: {
    minzoom?: number;
    layout?: Partial<NonNullable<SymbolLayer["layout"]>>;
  } = {},
): SymbolLayer => ({
  id,
  type: "symbol" as const,
  source: "omt",
  "source-layer": sourceLayer,
  ...(options.minzoom !== undefined ? { minzoom: options.minzoom } : {}),
  layout: {
    "text-field": ["get", "name"],
    "text-font": ["Noto Sans Regular"],
    "text-size": size,
    "text-max-width": 8,
    ...options.layout,
  },
  paint: {
    "text-color": color,
    "text-halo-color": "#fff",
    "text-halo-width": 1.5,
  },
});

const mapStyle: MapStyle = {
  version: 8 as const,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    omt: { type: "vector" as const, url: "https://tiles.openfreemap.org/planet" },
  },
  layers: [
    {
      id: "bg",
      type: "background" as const,
      paint: { "background-color": "#f2efe9" },
    },
    areaLayer(
      "landuse",
      "landuse",
      byClass(
        [
          ["residential", "#e0dfdf"],
          ["commercial", "#f2dad9"],
          ["retail", "#ffd6d1"],
          [["school", "college", "university", "hospital"], "#ffffe5"],
        ],
        "#f2efe9",
      ),
    ),
    areaLayer("grass", "landcover", ["literal", "#cdebb0"], [
      "==",
      ["get", "class"],
      "grass",
    ]),
    areaLayer("park", "park", ["literal", "#c8facc"]),
    areaLayer("water", "water", ["literal", "#aad3df"]),
    {
      id: "stream",
      type: "line" as const,
      source: "omt",
      "source-layer": "waterway",
      paint: { "line-color": "#aad3df", "line-width": 2 },
    },
    areaLayer("building", "building", ["literal", "#d9d0c9"]),
    roadLayer(
      "casing",
      byClass(
        [
          [["motorway", "trunk"], "#c84e2f"],
          ["primary", "#a06b00"],
          ["secondary", "#707d05"],
        ],
        "#bbb",
      ),
      1.15,
    ),
    roadLayer(
      "fill",
      byClass(
        [
          [["motorway", "trunk"], "#f9b29c"],
          ["primary", "#fcd6a4"],
          ["secondary", "#f7fabf"],
        ],
        "#fff",
      ),
      0.9,
    ),
    labelLayer("road-name", "transportation_name", 12, ["literal", "#222"], {
      minzoom: 15,
      layout: { "symbol-placement": "line", "symbol-spacing": 400 },
    }),
    labelLayer(
      "poi-name",
      "poi",
      11,
      byClass(
        [
          ["hospital", "#bf0000"],
          [["bus", "parking"], "#0066cc"],
          [["shop", "grocery", "clothing_store"], "#8a2be2"],
        ],
        "#5c4a3d",
      ),
      {
        minzoom: POI_ZOOM,
        layout: {
          "text-padding": 12,
          "symbol-sort-key": ["get", "rank"],
        },
      },
    ),
    labelLayer("place-name", "place", 14, ["literal", "#444"]),
  ],
};

export default function StoreMap({ lat, lng, label }: StoreMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new Map({
      container,
      style: mapStyle,
      center: [lng, lat],
      zoom: 13,
      attributionControl: false,
    });

    map.addControl(
      new NavigationControl({ showCompass: false, showZoom: true }),
      "top-left",
    );
    const marker = new Marker({ color: "#111" }).setLngLat([lng, lat]);
    marker.getElement().title = label ?? "Store location";
    marker.addTo(map);

    const observer = new ResizeObserver(() => map.resize());
    observer.observe(container);

    return () => {
      observer.disconnect();
      map.remove();
    };
  }, [lat, lng, label]);

  return (
    <div
      ref={containerRef}
      className="store-map h-full w-full bg-gray-100"
      role="region"
      aria-label="Store location map"
    />
  );
}
