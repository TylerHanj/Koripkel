// История поездок хранится только в браузере пользователя.
import { distance } from './geo';

const KEY = 'objezd.trips';
const GAP = 5 * 60 * 1000;

export function loadTrips() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
export function saveTrips(trips) {
  localStorage.setItem(KEY, JSON.stringify(trips.slice(-100)));
}
export const clearTrips = () => localStorage.removeItem(KEY);

export function addPoint(trips, point, time = Date.now()) {
  const last = trips[trips.length - 1];
  if (!last || time - last.time > GAP) return [...trips, { time, line: [point] }];
  if (distance(last.line[last.line.length - 1], point) < 30) return trips;
  return [...trips.slice(0, -1), { time, line: [...last.line, point] }];
}

// Частый маршрут: 2+ поездки с близкими началом и концом (в радиусе 300 м)
export function frequentRoutes(trips) {
  const groups = [];
  for (const t of trips) {
    if (t.line.length < 2) continue;
    const start = t.line[0];
    const end = t.line[t.line.length - 1];
    if (distance(start, end) < 300) continue;
    const g = groups.find((g) => distance(g.start, start) < 300 && distance(g.end, end) < 300);
    if (g) { g.count++; g.line = t.line; g.time = t.time; }
    else groups.push({ start, end, line: t.line, count: 1, time: t.time });
  }
  return groups.filter((g) => g.count >= 2).sort((a, b) => b.time - a.time).slice(0, 10);
}
