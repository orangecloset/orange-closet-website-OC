import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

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

    const map = L.map(container, {
      center: [lat, lng],
      zoom: 17,
      scrollWheelZoom: false,
      attributionControl: false,
    });

    // CARTO Positron: a clean, minimal basemap with far fewer POI icons than OSM default.
    L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      maxZoom: 20,
    }).addTo(map);

    const icon = L.divIcon({
      className: "",
      html: PIN_HTML,
      iconSize: [32, 42],
      iconAnchor: [16, 42],
    });

    L.marker([lat, lng], { icon, title: label ?? "" }).addTo(map);

    // Enable wheel zoom only while interacting with the map so page scrolling isn't hijacked.
    map.on("click focus", () => map.scrollWheelZoom.enable());
    map.on("blur mouseout", () => map.scrollWheelZoom.disable());

    const observer = new ResizeObserver(() => map.invalidateSize());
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
      aria-label="Store location map"
    />
  );
}
