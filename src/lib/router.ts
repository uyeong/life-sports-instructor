import { useEffect, useMemo, useState } from "react";
import type { RoutePath } from "../types/app";

interface RouteState {
  path: RoutePath;
  searchParams: URLSearchParams;
}

const VALID_PATHS: RoutePath[] = [
  "/",
  "/home",
  "/config",
  "/exam",
  "/result",
  "/wrong-note",
  "/history",
  "/settings",
];

function parseHash(): RouteState {
  const hash = window.location.hash || "#/";
  const hashWithoutSharp = hash.startsWith("#") ? hash.slice(1) : hash;
  const [rawPath = "/", rawSearch = ""] = hashWithoutSharp.split("?");
  const path = VALID_PATHS.includes(rawPath as RoutePath) ? (rawPath as RoutePath) : "/";
  return {
    path,
    searchParams: new URLSearchParams(rawSearch),
  };
}

function buildHash(path: RoutePath, searchParams?: URLSearchParams): string {
  if (!searchParams || [...searchParams.keys()].length === 0) {
    return `#${path}`;
  }
  return `#${path}?${searchParams.toString()}`;
}

export function useHashRouter() {
  const [route, setRoute] = useState<RouteState>(() => parseHash());

  useEffect(() => {
    const onHashChange = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHashChange);
    if (!window.location.hash) {
      window.location.hash = "#/";
    }
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigate = useMemo(
    () =>
      (path: RoutePath, params?: Record<string, string | null | undefined>) => {
        const searchParams = new URLSearchParams();
        if (params) {
          for (const [key, value] of Object.entries(params)) {
            if (typeof value === "string" && value.length > 0) {
              searchParams.set(key, value);
            }
          }
        }
        window.location.hash = buildHash(path, searchParams);
      },
    []
  );

  return {
    route,
    navigate,
  };
}
