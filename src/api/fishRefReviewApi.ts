import api from './authApi';

/**
 * 관리자 — 어종 사진 검수.
 * 사용자가 AI 어종 판별에 올린 사진(S3 fish-id/, 최대 90일 보관)에 어종을 확정해
 * 어종판별(kNN) 기준 사진으로 넣는다. 서버에는 판별용 벡터만 추가된다.
 */

export type CandidateStatus = 'PENDING' | 'APPLIED' | 'REJECTED' | 'DELETED' | 'GONE';
export type MatchKind = 'AGREE' | 'MISMATCH' | 'NO_SPECIES' | 'UNKNOWN';
export type RejectReason = 'NOT_FISH' | 'MULTIPLE_SPECIES' | 'LOW_QUALITY' | 'COOKED' | 'OTHER';

export const REJECT_REASON_LABELS: Record<RejectReason, string> = {
  NOT_FISH: '물고기가 아님',
  MULTIPLE_SPECIES: '여러 종이 한 사진에',
  LOW_QUALITY: '너무 작거나 흐림',
  COOKED: '요리·손질된 상태',
  OTHER: '기타',
};

export const MATCH_LABELS: Record<MatchKind, string> = {
  AGREE: '일치',
  MISMATCH: '불일치',
  NO_SPECIES: '판별 결과 없음',
  UNKNOWN: '추정 없음',
};

export interface SpeciesOption {
  /** 직접 입력한 어종은 null */
  code: string | null;
  nameKr: string;
}

export interface ReviewCandidate {
  id: string;
  fishIdLogId: string;
  /** 판별 시각 */
  loggedAt: string;
  userNickname: string | null;
  photoUrl: string;
  /** 판별 결과(사용자가 고쳐잡았으면 고친 값) */
  aiSpecies: string | null;
  aiNameKr: string | null;
  aiConfidence: string | null;
  /** kNN 엔진명 또는 LLM 모델명 */
  aiEngine: string | null;
  /** 사용자가 판별 결과를 직접 고쳤는가 — AI 가 틀렸다는 신호 */
  userCorrected: boolean;
  /** 지금 기준 사진으로 다시 잰 추정 */
  knnSpecies: string | null;
  knnNameKr: string | null;
  knnSimilarity: number | null;
  /** 운영 문턱을 넘겼는가 — 실제 판별이었다면 AI 판별로 끝났을 사진 */
  knnAccepted: boolean | null;
  knnTried: boolean;
  match: MatchKind;
  /** 확정 칸 기본값 — 판별 결과가 앱 어종이면 그것, 아니면 현재 추정 */
  suggestedSpecies: string | null;
  status: CandidateStatus;
  decidedSpecies: string | null;
  decidedNameKr: string | null;
  duplicateOfExisting: boolean | null;
  rejectReason: RejectReason | null;
  /** 보관 기간이 지나 S3 원본이 지워졌다 */
  photoPurged: boolean;
  reviewedAt: string | null;
}

export interface ReviewSummary {
  pending: number;
  agree: number;
  needsCheck: number;
  applied: number;
  rejected: number;
  deleted: number;
  knnRemaining: number;
}

export interface ReviewList {
  month: string;
  summary: ReviewSummary;
  items: ReviewCandidate[];
  /** 0부터. 범위를 넘기면 서버가 마지막 페이지로 맞춰 준다 */
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

export interface ApplyResult {
  id: string;
  ok: boolean;
  duplicate: boolean;
  message: string;
}

export interface DeletePhotoResult {
  s3: 'DELETED' | 'NOT_OUR_BUCKET' | 'FAILED';
  message: string;
}

export interface GalleryRow {
  code: string;
  nameKr: string;
  baseCount: number;
  /** 판별 사진에서 온 기준 사진 */
  userCount: number;
  total: number;
  belowMin: boolean;
}

export async function fetchReviewSpecies(): Promise<SpeciesOption[]> {
  const { data } = await api.get('/admin/fish-id/species');
  return data.data as SpeciesOption[];
}

/** month = 'YYYY-MM'. status 를 빼면 전부. 부를 때마다 서버가 조과글과 대기열을 맞춘다. */
export async function fetchReviewCandidates(month: string, status?: CandidateStatus, page = 0): Promise<ReviewList> {
  const params: Record<string, string> = { month, page: String(page) };
  if (status) params.status = status;
  const { data } = await api.get('/admin/fish-id/candidates', { params });
  return data.data as ReviewList;
}

/** 아직 안 잰 사진 몇 장의 AI 추정을 채운다. remaining 이 0 이 될 때까지 되부른다. */
export async function computeReviewKnn(month: string): Promise<{ computed: number; remaining: number }> {
  const { data } = await api.post('/admin/fish-id/candidates/knn', null, { params: { month }, timeout: 60_000 });
  return data.data;
}

export async function applyReviewCandidates(items: { id: string; speciesCode: string }[]): Promise<ApplyResult[]> {
  const { data } = await api.post('/admin/fish-id/candidates/apply', items, { timeout: 120_000 });
  return data.data as ApplyResult[];
}

export async function rejectReviewCandidate(id: string, reason: RejectReason): Promise<void> {
  await api.post(`/admin/fish-id/candidates/${id}/reject`, { reason });
}

/** 적용 취소(기준 사진에서 뺌) 또는 반려 취소 → 다시 검수 대기 */
export async function reopenReviewCandidate(id: string): Promise<void> {
  await api.post(`/admin/fish-id/candidates/${id}/reopen`);
}

/** 사진 영구 삭제 — 글에서 빠지고 S3 원본도 지워진다. 되돌릴 수 없다. */
export async function deleteReviewPhoto(id: string): Promise<DeletePhotoResult> {
  const { data } = await api.delete(`/admin/fish-id/candidates/${id}/photo`);
  return data.data as DeletePhotoResult;
}

export async function fetchReviewGallery(): Promise<GalleryRow[]> {
  const { data } = await api.get('/admin/fish-id/gallery');
  return data.data as GalleryRow[];
}
