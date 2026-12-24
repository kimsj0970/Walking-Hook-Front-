import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MapTypeControl from '../components/map/MapTypeControl';
import MyLocationControl from '../components/map/MyLocationControl';
import { PROVINCE_LABELS } from '../api/fishingPointApi';
import {
  fetchAllMigratoryFishPointMapMarkers,
  type MigratoryFishPointMapMarker,
} from '../api/migratoryFishPointApi';
import { usePageMeta } from '../lib/usePageMeta';
import styles from './Point3dMapPage.module.css';

const MAX_RESULTS = 8;

/** 3D 를 보고 돌아왔을 때 보던 자리에서 이어 고르게 한다. 새로고침하면 처음(전국)부터다. */
let lastView: { lat: number; lng: number; level: number } | null = null;

function loadKakaoSDK(appKey: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ((window as any).kakao?.maps) { resolve(); return; }
    const script = document.createElement('script');
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${appKey}&autoload=false&libraries=clusterer`;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('카카오맵 로드 실패'));
    document.head.appendChild(script);
  });
}

/** 핀 말풍선. 이름은 textContent 로만 넣는다. */
function buildBubble(name: string, onOpen: () => void, onClose: () => void): HTMLElement {
  const box = document.createElement('div');
  box.className = styles.bubble;
  const title = document.createElement('strong');
  title.textContent = name;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = styles.bubbleClose;
  close.setAttribute('aria-label', '닫기');
  close.textContent = '✕';
  close.onclick = onClose;
  const open = document.createElement('button');
  open.type = 'button';
  open.className = styles.bubbleOpen;
  open.textContent = '3D로 보기';
  open.onclick = onOpen;
  box.append(title, close, open);
  return box;
}

/**
 * 3D 포인트 — 홈 바로가기 맨 앞 칸이 연다.
 * 지도에 핀이 바로 뜨고, 핀을 누르면 `/map/3d/:pointId` 로 들어간다.
 */
export default function Point3dMapPage() {
  usePageMeta('3D 포인트', '낚시 포인트를 3D 지형으로 미리 둘러보세요.');
  const navigate = useNavigate();
  const mapRef = useRef<HTMLDivElement>(null);
  const focusRef = useRef<(id: string) => void>(() => {});
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [points, setPoints] = useState<MigratoryFishPointMapMarker[]>([]);
  const [query, setQuery] = useState('');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [mapForControl, setMapForControl] = useState<any>(null);

  const open = useCallback((p: MigratoryFishPointMapMarker) => {
    navigate(`/map/3d/${p.id}?name=${encodeURIComponent(p.name)}`);
  }, [navigate]);

  useEffect(() => {
    let cancelled = false;
    const appKey = import.meta.env.VITE_KAKAO_MAP_KEY as string | undefined;
    const sdk = appKey ? loadKakaoSDK(appKey) : Promise.reject(new Error('카카오맵 키 없음'));

    Promise.all([fetchAllMigratoryFishPointMapMarkers(), sdk]).then(([list]) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const kakao = (window as any).kakao;
      kakao.maps.load(() => {
        if (cancelled || !mapRef.current) return;
        const map = new kakao.maps.Map(mapRef.current, {
          center: new kakao.maps.LatLng(lastView?.lat ?? 36.0, lastView?.lng ?? 127.8),
          level: lastView?.level ?? 13,
        });
        setMapForControl(map);
        requestAnimationFrame(() => {
          const center = map.getCenter();
          map.relayout();
          map.setCenter(center);
        });
        kakao.maps.event.addListener(map, 'idle', () => {
          const c = map.getCenter();
          lastView = { lat: c.getLat(), lng: c.getLng(), level: map.getLevel() };
        });

        // 말풍선은 하나만 띄운다. 다른 핀을 누르면 그리로 옮겨 간다.
        const bubble = new kakao.maps.InfoWindow({ removable: false, zIndex: 10 });
        const show = (p: MigratoryFishPointMapMarker, marker: unknown) => {
          bubble.setContent(buildBubble(p.name, () => open(p), () => bubble.close()));
          bubble.open(map, marker);
        };
        kakao.maps.event.addListener(map, 'click', () => bubble.close());

        const markers = new Map<string, unknown>();
        for (const p of list) {
          const marker = new kakao.maps.Marker({
            position: new kakao.maps.LatLng(p.latitude, p.longitude),
            title: p.name,
          });
          kakao.maps.event.addListener(marker, 'click', () => show(p, marker));
          markers.set(p.id, marker);
        }
        new kakao.maps.MarkerClusterer({
          map, markers: [...markers.values()], gridSize: 60, averageCenter: true, minLevel: 5,
        });

        const byId = new Map(list.map((p) => [p.id, p]));
        focusRef.current = (id) => {
          const p = byId.get(id);
          if (!p) return;
          // 묶음이 풀리는 배율까지 당긴 뒤 말풍선을 연다.
          map.setLevel(4);
          map.setCenter(new kakao.maps.LatLng(p.latitude, p.longitude));
          show(p, markers.get(id));
        };
        setPoints(list);
        setStatus('ready');
      });
    }).catch(() => { if (!cancelled) setStatus('error'); });

    return () => { cancelled = true; };
  }, [attempt, open]);

  // 띄어 쓴 낱말은 모두 들어 있어야 한다("울진 방파제").
  const found = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return null;
    return points.filter((p) => {
      const text = `${p.name} ${PROVINCE_LABELS[p.province] ?? ''} ${p.region}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [points, query]);

  const pick = (id: string) => {
    setQuery('');
    focusRef.current(id);
  };

  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <button type="button" className={styles.back} onClick={() => navigate('/')}>닫기</button>
        <h1 className={styles.title}>3D 포인트</h1>
        <form className={styles.searchBox} role="search"
          onSubmit={(e) => { e.preventDefault(); if (found?.[0]) pick(found[0].id); }}>
          <input
            type="search"
            className={styles.search}
            value={query}
            disabled={status !== 'ready'}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }}
            placeholder="이름이나 지역으로 찾기"
            aria-label="포인트 이름이나 지역으로 찾기"
          />
          {found && (
            <ul className={styles.results}>
              {found.length === 0 && <li className={styles.none}>찾는 포인트가 없습니다.</li>}
              {found.slice(0, MAX_RESULTS).map((p) => (
                <li key={p.id}>
                  <button type="button" className={styles.result} onClick={() => pick(p.id)}>
                    <span className={styles.resultName}>{p.name}</span>
                    <span className={styles.resultRegion}>{PROVINCE_LABELS[p.province] ?? ''} {p.region}</span>
                  </button>
                </li>
              ))}
              {found.length > MAX_RESULTS && <li className={styles.none}>외 {found.length - MAX_RESULTS}곳. 더 자세히 적어 보세요.</li>}
            </ul>
          )}
        </form>
      </header>

      <div className={styles.mapWrap}>
        <div ref={mapRef} className={styles.map} />
        <MapTypeControl map={mapForControl} />
        <MyLocationControl map={mapForControl} />
        {status === 'ready' && <p className={styles.hint}>핀을 누르면 3D로 볼 수 있어요</p>}
        {status !== 'ready' && (
          <div className={styles.overlay} role={status === 'error' ? 'alert' : undefined}>
            {status === 'loading' ? '지도를 불러오는 중' : '지도를 불러오지 못했습니다.'}
            {status === 'error' && (
              <button type="button" className={styles.retry}
                onClick={() => { setStatus('loading'); setAttempt((n) => n + 1); }}>다시 시도</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
