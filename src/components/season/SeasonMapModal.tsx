import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FISH_SPECIES_LABELS, type FishSpecies } from '../../api/fishSpecies';
import {
  fetchAllMigratoryFishPointMapMarkers,
  type MigratoryFishPointMapMarker,
} from '../../api/migratoryFishPointApi';
import {
  countFor,
  fetchPointSeason,
  fetchSeasonSummary,
  formatPeriod,
  type PointSeason,
  type SeasonPointSummary,
  type SeasonSummary,
} from '../../api/seasonApi';
import MapTypeControl from '../map/MapTypeControl';
import MyLocationControl from '../map/MyLocationControl';
import DistanceMeasureControl, { type DistanceMeasureApi } from '../map/DistanceMeasureControl';
import SeasonDetail from './SeasonDetail';
import styles from './SeasonMapModal.module.css';

/* eslint-disable @typescript-eslint/no-explicit-any */

const CHIP_COUNT = 9;

function loadKakao(appKey: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if ((window as any).kakao?.maps) { resolve(); return; }
    const script = document.createElement('script');
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${appKey}&autoload=false&libraries=clusterer`;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('카카오맵 스크립트 로드 실패'));
    document.head.appendChild(script);
  });
}

type Row = SeasonPointSummary & { marker: MigratoryFishPointMapMarker };

/**
 * 시즌 지도 — 홈 바로가기 「시즌 지도」.
 *
 * 조행기 2년치를 달·어종으로 걸러 지도에 그린다.
 *  · 파란 원: 권역 15곳, 그 달 그 어종 글이 많을수록 크다
 *  · 주황 점: 포인트, 같은 기준으로 크기가 바뀐다
 *  · 오른쪽: 많이 나온 곳 순위 → 누르면 그 포인트 시즌 상세
 *
 * 예전 「어종 현황」(이번 주 회원 조황)은 헤더 버튼으로 남겨 둔다.
 */
export default function SeasonMapModal({ onClose, onOpenWeekly }: {
  onClose: () => void;
  /** 이번 주 회원 조황 지도로 넘어간다 (예전 어종 현황) */
  onOpenWeekly?: () => void;
}) {
  const mapEl = useRef<HTMLDivElement>(null);
  const monthRowRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  /** 위성·현위치·거리 재기 컨트롤에 넘길 지도. 다른 지도 모달과 같은 컨트롤을 쓴다 */
  const [mapForControl, setMapForControl] = useState<any>(null);
  /* 거리 재기 중에는 점·원 클릭도 점 찍기로 넘긴다 */
  const measureRef = useRef<DistanceMeasureApi | null>(null);
  const regionOverlays = useRef<{ region: string; circle: any; label: any; el: HTMLDivElement }[]>([]);
  const pointOverlays = useRef<Map<string, { overlay: any; el: HTMLDivElement }>>(new Map());

  const appKey = import.meta.env.VITE_KAKAO_MAP_KEY as string | undefined;
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>(appKey ? 'loading' : 'error');
  const [errorMsg, setErrorMsg] = useState(appKey ? '' : '.env 파일에 VITE_KAKAO_MAP_KEY를 설정해주세요.');
  const [summary, setSummary] = useState<SeasonSummary | null>(null);
  const [markers, setMarkers] = useState<MigratoryFishPointMapMarker[]>([]);
  const [month, setMonth] = useState(new Date().getMonth());
  const [species, setSpecies] = useState<FishSpecies | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [region, setRegion] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [season, setSeason] = useState<PointSeason | null>(null);
  const [seasonStatus, setSeasonStatus] = useState<'idle' | 'loading' | 'error'>('idle');

  // 배경 스크롤 막기 (iOS 포함) — 다른 지도 모달과 같은 방식
  useEffect(() => {
    const y = window.scrollY;
    const b = document.body.style;
    b.overflow = 'hidden'; b.position = 'fixed'; b.top = `-${y}px`; b.width = '100%';
    return () => {
      b.overflow = ''; b.position = ''; b.top = ''; b.width = '';
      window.scrollTo(0, y);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // 폰에서 달 띠가 가로로 넘칠 때 고른 달이 보이게 옮긴다
  useEffect(() => {
    const row = monthRowRef.current;
    const btn = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && btn) row.scrollLeft = btn.offsetLeft - row.clientWidth / 2 + btn.clientWidth / 2;
  }, [month]);

  // 데이터
  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchSeasonSummary(), fetchAllMigratoryFishPointMapMarkers()])
      .then(([s, m]) => {
        if (cancelled) return;
        setSummary(s);
        setMarkers(m);
      })
      .catch(() => {
        if (!cancelled) { setErrorMsg('시즌 정보를 불러오지 못했습니다.'); setStatus('error'); }
      });
    return () => { cancelled = true; };
  }, []);

  const rows: Row[] = useMemo(() => {
    if (!summary) return [];
    const byId = new Map(markers.map((m) => [m.id, m]));
    return summary.points
      .map((p) => ({ ...p, marker: byId.get(p.pointId)! }))
      .filter((r) => r.marker && r.marker.latitude != null && r.marker.longitude != null);
  }, [summary, markers]);

  const regionOf = useMemo(() => {
    // 포인트 → 권역: 가장 가까운 권역 중심. 권역 원 클릭 필터에만 쓴다.
    const regs = summary?.regions ?? [];
    const m = new Map<string, string>();
    for (const r of rows) {
      let best = '', bd = Infinity;
      for (const g of regs) {
        const d = (g.lat - r.marker.latitude) ** 2 + (g.lng - r.marker.longitude) ** 2;
        if (d < bd) { bd = d; best = g.region; }
      }
      m.set(r.pointId, best);
    }
    return m;
  }, [rows, summary]);

  const speciesNames = useMemo(() => {
    const set = new Set<FishSpecies>();
    for (const r of summary?.regions ?? []) for (const s of r.species) set.add(s.code);
    return [...set]
      .filter((c) => FISH_SPECIES_LABELS[c])
      .sort((a, b) => FISH_SPECIES_LABELS[a].localeCompare(FISH_SPECIES_LABELS[b], 'ko'));
  }, [summary]);

  // 포인트 선택 → 상세 불러오기. 지도 점의 클릭 핸들러는 지도를 만들 때 한 번만 붙으므로 ref 로 최신 함수를 부른다.
  const reqRef = useRef<string | null>(null);
  const selectPoint = useCallback((id: string | null) => {
    reqRef.current = id;
    setSelected(id);
    setSeason(null);
    if (!id) { setSeasonStatus('idle'); return; }
    setSeasonStatus('loading');
    fetchPointSeason(id)
      .then((s) => { if (reqRef.current === id) { setSeason(s); setSeasonStatus('idle'); } })
      .catch(() => { if (reqRef.current === id) setSeasonStatus('error'); });
    const r = rows.find((x) => x.pointId === id);
    const kakao = (window as any).kakao;
    if (r && mapRef.current && kakao?.maps) {
      const map = mapRef.current;
      if (map.getLevel() > 9) map.setLevel(9);
      map.panTo(new kakao.maps.LatLng(r.marker.latitude, r.marker.longitude));
    }
  }, [rows]);
  const selectRef = useRef(selectPoint);
  useEffect(() => { selectRef.current = selectPoint; }, [selectPoint]);

  // 지도 만들기 — 데이터가 온 뒤 한 번
  useEffect(() => {
    if (!summary || status !== 'loading' || !appKey) return;
    let cancelled = false;
    loadKakao(appKey).then(() => {
      const kakao = (window as any).kakao;
      kakao.maps.load(() => {
        if (cancelled || !mapEl.current) return;
        const map = new kakao.maps.Map(mapEl.current, { center: new kakao.maps.LatLng(36.2, 127.9), level: 13 });
        mapRef.current = map;
        setMapForControl(map);
        requestAnimationFrame(() => { map.relayout(); map.setCenter(map.getCenter()); });

        regionOverlays.current = summary.regions.map((r) => {
          const pos = new kakao.maps.LatLng(r.lat, r.lng);
          const circle = new kakao.maps.Circle({
            center: pos, radius: 8000, strokeWeight: 2, strokeColor: '#ffffff', strokeOpacity: 0.9,
            fillColor: '#1D4FBF', fillOpacity: 0.55,
          });
          circle.setMap(map);
          kakao.maps.event.addListener(circle, 'click', (e: any) => {
            if (measureRef.current?.isMeasuring()) { measureRef.current.addLatLng(e.latLng); return; }
            setRegion((cur) => (cur === r.region ? null : r.region));
            selectRef.current(null);
          });
          const el = document.createElement('div');
          el.className = styles.regionLabel;
          const label = new kakao.maps.CustomOverlay({ position: pos, content: el, yAnchor: -0.35, zIndex: 3 });
          label.setMap(map);
          return { region: r.region, circle, label, el };
        });

        for (const r of rows) {
          const el = document.createElement('button');
          el.type = 'button';
          el.className = styles.dot;
          el.setAttribute('aria-label', r.marker.name);
          const pos = new kakao.maps.LatLng(r.marker.latitude, r.marker.longitude);
          el.addEventListener('click', (e) => {
            e.stopPropagation();
            if (measureRef.current?.isMeasuring()) { measureRef.current.addLatLng(pos); return; }
            selectRef.current(r.pointId);
          });
          const overlay = new kakao.maps.CustomOverlay({
            position: pos,
            content: el, xAnchor: 0.5, yAnchor: 0.5, zIndex: 4,
          });
          overlay.setMap(map);
          pointOverlays.current.set(r.pointId, { overlay, el: el as unknown as HTMLDivElement });
        }
        setStatus('ready');
      });
    }).catch((e: Error) => { if (!cancelled) { setErrorMsg(e.message); setStatus('error'); } });
    return () => { cancelled = true; };
  }, [summary, rows, status, appKey]);

  // 정리
  useEffect(() => () => {
    for (const r of regionOverlays.current) { r.circle.setMap(null); r.label.setMap(null); }
    for (const p of pointOverlays.current.values()) p.overlay.setMap(null);
  }, []);

  // 달·어종이 바뀌면 원과 점 크기를 다시 잡는다
  useEffect(() => {
    if (status !== 'ready' || !summary) return;
    const counts = summary.regions.map((r) => countFor(r, month, species));
    const max = Math.max(1, ...counts);
    regionOverlays.current.forEach((o, i) => {
      const c = counts[i];
      o.circle.setRadius(c > 0 ? 5000 + Math.sqrt(c / max) * 32000 : 3000);
      o.circle.setOptions({ fillOpacity: c > 0 ? 0.55 : 0.12, strokeColor: o.region === region ? '#0F172A' : '#ffffff' });
      const top = topSpecies(summary.regions[i], month);
      o.el.innerHTML = '';
      const b = document.createElement('b'); b.textContent = o.region;
      const s = document.createElement('span');
      s.textContent = species ? `${FISH_SPECIES_LABELS[species]} ${c}건` : (top || '글 적음');
      o.el.append(b, s);
    });
    const pc = rows.map((r) => countFor(r, month, species));
    const pmax = Math.max(1, ...pc);
    rows.forEach((r, i) => {
      const o = pointOverlays.current.get(r.pointId);
      if (!o) return;
      const c = pc[i];
      const size = c > 0 ? Math.round(7 + Math.sqrt(c / pmax) * 15) : 5;
      o.el.style.width = `${size}px`;
      o.el.style.height = `${size}px`;
      o.el.style.opacity = c > 0 ? '1' : '0.35';
      o.el.dataset.on = r.pointId === selected ? 'true' : 'false';
      o.overlay.setZIndex(r.pointId === selected ? 6 : c > 0 ? 5 : 4);
    });
  }, [status, summary, rows, month, species, region, selected]);

  const ranked = useMemo(() => {
    return rows
      .filter((r) => !region || regionOf.get(r.pointId) === region)
      .map((r) => {
        const c = countFor(r, month, species);
        const total = species ? (r.species.find((s) => s.code === species)?.months.reduce((a, b) => a + b, 0) ?? 0) : r.posts;
        /* 비율의 분모는 워킹 글 수(= 열두 달 합). 선상 글은 어종 숫자에 들어가지 않는다 */
        const shore = r.months.reduce((a, b) => a + b, 0);
        return { r, c, share: species && shore ? Math.round((total / shore) * 100) : null };
      })
      .filter((x) => x.c > 0)
      .sort((a, b) => b.c - a.c || b.r.posts - a.r.posts)
      .slice(0, 30);
  }, [rows, region, regionOf, month, species]);

  const pick = useCallback((code: FishSpecies | null) => {
    setSpecies(code);
    selectPoint(null);
  }, [selectPoint]);

  const chips = moreOpen ? speciesNames : speciesNames.slice(0, CHIP_COUNT);
  const pinned = species && !chips.includes(species) ? [species] : [];
  const selectedRow = rows.find((r) => r.pointId === selected) ?? null;
  const monthTotal = summary?.meta?.monthTotals?.[month] ?? 0;

  return (
    <div className={styles.backdrop}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label="시즌 지도">
        <div className={styles.header}>
          <div className={styles.titleBox}>
            <span className={styles.title}>시즌 지도</span>
            <span className={styles.subtitle}>이달 어디서 뭐가 나오나</span>
          </div>
          <div className={styles.headerRight}>
            <span className={styles.period}>{formatPeriod(summary?.meta ?? null)}</span>
            {onOpenWeekly && (
              <button type="button" className={styles.weekly} onClick={onOpenWeekly}>이번 주 회원 조황</button>
            )}
            <button type="button" className={styles.close} onClick={onClose} aria-label="닫기">✕</button>
          </div>
        </div>

        <div className={styles.filters}>
          <div className={styles.monthRow} ref={monthRowRef}>
            <span className={styles.filterLabel}>달</span>
            {Array.from({ length: 12 }, (_, m) => (
              <button key={m} type="button" className={m === month ? styles.monthOn : styles.month}
                onClick={() => setMonth(m)} aria-pressed={m === month}>{m + 1}월</button>
            ))}
          </div>
          <div className={styles.chipRow}>
            <span className={styles.filterLabel}>어종</span>
            <button type="button" className={!species ? styles.chipOn : styles.chip} onClick={() => pick(null)} aria-pressed={!species}>전체</button>
            {[...pinned, ...chips].map((c) => (
              <button key={c} type="button" className={c === species ? styles.chipOn : styles.chip}
                onClick={() => pick(c === species ? null : c)} aria-pressed={c === species}>
                {FISH_SPECIES_LABELS[c]}
              </button>
            ))}
            {speciesNames.length > CHIP_COUNT && (
              <button type="button" className={styles.more} onClick={() => setMoreOpen((v) => !v)}>
                {moreOpen ? '접기' : `더보기 +${speciesNames.length - CHIP_COUNT}`}
              </button>
            )}
          </div>
        </div>

        <div className={styles.body}>
          <div className={styles.mapBox}>
            <div ref={mapEl} className={styles.map} />
            {status !== 'ready' && (
              <div className={styles.overlay}>
                {status === 'loading' ? <div className={styles.spinner} /> : <p className={styles.error}>⚠️ {errorMsg}</p>}
              </div>
            )}
            <MapTypeControl map={mapForControl} />
            <MyLocationControl map={mapForControl} />
            <DistanceMeasureControl map={mapForControl} apiRef={measureRef} />
            <div className={styles.legend}>
              <span><i className={styles.legendCircle} /> 권역 · 클수록 그 달 글이 많음</span>
              <span><i className={styles.legendDot} /> 포인트</span>
            </div>
          </div>

          <aside className={styles.panel}>
            {selectedRow ? (
              <>
                <button type="button" className={styles.back} onClick={() => selectPoint(null)}>‹ 목록으로</button>
                <div className={styles.pointName}>{selectedRow.marker.name}</div>
                <div className={styles.pointSub}>{selectedRow.marker.region}</div>
                {seasonStatus === 'loading' && <div className={styles.spinner} />}
                {seasonStatus === 'error' && <p className={styles.error}>상세를 불러오지 못했습니다.</p>}
                {season && seasonStatus === 'idle' && (
                  <SeasonDetail season={season} month={month} onMonthChange={setMonth} />
                )}
              </>
            ) : (
              <>
                <div className={styles.panelHead}>
                  <div className={styles.panelTitle}>
                    {month + 1}월 {species ? FISH_SPECIES_LABELS[species] : '전체'} 많이 나온 곳
                  </div>
                  {region && (
                    <button type="button" className={styles.regionChip} onClick={() => setRegion(null)}>
                      {region} ✕
                    </button>
                  )}
                </div>
                <div className={styles.panelSub}>
                  {month + 1}월 전체 조행기 {monthTotal.toLocaleString()}건 중 포인트를 말한 글로 셌습니다.
                  {species && ` 비중은 그 포인트 글 가운데 ${FISH_SPECIES_LABELS[species]}이 적힌 비율입니다.`}
                </div>
                {ranked.length === 0 ? (
                  <p className={styles.empty}>이 조건으로 나온 글이 없습니다.</p>
                ) : (
                  <ol className={styles.list}>
                    <li className={styles.listHead} aria-hidden="true">
                      <span /><span>포인트</span><span>1월 → 12월</span><span>이 달</span><span>{species ? '비중' : ''}</span>
                    </li>
                    {ranked.map(({ r, c, share }, i) => (
                      <li key={r.pointId}>
                        <button type="button" className={styles.item} onClick={() => selectPoint(r.pointId)}>
                          <span className={styles.rank}>{i + 1}</span>
                          <span className={styles.itemName}>
                            {r.marker.name}
                            <small>{r.scope === 'AREA' ? r.label : r.marker.region}</small>
                          </span>
                          <Strip months={species ? (r.species.find((s) => s.code === species)?.months ?? []) : r.months} month={month} />
                          <span className={styles.num}>{c}건</span>
                          <span className={styles.share}>{share == null ? '' : `${share}%`}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

function topSpecies(r: { species: { code: FishSpecies; months: number[] }[] }, month: number): string {
  return r.species
    .map((s) => ({ code: s.code, n: s.months[month] ?? 0 }))
    .filter((s) => s.n >= 2 && FISH_SPECIES_LABELS[s.code])
    .sort((a, b) => b.n - a.n)
    .slice(0, 2)
    .map((s) => FISH_SPECIES_LABELS[s.code])
    .join(' · ');
}

function Strip({ months, month }: { months: number[]; month: number }) {
  const max = Math.max(1, ...months);
  return (
    <span className={styles.strip} aria-hidden="true">
      {Array.from({ length: 12 }, (_, m) => {
        const v = months[m] ?? 0;
        const a = v === 0 ? 0.08 : 0.25 + 0.75 * (v / max);
        return <span key={m} className={m === month ? styles.stripOn : undefined} style={{ background: `rgba(29,79,191,${a.toFixed(2)})` }} />;
      })}
    </span>
  );
}
