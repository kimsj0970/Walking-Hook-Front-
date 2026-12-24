import api from './authApi';
import type { FishSpecies } from './fishSpecies';

/**
 * 조행기 시즌 정보 (백엔드 season 모듈).
 *
 * 루어 카페 조행기 본문을 포인트·구역·권역별로 센 숫자다. 원문은 없고 통계만 있다.
 * - 요약: 지도 원 크기와 "이 달 많이 나온 곳" 목록에 쓴다.
 * - 포인트: 핀을 눌렀을 때 아래 상세에 쓴다.
 */

/** 12칸 배열. 0번이 1월. */
export type Months = number[];

export interface SeasonMeta {
  version: string;
  dataFrom: string;
  dataTo: string;
  totalPosts: number;
  monthTotals: Months;
  source: string;
}

export interface SeasonSpeciesMonths {
  code: FishSpecies;
  months: Months;
}

export interface SeasonRegion {
  region: string;
  lat: number;
  lng: number;
  posts: number;
  months: Months;
  species: SeasonSpeciesMonths[];
}

export type SeasonScope = 'POINT' | 'AREA';

export interface SeasonPointSummary {
  pointId: string;
  scope: SeasonScope;
  label: string;
  posts: number;
  months: Months;
  species: SeasonSpeciesMonths[];
}

export interface SeasonSummary {
  meta: SeasonMeta | null;
  regions: SeasonRegion[];
  points: SeasonPointSummary[];
}

export interface Range {
  min: number;
  max: number;
  n: number;
}

export interface RangeWithMedian extends Range {
  median: number;
}

export interface SpeciesTackle {
  code: FishSpecies;
  posts: number;
  metalJigG: RangeWithMedian | null;
  jigheadG: RangeWithMedian | null;
  rodFt: RangeWithMedian | null;
  pe: RangeWithMedian | null;
  /** 그 어종 글에 적힌 루어 종류·기법 (2편 이상, 많은 순 3개). 시드 2026-12-22.8 부터 */
  lureTypes?: { type: string; count: number }[];
  techniques?: { type: string; count: number }[];
}

export type TimeOfDay = 'DAWN' | 'DAY' | 'DUSK' | 'NIGHT';

export interface SeasonDetail {
  posts: number;
  boat: number;
  shore: number;
  years: Record<string, number>;
  months: Months;
  species: (SeasonSpeciesMonths & { total: number })[];
  waterTemp: (Range | null)[];
  timeOfDay: Record<TimeOfDay, Months>;
  skunk: Months;
  crowded: Months;
  windWave: Months;
  lureTypes: { type: string; count: number }[];
  techniques: { type: string; count: number }[];
  tackle: {
    metalJigG: RangeWithMedian | null;
    jigheadG: RangeWithMedian | null;
    rodFt: RangeWithMedian | null;
    pe: RangeWithMedian | null;
    reel: { size: number; count: number }[];
    /** 어종 하나만 다룬 워킹 글의 채비. 그 어종 가운데값에서 크게 벗어난 값은 집계 때 버렸다 */
    bySpecies: SpeciesTackle[];
    /** 글 절반 이상이 선상인 곳. 이때 bySpecies 는 비어 있다 */
    mostlyBoat: boolean;
  };
  sizesCm: { code: FishSpecies; median: number; p90: number; max: number; n: number }[];
  insights: string[];
  dataFrom: string;
  dataTo: string;
}

export interface SeasonGroup {
  scope: SeasonScope;
  /** POINT 면 포인트 이름, AREA 면 "후포 일대" 같은 구역 이름 */
  label: string;
  region: string;
  posts: number;
  detail: SeasonDetail;
}

export interface PointSeason {
  pointId: string;
  meta: SeasonMeta | null;
  labels: Record<'timeOfDay' | 'lureTypes' | 'techniques', Record<string, string>>;
  own: SeasonGroup | null;
  area: SeasonGroup | null;
  /** 권역 값. 3D 보기에서 own·area 가 비었을 때 쓴다. 서버가 옛 버전이면 없다 */
  region?: {
    label: string;
    species: SeasonSpeciesMonths[];
    tempLabel: string | null;
    waterTemp: (Range | null)[] | null;
  } | null;
}

let summaryCache: Promise<SeasonSummary> | null = null;

/** 지도 요약. 시드로만 바뀌므로 화면을 다시 열어도 한 번만 받는다. */
export function fetchSeasonSummary(): Promise<SeasonSummary> {
  if (!summaryCache) {
    summaryCache = api.get('/migratory-fish-points/season')
      .then(({ data }) => (data.data ?? { meta: null, regions: [], points: [] }) as SeasonSummary)
      .catch((e) => { summaryCache = null; throw e; });
  }
  return summaryCache;
}

const pointCache = new Map<string, Promise<PointSeason>>();

export function fetchPointSeason(pointId: string): Promise<PointSeason> {
  let p = pointCache.get(pointId);
  if (!p) {
    p = api.get(`/migratory-fish-points/${pointId}/season`)
      .then(({ data }) => data.data as PointSeason)
      .catch((e) => { pointCache.delete(pointId); throw e; });
    pointCache.set(pointId, p);
  }
  return p;
}

/** 포인트 상세에서 보여 줄 그룹. 포인트 자체 글이 충분하면 그것, 아니면 구역. */
export const OWN_MIN_POSTS = 5;

export function pickGroup(s: PointSeason | null | undefined): SeasonGroup | null {
  if (!s) return null;
  if (s.own && (s.own.posts >= OWN_MIN_POSTS || !s.area)) return s.own;
  return s.area ?? s.own;
}

/** 달 m(0~11)·어종 code 기준 글 수. code 가 null 이면 전체. */
export function countFor(
  item: { months: Months; species: SeasonSpeciesMonths[] },
  month: number,
  code: FishSpecies | null,
): number {
  if (!code) return item.months[month] ?? 0;
  return item.species.find((s) => s.code === code)?.months[month] ?? 0;
}

export function formatPeriod(meta: SeasonMeta | null): string {
  if (!meta) return '';
  const f = (d: string) => d.slice(0, 7).replace('-', '.');
  return `${f(meta.dataFrom)} ~ ${f(meta.dataTo)} 조행기 ${meta.totalPosts.toLocaleString()}건`;
}
