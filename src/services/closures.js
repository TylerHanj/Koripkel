import { geocode, routes, streetLines } from './geo';

export async function loadClosures(city) {
  const res = await fetch(`/api/closures?city=${encodeURIComponent(city)}`);
  if (!res.ok) throw new Error('Сервер анализа новостей не отвечает');
  const items = await res.json();
  const result = [];
  for (const item of items) {
    const a = await geocode(`${item.from}, ${city}`);
    const b = await geocode(`${item.to}, ${city}`);
    const id = `${item.street}|${item.from}|${item.to}`;
    const [road] = a && b ? await routes([a, b]) : [];
    if (road) {
      result.push({ ...item, id, line: road.line });
      continue;
    }
    const lines = await streetLines(item.street, city);
    if (lines.length) result.push({ ...item, id, line: lines, approx: true });
    else console.warn('Не найдено на карте:', item);
  }
  return { list: result, skipped: items.length - result.length };
}

export async function demoClosure(center) {
  const [road] = await routes([
    [center[0], center[1] - 0.006],
    [center[0], center[1] + 0.006],
  ]);
  if (!road) throw new Error('Не удалось построить демо-участок');
  return { id: 'demo', street: 'Демо-перекрытие (не настоящее)', reason: 'проверка приложения', line: road.line };
}
