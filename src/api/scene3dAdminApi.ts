import api from './authApi';

/** 관리자 3D 맵 관리 (`/admin/scene3d`). ADMIN 만 쓸 수 있다. */

export type SceneFilter = 'ALL' | 'WITH_FILE' | 'WITHOUT_FILE';
export type SceneSort = 'NAME' | 'RECENT';

export interface SceneRow {
  pointId: string;
  name: string;
  province: string;
  region: string;
  enabled: boolean;
  hasFile: boolean;
  /** 파일을 만들었거나 올린 시각(ISO). 파일이 없으면 null */
  fileAt: string | null;
  fileSize: number | null;
  /** 관리자 페이지에서 올린 파일인지. false 면 처음에 한꺼번에 넣은 것 */
  uploaded: boolean;
  /** 같은 파일을 쓰는 다른 포인트 이름 */
  sharedWith: string[];
}

export interface SceneList {
  page: { content: SceneRow[]; page: number; size: number; totalElements: number; totalPages: number };
  withFile: number;
  withoutFile: number;
}

export interface SceneHistoryRow {
  at: string;
  actor: string;
  /** 장면 이름. null 이면 그때 파일이 없었다 */
  before: string | null;
  after: string | null;
  /** 되돌릴 수 있을 때만, 바꾸기 전 파일의 날짜(ISO) */
  beforeAt: string | null;
}

export async function fetchScenes(params: {
  keyword?: string; filter: SceneFilter; sort: SceneSort; page: number; size: number;
}): Promise<SceneList> {
  const { data } = await api.get('/admin/scene3d', { params });
  return data.data as SceneList;
}

/** pointId 를 비우면 파일 안에 적힌 포인트 모두에 붙는다. 돌려주는 값은 바뀐 포인트 이름. */
export async function uploadScene(file: File, pointId?: string, all = false): Promise<string[]> {
  const form = new FormData();
  form.append('file', file);
  if (pointId) form.append('pointId', pointId);
  form.append('all', String(all));
  const { data } = await api.post('/admin/scene3d', form, { timeout: 120_000 });
  return data.data.appliedTo as string[];
}

export async function deleteScene(pointId: string): Promise<void> {
  await api.delete(`/admin/scene3d/${pointId}`);
}

export async function fetchSceneHistory(pointId: string): Promise<SceneHistoryRow[]> {
  const { data } = await api.get(`/admin/scene3d/${pointId}/history`);
  return data.data as SceneHistoryRow[];
}

export async function restoreScene(pointId: string, scene: string): Promise<void> {
  await api.post(`/admin/scene3d/${pointId}/restore`, { scene });
}
