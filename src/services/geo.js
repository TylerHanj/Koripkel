// Геокодинг (Nominatim), маршруты (OSRM) и геометрия.
// Публичные серверы годятся только для прототипа: у них жёсткие лимиты.
const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

export function distance(a, b) {
  const x = rad(b[1] - a[1]) * Math.cos(rad((a[0] + b[0]) / 2));
  const y = rad(b[0] - a[0]);
  return Math.hypot(x, y) * R;
}

// точки линии с шагом около 20 м
function densify(line) {
  const out = [];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const n = Math.max(1, Math.ceil(distance(a, b) / 20));
    for (let k = 0; k < n; k++)
      out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  out.push(line[line.length - 1]);
  return out;
}

// true, если маршрут идёт вдоль перекрытия (простое пересечение не считается)
export function isBlocked(route, closure) {
  const r = densify(route);
  const c = densify(closure);
  const shared = c.filter((p) => r.some((q) => distance(p, q) < 20)).length;
  return shared >= Math.min(4, c.length);
}

let queue = Promise.resolve();
function nominatim(params) {
  // не чаще 1 запроса в секунду
  const job = queue.then(async () => {
    const url = `https://nominatim.openstreetmap.org/search?format=json&${params}`;
    const data = await (await fetch(url)).json();
    return data;
  });
  queue = job.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 1100)));
  return job;
}

export async function geocode(query) {
  const [hit] = await nominatim(`limit=1&q=${encodeURIComponent(query)}`);
  return hit ? [+hit.lat, +hit.lon] : null;
}

// все куски улицы в виде линий: запасной вариант, когда адреса участка не найдены
export async function streetLines(street, city) {
  const q = encodeURIComponent(`${street}, ${city}`);
  const data = await nominatim(`limit=20&polygon_geojson=1&q=${q}`);
  return data
    .filter((d) => d.geojson?.type === 'LineString')
    .map((d) => d.geojson.coordinates.map(([lng, lat]) => [lat, lng]));
}

export async function routes(points) {
  const path = points.map((p) => `${p[1]},${p[0]}`).join(';');
  const alt = points.length === 2 ? '&alternatives=3' : '';
  const url = `https://router.project-osrm.org/route/v1/driving/${path}?overview=full&geometries=geojson${alt}`;
  const data = await (await fetch(url)).json();
  if (data.code !== 'Ok') return [];
  return data.routes.map((r) => ({
    length: r.distance,
    line: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
  }));
}

// Кратчайший путь start→end, не проходящий по перекрытиям.
// OSRM не умеет исключать участки, поэтому пробуем точки сбоку от них.
export async function findDetour(start, end, closures) {
  const free = (r) => closures.every((c) => !isBlocked(r.line, c.line));
  let found = (await routes([start, end])).filter(free);
  if (!found.length) {
    const hit = closures[0].line;
    const mid = hit[Math.floor(hit.length / 2)];
    for (const m of [350, 800, 1500]) {
      const dLat = m / 111000;
      const dLng = dLat / Math.cos(rad(mid[0]));
      for (const [y, x] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const via = [mid[0] + y * dLat, mid[1] + x * dLng];
        found.push(...(await routes([start, via, end])).filter(free));
      }
      if (found.length) break;
    }
  }
  return found.sort((a, b) => a.length - b.length)[0]?.line ?? null;
}
