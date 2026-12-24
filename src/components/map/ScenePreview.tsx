import { useEffect, useRef, useState } from 'react';

/** 아직 올리지 않은 3D 파일을 서비스와 같은 화면으로 미리 본다. 날씨·조황은 넘기지 않아 비어 있다. */
export default function ScenePreview({ bytes, pointId, className }: {
  bytes: ArrayBuffer; pointId: string; className?: string;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const frame = frameRef.current?.contentWindow;
      if (!frame || e.origin !== window.location.origin || e.source !== frame) return;
      if (e.data?.type !== 'walkinghook:event') return;
      if (e.data.event === 'error') setFailed(true);
      if (e.data.event !== 'ready') return;
      setFailed(false);
      frame.postMessage({ type: 'walkinghook:call', fn: 'open', args: [bytes, pointId] }, window.location.origin);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [bytes, pointId]);

  if (failed) return <div className={className} role="alert">이 파일은 3D로 열리지 않습니다.</div>;
  return <iframe ref={frameRef} className={className} src="/scene3d/viewer.html" title="올릴 3D 미리보기" />;
}
