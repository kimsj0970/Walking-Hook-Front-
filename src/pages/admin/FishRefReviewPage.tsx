import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchReviewSpecies, fetchReviewCandidates, computeReviewKnn, applyReviewCandidates,
  rejectReviewCandidate, reopenReviewCandidate, deleteReviewPhoto, fetchReviewGallery,
  REJECT_REASON_LABELS, MATCH_LABELS,
  type CandidateStatus, type ReviewCandidate, type ReviewSummary, type SpeciesOption,
  type RejectReason, type GalleryRow,
} from '../../api/fishRefReviewApi';
import styles from './FishRefReviewPage.module.css';

/**
 * 어종 사진 검수 — 사용자가 AI 어종 판별에 올린 사진에 어종을 확정해 기준 사진으로 넣는다.
 *
 * 흐름: 목록을 열면 서버가 그 달 판별 사진과 대기열을 맞춘다 → AI 추정이 비어 있는 사진은
 * 몇 장씩 나눠 채운다(한 번에 하면 화면이 멈춘다) → 관리자가 어종을 고르고 [기준 사진으로 적용].
 */

type View = CandidateStatus | 'GALLERY';

const TABS: { key: View; label: string }[] = [
  { key: 'PENDING', label: '검수 대기' },
  { key: 'APPLIED', label: '적용됨' },
  { key: 'REJECTED', label: '반려' },
  { key: 'DELETED', label: '삭제됨' },
  { key: 'GALLERY', label: '기준 사진 현황' },
];

function monthOptions(): string[] {
  const out: string[] = [];
  const d = new Date();
  for (let i = 0; i < 12; i++) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

function monthLabel(m: string) {
  const [y, mm] = m.split('-');
  return `${y}년 ${Number(mm)}월`;
}

function shortDateTime(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 판별 엔진 이름을 사람이 읽는 말로 — kNN 은 이름에 knn 이 들어간다 */
function engineLabel(engine: string | null) {
  if (!engine) return '';
  return engine.toLowerCase().includes('knn') ? '자체 판별' : 'LLM 판별';
}

/** 원본이 남아 있는가 — 지워졌으면 이미지 대신 안내를 그린다 */
const hasPhoto = (c: ReviewCandidate) => !c.photoPurged && c.status !== 'DELETED' && c.status !== 'GONE';

const DELETE_CONFIRM =
  '이 사진을 영구 삭제하시겠습니까?\n\n' +
  '· S3 원본 파일도 함께 삭제되어 되돌릴 수 없습니다\n' +
  '· 기준 사진으로 적용돼 있었다면 그것도 지워집니다';

export default function FishRefReviewPage() {
  const months = useMemo(monthOptions, []);
  const [month, setMonth] = useState(months[0]);
  const [view, setView] = useState<View>('PENDING');
  const [items, setItems] = useState<ReviewCandidate[]>([]);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [species, setSpecies] = useState<SpeciesOption[]>([]);
  const [gallery, setGallery] = useState<GalleryRow[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [decided, setDecided] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [knnRunning, setKnnRunning] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<ReviewCandidate | null>(null);
  const [rejectReason, setRejectReason] = useState<RejectReason>('NOT_FISH');
  const knnToken = useRef(0);
  const pageRef = useRef(0);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const topRef = useRef<HTMLDivElement>(null);

  const nameOf = useCallback(
    (code: string | null) => species.find(s => s.code === code)?.nameKr ?? code ?? '',
    [species],
  );

  useEffect(() => {
    fetchReviewSpecies().then(setSpecies).catch(() => setError('어종 목록을 불러오지 못했습니다.'));
  }, []);

  const load = useCallback(async (quiet = false) => {
    if (view === 'GALLERY') {
      if (!quiet) setLoading(true);
      try { setGallery(await fetchReviewGallery()); }
      catch { setError('기준 사진 현황을 불러오지 못했습니다.'); }
      finally { setLoading(false); }
      return null;
    }
    if (!quiet) setLoading(true);
    try {
      const res = await fetchReviewCandidates(month, view, pageRef.current);
      setItems(res.items);
      setSummary(res.summary);
      pageRef.current = res.page;
      setPage(res.page);
      setTotalPages(res.totalPages);
      setTotalItems(res.totalItems);
      return res.summary;
    } catch {
      setError('목록을 불러오지 못했습니다.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [month, view]);

  /** AI 추정이 빈 사진을 몇 장씩 채우며 목록을 갱신한다. 탭·월이 바뀌면 멈춘다. */
  const runKnn = useCallback(async () => {
    const token = ++knnToken.current;
    setKnnRunning(true);
    try {
      for (let i = 0; i < 50; i++) {
        const { remaining } = await computeReviewKnn(month);
        if (token !== knnToken.current) return;
        await load(true);
        if (remaining === 0) break;
      }
    } catch {
      setError('AI 추정 중 오류가 났습니다. 사이드카 상태를 확인해 주세요.');
    } finally {
      if (token === knnToken.current) setKnnRunning(false);
    }
  }, [month, load]);

  useEffect(() => {
    setSelected({});
    setNotice('');
    setError('');
    knnToken.current++;
    pageRef.current = 0;
    load().then(s => { if (s && s.knnRemaining > 0 && view === 'PENDING') runKnn(); });
  }, [load, runKnn, view]);

  const decidedOf = (c: ReviewCandidate) => decided[c.id] ?? c.suggestedSpecies ?? '';
  const chosen = items.filter(c => selected[c.id] && c.status === 'PENDING');
  const tally = chosen.reduce<Record<string, number>>((acc, c) => {
    const n = nameOf(decidedOf(c)) || '어종 미선택';
    acc[n] = (acc[n] ?? 0) + 1;
    return acc;
  }, {});
  const missingSpecies = chosen.some(c => !decidedOf(c));

  const goPage = async (p: number) => {
    if (p === pageRef.current || p < 0 || p >= totalPages) return;
    pageRef.current = p;
    setSelected({});
    await load();
    topRef.current?.scrollIntoView({ block: 'start' });
  };

  /** 현재 페이지 주변 최대 7개 번호 */
  const pageNumbers = (() => {
    const start = Math.max(0, Math.min(page - 3, totalPages - 7));
    return Array.from({ length: Math.min(7, totalPages) }, (_, i) => start + i);
  })();

  const pager = totalPages > 1 && (
    <nav className={styles.pager} aria-label="페이지">
      <button className={styles.pageBtn} disabled={page === 0 || loading} onClick={() => goPage(page - 1)}>이전</button>
      {pageNumbers.map(n => (
        <button key={n} aria-current={n === page ? 'page' : undefined}
          className={`${styles.pageBtn} ${n === page ? styles.pageActive : ''}`}
          disabled={loading} onClick={() => goPage(n)}>{n + 1}</button>
      ))}
      <button className={styles.pageBtn} disabled={page >= totalPages - 1 || loading} onClick={() => goPage(page + 1)}>다음</button>
      <span className={styles.pageInfo}>총 {totalItems}장</span>
    </nav>
  );

  const toggle = (id: string) => setSelected(s => ({ ...s, [id]: !s[id] }));
  const selectAgree = () => {
    const next: Record<string, boolean> = {};
    items.filter(c => c.status === 'PENDING' && c.match === 'AGREE').forEach(c => { next[c.id] = true; });
    setSelected(next);
  };

  const apply = async (targets: ReviewCandidate[]) => {
    if (targets.length === 0 || targets.some(c => !decidedOf(c))) return;
    setBusy(true); setNotice(''); setError('');
    try {
      const res = await applyReviewCandidates(targets.map(c => ({ id: c.id, speciesCode: decidedOf(c) })));
      const ok = res.filter(r => r.ok).length;
      const dup = res.filter(r => r.ok && r.duplicate).length;
      const failed = res.filter(r => !r.ok);
      setNotice(`${ok}장을 기준 사진으로 적용했습니다.${dup ? ` (그중 ${dup}장은 이미 있던 사진)` : ''} 다음 판별부터 반영됩니다.`);
      if (failed.length) setError(`${failed.length}장 실패 — ${failed[0].message}`);
      setSelected({});
      setDetail(null);
      await load(true);
    } catch {
      setError('적용에 실패했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const reject = async (c: ReviewCandidate, reason: RejectReason) => {
    setBusy(true); setError('');
    try {
      await rejectReviewCandidate(c.id, reason);
      setDetail(null);
      await load(true);
    } catch { setError('반려에 실패했습니다.'); }
    finally { setBusy(false); }
  };

  const reopen = async (c: ReviewCandidate) => {
    const msg = c.status === 'APPLIED'
      ? '기준 사진에서 빼고 검수 대기로 돌릴까요?\n(사진 원본은 그대로 남습니다)'
      : '반려를 취소하고 검수 대기로 돌릴까요?';
    if (!window.confirm(msg)) return;
    setBusy(true); setError('');
    try { await reopenReviewCandidate(c.id); await load(true); }
    catch { setError('처리에 실패했습니다.'); }
    finally { setBusy(false); }
  };

  const removePhoto = async (c: ReviewCandidate) => {
    if (!window.confirm(DELETE_CONFIRM)) return;
    setBusy(true); setNotice(''); setError('');
    try {
      const res = await deleteReviewPhoto(c.id);
      if (res.s3 === 'DELETED') setNotice(res.message); else setError(res.message);
      setDetail(null);
      await load(true);
    } catch { setError('삭제에 실패했습니다.'); }
    finally { setBusy(false); }
  };

  const speciesSelect = (c: ReviewCandidate, id?: string) => (
    <select
      id={id}
      className={styles.select}
      value={decidedOf(c)}
      onChange={e => setDecided(d => ({ ...d, [c.id]: e.target.value }))}
      disabled={c.status !== 'PENDING'}
    >
      <option value="">어종 선택</option>
      {species.map(s => <option key={s.code ?? s.nameKr} value={s.code ?? ''}>{s.nameKr}</option>)}
    </select>
  );

  return (
    <div className={styles.container} ref={topRef}>
      <div className={styles.head}>
        <div>
          <h2 className={styles.pageTitle}>어종 사진 검수</h2>
          <p className={styles.desc}>
            사용자가 AI 어종 판별에 올린 사진(최대 90일 보관)에 어종을 확정해 기준 사진으로 등록합니다. 판별용 벡터만 추가되고, 보관 기간이 지나면 원본은 자동 삭제됩니다.
          </p>
        </div>
        <label className={styles.monthLabel}>
          기간
          <select className={styles.select} value={month} onChange={e => setMonth(e.target.value)}>
            {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
        </label>
      </div>

      {summary && (
        <div className={styles.stats}>
          <div className={styles.stat}><span>검수 대기</span><strong>{summary.pending}장</strong></div>
          <div className={styles.stat}><span>판별 결과 = 현재 추정</span><strong className={styles.blue}>{summary.agree}장</strong></div>
          <div className={styles.stat}><span>확인 필요</span><strong className={styles.amber}>{summary.needsCheck}장</strong></div>
          <div className={styles.stat}><span>이번 달 적용</span><strong>{summary.applied}장</strong></div>
        </div>
      )}

      <div className={styles.toolbar}>
        <div className={styles.tabs} role="tablist">
          {TABS.map(t => (
            <button key={t.key} role="tab" aria-selected={view === t.key}
              className={`${styles.tab} ${view === t.key ? styles.tabActive : ''}`}
              onClick={() => setView(t.key)}>
              {t.label}
              {t.key === 'PENDING' && summary ? ` ${summary.pending}` : ''}
              {t.key === 'APPLIED' && summary ? ` ${summary.applied}` : ''}
              {t.key === 'REJECTED' && summary ? ` ${summary.rejected}` : ''}
            </button>
          ))}
        </div>
        {view === 'PENDING' && (
          <div className={styles.toolActions}>
            {knnRunning && <span className={styles.knnNote}>AI 추정 계산 중… ({summary?.knnRemaining ?? 0}장 남음)</span>}
            <button className={styles.ghostBlue} onClick={selectAgree}>이 페이지 일치 사진 선택</button>
            <button className={styles.ghost} onClick={() => setSelected({})}>선택 해제</button>
          </div>
        )}
      </div>

      {notice && <p className={styles.notice}>{notice}</p>}
      {error && <p className={styles.error}>{error}</p>}

      {loading ? (
        <div className={styles.empty}>불러오는 중…</div>
      ) : view === 'GALLERY' ? (
        <section className={styles.gallery}>
          <p className={styles.desc}>5장 미만인 어종은 AI 판별에서 빠지고 LLM으로만 판별됩니다.</p>
          <div className={styles.legend}>
            <span><i className={styles.swBase} />초기 등록</span>
            <span><i className={styles.swCatch} />판별 사진</span>
          </div>
          {gallery.map(r => {
            const max = Math.max(...gallery.map(g => g.total), 1);
            return (
              <div key={r.code} className={styles.galleryRow}>
                <span className={styles.galleryName}>{r.nameKr}</span>
                <div className={styles.bar}>
                  <div className={styles.barBase} style={{ width: `${(r.baseCount / max) * 100}%` }} />
                  <div className={styles.barCatch} style={{ width: `${(r.userCount / max) * 100}%` }} />
                </div>
                <span className={styles.galleryCount}>{r.total}장</span>
                {r.belowMin
                  ? <span className={styles.badgeAmber}>AI 판별 제외</span>
                  : <span className={styles.galleryCatch}>+{r.userCount} 판별</span>}
              </div>
            );
          })}
        </section>
      ) : items.length === 0 ? (
        <div className={styles.empty}>{monthLabel(month)}에 해당하는 사진이 없습니다.</div>
      ) : (
        <div className={styles.grid}>
          {items.map(c => (
            <article key={c.id} className={`${styles.card} ${selected[c.id] ? styles.cardSelected : ''}`}>
              <div className={styles.photoBox}>
                {hasPhoto(c)
                  ? <img src={c.photoUrl} alt={`${c.userNickname ?? '사용자'}의 판별 사진`} loading="lazy" className={styles.photo} />
                  : <div className={styles.noPhoto}>원본 삭제됨</div>}
                {c.status === 'PENDING' && (
                  <label className={`${styles.check} ${selected[c.id] ? styles.checkOn : ''}`}>
                    <input type="checkbox" checked={!!selected[c.id]} onChange={() => toggle(c.id)} />
                    <span>{selected[c.id] ? '선택됨' : '선택'}</span>
                  </label>
                )}
                {c.userCorrected && <span className={styles.photoTag}>사용자 정정</span>}
              </div>
              <div className={styles.cardBody}>
                <div className={styles.cardHead}>
                  <div className={styles.cardTitle}>{c.userNickname ?? '알 수 없는 사용자'}</div>
                  <div className={styles.meta}>
                    {shortDateTime(c.loggedAt)}
                    {c.aiEngine && <span className={styles.engineChip}>{engineLabel(c.aiEngine)}</span>}
                  </div>
                </div>
                <dl className={styles.facts}>
                  <dt>판별 결과</dt>
                  <dd className={styles.factValue}>{c.aiNameKr ?? '판별 실패'}</dd>
                  <dt>현재 추정</dt>
                  <dd className={styles.aiRow}>
                    <span className={styles.factValue}>{c.knnNameKr ?? (c.knnTried ? '추정 실패' : '계산 대기')}</span>
                    {c.knnSimilarity != null && <span className={styles.sim}>{c.knnSimilarity.toFixed(2)}</span>}
                    <span className={c.match === 'AGREE' ? styles.badgeBlue : styles.badgeAmber}>{MATCH_LABELS[c.match]}</span>
                  </dd>
                  {c.status !== 'PENDING' && (
                    <>
                      <dt>처리</dt>
                      <dd>
                        {c.status === 'APPLIED' && `${c.decidedNameKr ?? ''}로 적용${c.duplicateOfExisting ? ' (이미 있던 사진)' : ''}${c.photoPurged ? ' · 원본 만료' : ''}`}
                        {c.status === 'REJECTED' && `반려 — ${c.rejectReason ? REJECT_REASON_LABELS[c.rejectReason] : ''}`}
                        {c.status === 'DELETED' && '사진 삭제됨'}
                        {c.status === 'GONE' && '보관 기간 만료로 원본 삭제됨'}
                      </dd>
                    </>
                  )}
                </dl>
                {c.status === 'PENDING' && (
                  <label className={styles.fieldLabel}>확정 어종{speciesSelect(c)}</label>
                )}
                <div className={styles.cardActions}>
                  {c.status === 'PENDING' && (
                    <button className={`${styles.ghost} ${styles.grow}`} onClick={() => { setDetail(c); setRejectReason('NOT_FISH'); }}>
                      상세 보기
                    </button>
                  )}
                  {(c.status === 'APPLIED' || c.status === 'REJECTED') && (
                    <button className={`${styles.ghost} ${styles.grow}`} disabled={busy} onClick={() => reopen(c)}>
                      {c.status === 'APPLIED' ? '적용 취소' : '반려 취소'}
                    </button>
                  )}
                  {hasPhoto(c) && (
                    <button className={styles.dangerBtn} disabled={busy} onClick={() => removePhoto(c)}>삭제</button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {view !== 'GALLERY' && !loading && pager}

      {view === 'PENDING' && (
        <div className={styles.bottomBar}>
          <div className={styles.bottomText}>
            <strong>선택 {chosen.length}장</strong>
            <span>
              {chosen.length
                ? ` · ${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(' · ')}`
                : ' · 사진을 골라 어종을 확정하세요'}
            </span>
            {missingSpecies && <span className={styles.amberText}> · 어종을 고르지 않은 사진이 있습니다</span>}
          </div>
          <button className={styles.primaryBtn} disabled={busy || chosen.length === 0 || missingSpecies}
            onClick={() => apply(chosen)}>
            {busy ? '처리 중…' : '기준 사진으로 적용'}
          </button>
        </div>
      )}

      {detail && (
        <div className={styles.backdrop} onClick={() => setDetail(null)}>
          <section role="dialog" aria-modal="true" aria-labelledby="review-detail-title"
            className={styles.modal} onClick={e => e.stopPropagation()}>
            <div className={styles.modalPhoto}>
              <a href={detail.photoUrl} target="_blank" rel="noreferrer">
                <img src={detail.photoUrl} alt="판별 사진 원본" className={styles.modalImg} />
              </a>
              <span className={styles.desc}>누르면 원본 크기로 열립니다</span>
            </div>
            <div className={styles.modalBody}>
              <div className={styles.modalHead}>
                <div>
                  <h3 id="review-detail-title" className={styles.modalTitle}>{detail.userNickname ?? '알 수 없는 사용자'}의 판별 사진</h3>
                  <div className={styles.meta}>{shortDateTime(detail.loggedAt)} 판별</div>
                </div>
                <button aria-label="닫기" className={styles.closeBtn} onClick={() => setDetail(null)}>×</button>
              </div>

              <div>
                <div className={styles.sectionLabel}>당시 판별 결과</div>
                <div className={styles.chips}>
                  <span className={styles.chip}>{detail.aiNameKr ?? '판별 실패'}</span>
                  {detail.aiEngine && <span className={styles.chip}>{engineLabel(detail.aiEngine)}{detail.aiConfidence ? ` · 확신 ${detail.aiConfidence}` : ''}</span>}
                  {detail.userCorrected && <span className={styles.badgeAmber}>사용자가 직접 고침</span>}
                </div>
              </div>

              <div>
                <div className={styles.sectionLabel}>현재 기준 사진으로 다시 잰 추정</div>
                <div>
                  {detail.knnNameKr ?? '추정 없음'}
                  {detail.knnSimilarity != null && <span className={styles.sim}> 유사도 {detail.knnSimilarity.toFixed(2)}</span>}
                  {detail.knnAccepted && <span className={styles.badgeBlue}>실제 판별이었다면 AI로 확정</span>}
                </div>
              </div>

              <label className={styles.fieldLabel} htmlFor="review-decide">
                확정 어종{speciesSelect(detail, 'review-decide')}
              </label>

              <fieldset className={styles.fieldset}>
                <legend>반려할 때 사유</legend>
                {(Object.keys(REJECT_REASON_LABELS) as RejectReason[]).map(r => (
                  <label key={r} className={styles.radio}>
                    <input type="radio" name="reject-reason" checked={rejectReason === r} onChange={() => setRejectReason(r)} />
                    {REJECT_REASON_LABELS[r]}
                  </label>
                ))}
              </fieldset>

              <p className={styles.desc}>같은 사진이 이미 기준 사진에 있으면 건너뜁니다. 적용 후에도 [적용됨] 탭에서 취소할 수 있습니다.</p>

              <div className={styles.modalActions}>
                <button className={styles.dangerBtn} disabled={busy} onClick={() => removePhoto(detail)}>사진 삭제</button>
                <span className={styles.spacer} />
                <button className={styles.warnBtn} disabled={busy} onClick={() => reject(detail, rejectReason)}>반려</button>
                <button className={styles.primaryBtn} disabled={busy || !decidedOf(detail)} onClick={() => apply([detail])}>
                  {decidedOf(detail) ? `${nameOf(decidedOf(detail))}로 적용` : '어종을 고르세요'}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
