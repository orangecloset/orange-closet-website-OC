import { useEffect, useRef } from "react";
import { Map as MapLibreMap, Marker } from "maplibre-gl";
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

export default function StoreMap({ lat, lng, label }: StoreMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new MapLibreMap({
      container,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [lng, lat],
      zoom: 14,
      scrollZoom: false,
      attributionControl: { compact: true },
    });

    map.once("style.load", () => {
      for (const layer of map.getStyle().layers) {
        const isStreetName = layer.id.startsWith("highway-name-");

        if (layer.type === "symbol" && !isStreetName) {
          map.setLayoutProperty(layer.id, "visibility", "none");
        }
      }
    });

    const markerElement = document.createElement("div");
    markerElement.innerHTML = PIN_HTML;
    markerElement.setAttribute("aria-label", label ?? "Store location");
    markerElement.setAttribute("role", "img");

    new Marker({ element: markerElement, anchor: "bottom" })
      .setLngLat([lng, lat])
      .addTo(map);

    map.on("click", () => map.scrollZoom.enable());
    map.on("mouseout", () => map.scrollZoom.disable());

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
      className="h-full w-full bg-gray-100"
      role="region"
      aria-label="Store location map. Drag to move; click to enable scroll zoom."
    />
  );
}
