import api from './authApi';

/**
 * 포인트 3D 보기 (`/map/3d/:pointId`).
 * 받은 응답은 풀어 보지 않고 3D 화면(public/scene3d/viewer.html)에 그대로 넘긴다 —
 * 웹과 앱이 같은 화면을 쓰므로, 모양 바꾸기는 그 안에서 한 번만 한다.
 */

/** 장면 파일. 로그인이 필요하다. 아직 3D 가 없는 포인트면 404. */
export async function fetchPointScene(pointId: string): Promise<ArrayBuffer> {
  const { data } = await api.get(`/migratory-fish-points/${pointId}/scene3d`, { responseType: 'arraybuffer' });
  return data as ArrayBuffer;
}

/** 바다 상태 — 13km 안 관측소 값. 서버가 포인트별로 10분 보관한다. */
export async function fetchPointConditions(pointId: string): Promise<unknown> {
  const { data } = await api.get(`/migratory-fish-points/${pointId}/conditions`);
  return data.data;
}
