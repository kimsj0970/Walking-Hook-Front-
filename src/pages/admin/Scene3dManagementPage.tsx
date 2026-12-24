import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteScene, fetchSceneHistory, fetchScenes, restoreScene, uploadScene,
  type SceneFilter, type SceneHistoryRow, type SceneList, type SceneRow, type SceneSort,
} from '../../api/scene3dAdminApi';
import Pagination from '../../components/common/Pagination';
import ScenePreview from '../../components/map/ScenePreview';
import table from './PointManagementPage.module.css';
import styles from './Scene3dManagementPage.module.css';

const PAGE_SIZE = 15;
/** 서버(spring.servlet.multipart.max-file-size)와 같은 값 */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const FILTERS: { key: SceneFilter; label: string }[] = [
  { key: 'ALL', label: '전체' },
  { key: 'WITH_FILE', label: '파일 있음' },
  { key: 'WITHOUT_FILE', label: '파일 없음' },
];

/** 올릴 파일에서 읽어 낸 것. 파일 안에 어느 포인트의 장면인지 적혀 있다. */
interface PickedFile {
  file: File;
  bytes: ArrayBuffer;
  points: { id: string; name: string }[];
}

interface BulkRow {
  name: string;
  ok: boolean;
  text: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

function dateTime(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const megabytes = (bytes: number | null) => (bytes == null ? '' : `${(bytes / 1024 / 1024).toFixed(1)}MB`);

function errorText(e: unknown, fallback: string) {
  const res = (e as { response?: { status?: number; data?: { message?: string } } })?.response;
  if (res?.status === 413) return '파일이 너무 큽니다. 10MB까지 올릴 수 있습니다.';
  return res?.data?.message ?? fallback;
}

/** 3D 파일을 열어 어느 포인트 것인지 읽는다. 3D 파일이 아니면 던진다. */
async function readSceneFile(file: File): Promise<PickedFile> {
  if (file.size > MAX_FILE_BYTES) throw new Error('파일이 너무 큽니다. 10MB까지 올릴 수 있습니다.');
  const bytes = await file.arrayBuffer();
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const scene = JSON.parse(await new Response(stream).text()) as { pt?: { id: string; n: string }[] };
    const points = (scene.pt ?? []).map((p) => ({ id: p.id, name: p.n }));
    if (points.length > 0) return { file, bytes, points };
  } catch {
    // 압축이 아니거나 내용이 다르다. 아래에서 같은 안내로 끝낸다.
  }
  throw new Error('3D 장면 파일(.bin)이 아닙니다.');
}

export default function Scene3dManagementPage() {
  const [data, setData] = useState<SceneList | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState<{ keyword: string; filter: SceneFilter; sort: SceneSort; page: number }>({
    keyword: '', filter: 'ALL', sort: 'NAME', page: 0,
  });

  const [uploadTarget, setUploadTarget] = useState<SceneRow | null>(null);
  const [picked, setPicked] = useState<PickedFile | null>(null);
  const [applyAll, setApplyAll] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SceneRow | null>(null);
  const [historyTarget, setHistoryTarget] = useState<SceneRow | null>(null);
  const [history, setHistory] = useState<SceneHistoryRow[] | null>(null);
  const [bulk, setBulk] = useState<{ total: number; rows: BulkRow[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [toast, setToast] = useState('');

  const oneInput = useRef<HTMLInputElement>(null);
  const manyInput = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const result = await fetchScenes({ ...query, keyword: query.keyword || undefined, size: PAGE_SIZE });
      if (request !== requestRef.current) return;
      setLoadError('');
      setData(result);
      // 마지막 쪽의 마지막 줄이 필터에서 빠지면 빈 쪽에 남는다.
      if (query.page > 0 && result.page.content.length === 0) {
        setQuery((q) => ({ ...q, page: Math.max(0, result.page.totalPages - 1) }));
      }
    } catch (e) {
      if (request === requestRef.current) setLoadError(errorText(e, '목록을 불러오지 못했습니다.'));
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => { void load(); }, [load]);

  const showToast = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(''), 3000);
  };

  const closeDialogs = () => {
    if (busy) return;
    setUploadTarget(null);
    setPicked(null);
    setDeleteTarget(null);
    setHistoryTarget(null);
    setBulk(null);
    setDialogError('');
  };

  /** 바꾸는 작업 하나. 성공하면 창을 닫고 목록을 다시 읽는다. */
  const run = async (work: () => Promise<string>, fallback: string) => {
    setBusy(true);
    setDialogError('');
    try {
      const message = await work();
      setBusy(false);
      setUploadTarget(null);
      setPicked(null);
      setDeleteTarget(null);
      setHistoryTarget(null);
      showToast(message);
      void load();
    } catch (e) {
      setBusy(false);
      setDialogError(errorText(e, fallback));
    }
  };

  const pickFor = (row: SceneRow) => {
    setUploadTarget(row);
    setPicked(null);
    setApplyAll(false);
    setDialogError('');
    oneInput.current?.click();
  };

  const onPickOne = async (file: File | undefined) => {
    if (!file || !uploadTarget) return;
    setPicked(null);
    setDialogError('');
    try {
      const read = await readSceneFile(file);
      if (!read.points.some((p) => p.id === uploadTarget.pointId)) {
        setDialogError(`이 파일은 ${read.points.map((p) => p.name).join(', ')}의 3D입니다. ${uploadTarget.name}에는 넣을 수 없습니다.`);
        return;
      }
      setPicked(read);
    } catch (e) {
      setDialogError((e as Error).message);
    }
  };

  /** 여러 파일 — 파일 안에 적힌 포인트를 찾아 하나씩 붙인다. 하나가 실패해도 나머지는 계속한다. */
  const onPickMany = async (files: File[]) => {
    if (files.length === 0) return;
    setBusy(true);
    const rows: BulkRow[] = [];
    setBulk({ total: files.length, rows: [] });
    for (const file of files) {
      try {
        if (file.size > MAX_FILE_BYTES) throw new Error('파일이 너무 큽니다. 10MB까지 올릴 수 있습니다.');
        const names = await uploadScene(file);
        rows.push({ name: file.name, ok: true, text: names.join(', ') });
      } catch (e) {
        const local = e instanceof Error && !('response' in e) ? e.message : '올리지 못했습니다.';
        rows.push({ name: file.name, ok: false, text: errorText(e, local) });
      }
      setBulk({ total: files.length, rows: [...rows] });
    }
    setBusy(false);
    void load();
  };

  const openHistory = async (row: SceneRow) => {
    setHistoryTarget(row);
    setHistory(null);
    setDialogError('');
    try {
      setHistory(await fetchSceneHistory(row.pointId));
    } catch (e) {
      setHistory([]);
      setDialogError(errorText(e, '기록을 불러오지 못했습니다.'));
    }
  };

  const view = (row: SceneRow) =>
    window.open(`/map/3d/${row.pointId}?name=${encodeURIComponent(row.name)}`, '_blank');

  const rows = data?.page.content ?? [];
  const others = picked?.points.filter((p) => p.id !== uploadTarget?.pointId) ?? [];

  return (
    <div className={table.page}>
      <div className={table.pageHeader}>
        <div>
          <h1 className={table.pageTitle}>3D 맵 관리</h1>
          <p className={table.pageSubtitle}>
            포인트마다 붙은 3D 파일을 올리고 바꾸고 내립니다.
            {data && ` 파일 있음 ${data.withFile}곳, 없음 ${data.withoutFile}곳`}
          </p>
        </div>
        <button className={table.addBtn} onClick={() => manyInput.current?.click()} disabled={busy}>
          여러 파일 올리기
        </button>
      </div>

      <div className={styles.toolbar}>
        <form
          className={`${table.searchBar} ${styles.search}`}
          onSubmit={(e) => { e.preventDefault(); setQuery((q) => ({ ...q, keyword: searchInput.trim(), page: 0 })); }}
        >
          <input
            className={table.searchInput}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="포인트 이름, 지역 (예: 거제 방파제)"
            aria-label="포인트 검색"
          />
          {searchInput && (
            <button
              type="button"
              className={table.clearBtn}
              aria-label="검색어 지우기"
              onClick={() => { setSearchInput(''); setQuery((q) => ({ ...q, keyword: '', page: 0 })); }}
            >
              ✕
            </button>
          )}
          <button type="submit" className={table.searchBtn}>검색</button>
        </form>
        <div className={styles.filters} role="group" aria-label="파일 유무">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              className={styles.filter}
              aria-pressed={query.filter === f.key}
              onClick={() => setQuery((q) => ({ ...q, filter: f.key, page: 0 }))}
            >
              {f.label}
            </button>
          ))}
        </div>
        <select
          className={styles.sort}
          value={query.sort}
          aria-label="정렬"
          onChange={(e) => setQuery((q) => ({ ...q, sort: e.target.value as SceneSort, page: 0 }))}
        >
          <option value="NAME">이름순</option>
          <option value="RECENT">최근 파일순</option>
        </select>
      </div>

      <div className={`${table.tableWrap} ${styles.scroll}`}>
        {loadError ? (
          <div className={table.emptyBox} role="alert">
            <p>{loadError}</p>
            <button className={table.searchBtn} onClick={() => void load()}>다시 불러오기</button>
          </div>
        ) : loading && !data ? (
          <div className={table.loadingBox}><div className={table.spinner} /></div>
        ) : rows.length === 0 ? (
          <div className={table.emptyBox}>조건에 맞는 포인트가 없습니다.</div>
        ) : (
          <table className={`${table.table} ${styles.table}`} aria-busy={loading}>
            <thead>
              <tr>
                <th>포인트</th>
                <th>지역</th>
                <th>3D 파일</th>
                <th>파일 날짜</th>
                <th>크기</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.pointId}>
                  <td className={table.nameCell}>
                    {row.name}
                    {row.sharedWith.length > 0 && (
                      <span className={styles.shared}>같은 파일: {row.sharedWith.join(', ')}</span>
                    )}
                  </td>
                  <td className={styles.nowrap}>{row.region}</td>
                  <td>
                    <span className={`${table.badge} ${row.hasFile ? table.badgeGreen : table.badgeRed}`}>
                      {row.hasFile ? '있음' : '없음'}
                    </span>
                  </td>
                  <td className={styles.nowrap}>
                    {dateTime(row.fileAt)}
                    {row.uploaded && <span className={styles.shared}>관리자가 올림</span>}
                  </td>
                  <td className={styles.nowrap}>{megabytes(row.fileSize)}</td>
                  <td>
                    <div className={table.actions}>
                      {row.hasFile && <button className={styles.action} onClick={() => view(row)}>보기</button>}
                      <button className={styles.action} onClick={() => pickFor(row)} disabled={busy}>
                        {row.hasFile ? '교체' : '올리기'}
                      </button>
                      <button className={styles.action} onClick={() => void openHistory(row)}>기록</button>
                      {row.hasFile && (
                        <button
                          className={`${styles.action} ${styles.danger}`}
                          onClick={() => { setDialogError(''); setDeleteTarget(row); }}
                        >
                          삭제
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!loadError && (
          <Pagination
            currentPage={query.page}
            totalPages={data?.page.totalPages ?? 0}
            onPageChange={(page) => setQuery((q) => ({ ...q, page }))}
          />
        )}
      </div>

      <input
        ref={oneInput} type="file" accept=".bin" hidden
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void onPickOne(f); }}
      />
      <input
        ref={manyInput} type="file" accept=".bin" multiple hidden
        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void onPickMany(f); }}
      />

      {uploadTarget && (picked || dialogError) && (
        <div className={table.dialogOverlay} onClick={closeDialogs}>
          <div
            className={`${table.dialog} ${picked ? styles.wide : ''}`}
            role="dialog" aria-modal="true" aria-label="3D 파일 올리기"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className={table.dialogTitle}>
              {uploadTarget.name} {uploadTarget.hasFile ? '3D 교체' : '3D 올리기'}
            </h3>
            {picked && (
              <>
                <ScenePreview bytes={picked.bytes} pointId={uploadTarget.pointId} className={styles.preview} />
                <p className={styles.fileLine}>
                  {picked.file.name}, {megabytes(picked.file.size)}, {dateTime(new Date(picked.file.lastModified).toISOString())}
                </p>
                {others.length > 0 && (
                  <fieldset className={styles.scope}>
                    <legend>이 파일에는 {others.map((p) => p.name).join(', ')}도 들어 있습니다</legend>
                    <label>
                      <input type="radio" checked={!applyAll} onChange={() => setApplyAll(false)} />
                      {uploadTarget.name}만 바꾸기
                    </label>
                    <label>
                      <input type="radio" checked={applyAll} onChange={() => setApplyAll(true)} />
                      들어 있는 포인트 모두 바꾸기
                    </label>
                  </fieldset>
                )}
              </>
            )}
            {dialogError && <p className={styles.error} role="alert">{dialogError}</p>}
            <div className={table.dialogActions}>
              <button className={table.cancelBtn} onClick={closeDialogs} disabled={busy}>취소</button>
              <button className={table.cancelBtn} onClick={() => oneInput.current?.click()} disabled={busy}>다른 파일</button>
              {picked && (
                <button
                  className={table.addBtn}
                  disabled={busy}
                  onClick={() => void run(async () => {
                    const names = await uploadScene(picked.file, uploadTarget.pointId, applyAll);
                    return `${names.join(', ')}에 올렸습니다.`;
                  }, '올리지 못했습니다. 잠시 뒤 다시 해 주세요.')}
                >
                  {busy ? '올리는 중' : '올리기'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className={table.dialogOverlay} onClick={closeDialogs}>
          <div className={table.dialog} role="dialog" aria-modal="true" aria-label="3D 삭제" onClick={(e) => e.stopPropagation()}>
            <h3 className={table.dialogTitle}>3D 삭제</h3>
            <p className={table.dialogBody}>
              <strong>{deleteTarget.name}</strong>에서 3D가 바로 안 보이게 됩니다. 나중에 기록에서 되돌릴 수 있습니다.
              {deleteTarget.sharedWith.length > 0 && ` 같은 파일을 쓰는 ${deleteTarget.sharedWith.join(', ')}은(는) 그대로 보입니다.`}
            </p>
            {dialogError && <p className={styles.error} role="alert">{dialogError}</p>}
            <div className={table.dialogActions}>
              <button className={table.cancelBtn} onClick={closeDialogs} disabled={busy}>취소</button>
              <button
                className={table.confirmDeleteBtn}
                disabled={busy}
                onClick={() => void run(async () => {
                  await deleteScene(deleteTarget.pointId);
                  return `${deleteTarget.name}의 3D를 삭제했습니다.`;
                }, '삭제하지 못했습니다. 잠시 뒤 다시 해 주세요.')}
              >
                {busy ? '삭제하는 중' : '삭제'}
              </button>
            </div>
          </div>
        </div>
      )}

      {historyTarget && (
        <div className={table.dialogOverlay} onClick={closeDialogs}>
          <div className={`${table.dialog} ${styles.medium}`} role="dialog" aria-modal="true" aria-label="3D 변경 기록" onClick={(e) => e.stopPropagation()}>
            <h3 className={table.dialogTitle}>{historyTarget.name} 변경 기록</h3>
            {history === null ? (
              <div className={table.loadingBox}><div className={table.spinner} /></div>
            ) : history.length === 0 ? (
              !dialogError && <p className={table.dialogBody}>아직 바꾼 적이 없습니다. 처음에 넣은 파일을 쓰고 있습니다.</p>
            ) : (
              <ul className={styles.history}>
                {history.map((h) => (
                  <li key={`${h.at}-${h.after}`}>
                    <div>
                      <strong>{h.after === null ? '삭제' : h.before === null ? '올림' : '교체'}</strong>
                      <span>{dateTime(h.at)} {h.actor}</span>
                    </div>
                    {h.beforeAt && h.before && (
                      <button
                        className={styles.action}
                        disabled={busy}
                        onClick={() => void run(async () => {
                          await restoreScene(historyTarget.pointId, h.before as string);
                          return `${historyTarget.name}의 3D를 되돌렸습니다.`;
                        }, '되돌리지 못했습니다. 잠시 뒤 다시 해 주세요.')}
                      >
                        {dateTime(h.beforeAt)} 파일로 되돌리기
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {dialogError && <p className={styles.error} role="alert">{dialogError}</p>}
            <div className={table.dialogActions}>
              <button className={table.cancelBtn} onClick={closeDialogs} disabled={busy}>닫기</button>
            </div>
          </div>
        </div>
      )}

      {bulk && (
        <div className={table.dialogOverlay}>
          <div className={`${table.dialog} ${styles.medium}`} role="dialog" aria-modal="true" aria-label="여러 파일 올리기" >
            <h3 className={table.dialogTitle}>여러 파일 올리기</h3>
            <p className={styles.fileLine} role="status">
              {bulk.total}개 중 {bulk.rows.length}개 처리, 실패 {bulk.rows.filter((r) => !r.ok).length}개
            </p>
            <ul className={styles.history}>
              {bulk.rows.map((r, i) => (
                <li key={i}>
                  <div>
                    <strong>{r.name}</strong>
                    <span className={r.ok ? undefined : styles.errorText}>{r.text}</span>
                  </div>
                </li>
              ))}
            </ul>
            <div className={table.dialogActions}>
              <button className={table.cancelBtn} onClick={closeDialogs} disabled={busy}>{busy ? '올리는 중' : '닫기'}</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className={table.toast} role="status">{toast}</div>}
    </div>
  );
}
