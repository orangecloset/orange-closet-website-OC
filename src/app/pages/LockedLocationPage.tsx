import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, MapPin, Navigation } from "lucide-react";
import { usePageTitle } from "../hooks/usePageTitle";
import StoreMap from "../components/StoreMap";

type PublicLocation = {
  storeName: string;
  locationText: string;
  locationUrl: string;
  locationLat: string;
  locationLng: string;
};

function parseCoordinate(value: string | undefined, min: number, max: number): number | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

export default function LockedLocationPage() {
  const [location, setLocation] = useState<PublicLocation | null>(null);
  const [error, setError] = useState(false);
  usePageTitle("Location");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/account/location")
      .then((response) => {
        if (!response.ok) throw new Error(`Location request failed: ${response.status}`);
        return response.json() as Promise<PublicLocation>;
      })
      .then((data) => {
        if (!cancelled) setLocation(data);
      })
      .catch((err: unknown) => {
        console.error("[location] failed to load public location", err);
        if (!cancelled) setError(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const lat = parseCoordinate(location?.locationLat, -90, 90);
  const lng = parseCoordinate(location?.locationLng, -180, 180);
  const hasMap = lat !== null && lng !== null;
  const googleMapsUrl =
    location?.locationUrl ||
    (hasMap ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` : "");

  return (
    <div className="min-h-dvh bg-white text-black">
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-black transition-colors mb-8"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Link>

        <div className="mb-6 sm:mb-8">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-wide uppercase">
            Location
          </h1>
          <p className="mt-1 text-xs uppercase tracking-widest text-gray-500">
            Visit us
          </p>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-gray-500">
            Unable to load the store location. Please try again.
          </p>
        ) : location ? (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 lg:gap-10 items-start">
            <div className="min-w-0">
              <div className="relative isolate border border-gray-100 bg-gray-100 overflow-hidden h-[320px] sm:h-[420px] lg:h-[520px]">
                {hasMap ? (
                  <StoreMap
                    lat={lat}
                    lng={lng}
                    label={location.storeName || "Store location"}
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center text-gray-400">
                    <MapPin className="h-8 w-8" strokeWidth={1.25} />
                    <p className="text-[11px] uppercase tracking-widest">
                      Map position not set
                    </p>
                  </div>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between gap-3 text-[10px] uppercase tracking-widest text-gray-400">
                <span>© OpenStreetMap contributors</span>
                {hasMap && (
                  <span className="hidden sm:inline">
                    {lat.toFixed(5)}, {lng.toFixed(5)}
                  </span>
                )}
              </div>
            </div>

            <aside className="border border-gray-200 p-5 sm:p-6">
              <p className="text-[10px] uppercase tracking-widest text-gray-500 mb-3">
                Store
              </p>
              <h2 className="text-lg font-semibold leading-snug">
                {location.storeName || "Our Store"}
              </h2>
              {location.locationText && (
                <p className="mt-3 text-sm text-gray-600 leading-relaxed whitespace-pre-line">
                  {location.locationText}
                </p>
              )}
              {googleMapsUrl && (
                <a
                  href={googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-6 inline-flex w-full items-center justify-center gap-2 border border-black bg-black px-6 py-3 text-[11px] uppercase tracking-widest text-white transition-colors hover:bg-white hover:text-black"
                >
                  <Navigation className="h-4 w-4" strokeWidth={1.5} />
                  Open in Google Maps
                </a>
              )}
            </aside>
          </div>
        ) : (
          <div className="min-h-[40vh]" aria-busy="true" />
        )}
      </section>
    </div>
  );
}
