import { useEffect } from 'react';
import L from 'leaflet';
import { MapContainer, TileLayer, Polyline, CircleMarker, Popup, useMap, useMapEvents } from 'react-leaflet';

function Controls({ center, focus, onClick }) {
  const map = useMap();
  useEffect(() => { if (focus) map.fitBounds(L.polyline(focus.line).getBounds(), { maxZoom: 17, padding: [40, 40] }); }, [focus, map]);
  useEffect(() => {
    const watch = new ResizeObserver(() => map.invalidateSize());
    watch.observe(map.getContainer());
    return () => watch.disconnect();
  }, [map]);
  useEffect(() => { if (center) map.setView(center, 14); }, [center, map]);
  useMapEvents({ click: (e) => onClick([e.latlng.lat, e.latlng.lng]) });
  return null;
}

export default function MapView({ center, closures, frequent, detours, picked, onClick, focus, pending, draft, onTicket }) {
  return (
    <MapContainer center={[48, 67]} zoom={5} className="map">
      <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="© OpenStreetMap" />
      <Controls center={center} focus={focus} onClick={onClick} />
      {focus && <Polyline key={JSON.stringify(focus.line)} positions={focus.line} pathOptions={{ color: '#ffcc00', weight: 18 }} />}
      {pending.map((t) => (
        <Polyline key={t.id} positions={t.line} bubblingMouseEvents={false}
          eventHandlers={{ click: () => onTicket(t) }} pathOptions={{ color: '#6b7280', weight: 8 }} />
      ))}
      {draft?.line && <Polyline positions={draft.line} pathOptions={{ color: '#6b7280', weight: 6, dashArray: '6 8' }} />}
      {draft?.map((p, i) => <CircleMarker key={`a${i}`} center={p} radius={7} pathOptions={{ color: '#6b7280' }} />)}
      {frequent.map((r, i) => (
        <Polyline key={`f${i}`} positions={r.line} pathOptions={{ color: '#2456d6', weight: 4, opacity: 0.6 }} />
      ))}
      {detours.map((line, i) => (
        <Polyline key={`d${i}`} positions={line} pathOptions={{ color: '#12924a', weight: 6 }} />
      ))}
      {closures.map((c) => (
        <Polyline key={c.id} positions={c.line} pathOptions={c.approx ? { color: '#f97316', weight: 6, dashArray: '8 10' } : { color: '#d92d20', weight: 8 }}>
          <Popup>
            <b>{c.street}</b><br />{c.reason}
            {c.approx && <><br />Точный участок не определён</>}
            {c.until && <><br />До {c.until}</>}
            {/^https?:\/\//.test(c.source) && <><br /><a href={c.source} target="_blank" rel="noreferrer">Источник</a></>}
          </Popup>
        </Polyline>
      ))}
      {picked.map((p, i) => <CircleMarker key={i} center={p} radius={7} pathOptions={{ color: '#111827' }} />)}
    </MapContainer>
  );
}
