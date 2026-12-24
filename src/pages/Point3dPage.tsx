import { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getCatchPostMapPoints, getCatchPostsPage } from '../api/catchPostApi';
import { fetchPointConditions, fetchPointScene } from '../api/point3dApi';
import { fetchPointSeason } from '../api/seasonApi';
import styles from './Point3dPage.module.css';

const VIEWER_URL = '/scene3d/viewer.html';
/** 조황 글을 한 번에 받는 수. 목록 끝에 가까워지면 3D 화면이 다음 쪽을 청한다(moreCatches). */
const CATCH_SIZE = 20;

type ViewerEvent =
  | { type: 'walkinghook:event'; event: 'ready' | 'error' | 'openBoard' }
  | { type: 'walkinghook:event'; event: 'point'; pointId: string }
  | { type: 'walkinghook:event'; event: 'moreCatches'; pointId: string; page: number }
  | { type: 'walkinghook:event'; event: 'openCatch'; postId: string };

/** 계정의 하루 제한(50곳)에 걸렸는지. 같은 429 라도 nginx 의 분당 제한은 잠시 뒤 다시 하면 되므로 구분한다. */
function isDailyLimit(e: unknown): boolean {
  if (!isAxiosError(e) || e.response?.status !== 429) return false;
  const body: unknown = e.response.data;
  return body instanceof ArrayBuffer && new TextDecoder().decode(body).includes('SCENE3D_DAILY_LIMIT');
}

/**
 * 포인트 3D 보기.
 *
 * 3D 화면은 같은 도메인의 정적 파일(iframe)이고 토큰을 갖지 않는다. 이 페이지가 로그인된
 * 상태로 자료를 받아 넘긴다. 장면 하나에 포인트가 여럿일 수 있어, 화면이 "이 포인트를
 * 골랐다"(point)고 알릴 때마다 그 포인트 자료를 한 번씩만 받는다.
 */
export default function Point3dPage() {
  const { pointId = '' } = useParams();
  const [params] = useSearchParams();
  const name = params.get('name') ?? '';
  const navigate = useNavigate();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const loadedRef = useRef<Set<string>>(new Set());
  const [error, setError] = useState<'none' | 'missing' | 'limited' | 'failed'>('none');
  const [attempt, setAttempt] = useState(0);

  const call = useCallback((fn: string, args: unknown[], transfer: Transferable[] = []) => {
    frameRef.current?.contentWindow?.postMessage(
      { type: 'walkinghook:call', fn, args }, window.location.origin, transfer,
    );
  }, []);

  useEffect(() => {
    let alive = true;
    loadedRef.current = new Set();

    const loadPoint = (id: string) => {
      if (loadedRef.current.has(id)) return;
      loadedRef.current.add(id);
      const send = (fn: string) => (value: unknown) => { if (alive) call(fn, [id, value]); };
      // 셋은 서로 기다리지 않는다. 하나가 실패해도 3D 와 나머지는 그대로 보인다.
      fetchPointSeason(id).then(send('season')).catch(() => { /* 하늘 어종만 비어 있게 둔다 */ });
      fetchPointConditions(id).then(send('conditions')).catch(() => send('conditions')(null));
      getCatchPostsPage({ migratoryPointId: id, size: CATCH_SIZE }).then(send('catches')).catch(() => {});
    };

    // 실패하면 null 을 넘긴다. 목록 끝에 "다시 불러오기"가 뜬다.
    const loadMore = (id: string, page: number) => {
      getCatchPostsPage({ migratoryPointId: id, page, size: CATCH_SIZE })
        .then((value) => { if (alive) call('catches', [id, value]); })
        .catch(() => { if (alive) call('catches', [id, null]); });
    };

    const openScene = async () => {
      try {
        const bytes = await fetchPointScene(pointId);
        if (!alive) return;
        call('open', [bytes, pointId], [bytes]);
        getCatchPostMapPoints().then((list) => { if (alive) call('totals', [list]); }).catch(() => {});
      } catch (e) {
        if (!alive) return;
        if (isAxiosError(e) && e.response?.status === 404) setError('missing');
        else setError(isDailyLimit(e) ? 'limited' : 'failed');
      }
    };

    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frameRef.current?.contentWindow) return;
      const m = e.data as ViewerEvent;
      if (m?.type !== 'walkinghook:event') return;
      if (m.event === 'ready') void openScene();
      else if (m.event === 'point') loadPoint(m.pointId);
      else if (m.event === 'moreCatches') loadMore(m.pointId, m.page);
      else if (m.event === 'openCatch') navigate('/catch-posts', { state: { openPostId: m.postId } });
      else if (m.event === 'openBoard') navigate('/catch-posts');
      else if (m.event === 'error') setError('failed');
    };

    window.addEventListener('message', onMessage);
    return () => { alive = false; window.removeEventListener('message', onMessage); };
  }, [pointId, attempt, call, navigate]);

  const close = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/map/3d');
  };

  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <button type="button" className={styles.back} onClick={close}>닫기</button>
        <span className={styles.title}>{name ? `${name} 3D 보기` : '3D 보기'}</span>
      </div>
      {error === 'none' ? (
        <iframe key={`${pointId}-${attempt}`} ref={frameRef} className={styles.frame} src={VIEWER_URL} title="포인트 3D 보기" />
      ) : (
        <div className={styles.message} role="alert">
          {error === 'missing' && '이 포인트는 아직 3D 화면이 없습니다.'}
          {error === 'limited' && '3D 보기는 하루 50곳까지 열 수 있어요. 오늘 본 곳은 다시 볼 수 있어요.'}
          {error === 'failed' && '3D 화면을 불러오지 못했습니다.'}
          {error === 'failed' && (
            <button type="button" className={styles.retry} onClick={() => { setError('none'); setAttempt((n) => n + 1); }}>
              다시 시도
            </button>
          )}
        </div>
      )}
    </div>
  );
}
