import { useState } from 'react';
import { FISH_SPECIES_LABELS } from '../../api/fishSpecies';
import {
  OWN_MIN_POSTS,
  type PointSeason,
  type SeasonGroup,
  type TimeOfDay,
} from '../../api/seasonApi';
import styles from './SeasonDetail.module.css';

const TOD: TimeOfDay[] = ['DAWN', 'DAY', 'DUSK', 'NIGHT'];
const MONTHS = Array.from({ length: 12 }, (_, i) => i);

/**
 * 포인트 하나의 조행기 시즌 정보.
 *
 * 시즌 지도의 오른쪽 패널과 "모든 낚시 포인트" 핀 상세가 같은 컴포넌트를 쓴다.
 * 그룹이 둘(이 포인트 / ○○ 일대)이면 위에서 고를 수 있다.
 */
export default function SeasonDetail({
  season, month, onMonthChange,
}: {
  season: PointSeason;
  /** 0~11 */
  month: number;
  onMonthChange?: (m: number) => void;
}) {
  const initial: 'own' | 'area' =
    season.own && (season.own.posts >= OWN_MIN_POSTS || !season.area) ? 'own' : 'area';
  const [which, setWhich] = useState<'own' | 'area'>(initial);
  const g: SeasonGroup | null = (which === 'own' ? season.own : season.area) ?? season.own ?? season.area;

  if (!g) {
    return <div className={styles.empty}>이 포인트를 콕 집어 말한 조행기가 아직 없습니다.</div>;
  }
  const d = g.detail;
  const L = season.labels;
  const label = (k: string) => FISH_SPECIES_LABELS[k as keyof typeof FISH_SPECIES_LABELS] ?? k;

  const monthSpecies = d.species
    .map((s) => ({ code: s.code, n: s.months[month] }))
    .filter((s) => s.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 6);
  const msMax = Math.max(1, ...monthSpecies.map((s) => s.n));
  const temp = d.waterTemp[month];
  const tod = TOD.map((k) => ({ k, n: d.timeOfDay[k]?.[month] ?? 0 }));
  const todMax = Math.max(1, ...tod.map((t) => t.n));
  const postsMax = Math.max(1, ...d.months);
  const heatMax = Math.max(1, ...d.species.slice(0, 8).flatMap((s) => s.months));
  /* 어종 하나만 다룬 글에서 모은 채비. 한 칸이라도 있는 어종만 */
  const spTackle = (d.tackle.bySpecies ?? []).filter((x) => x.metalJigG || x.jigheadG || x.rodFt || x.pe);
  const lureMax = Math.max(1, ...d.lureTypes.map((x) => x.count));
  const techMax = Math.max(1, ...d.techniques.map((x) => x.count));
  const tempVals = d.waterTemp.filter((t): t is NonNullable<typeof t> => !!t);
  /* 축은 5℃ 단위로 끊는다. 데이터보다 한 칸 여유를 두고, 최소 10℃ 폭 */
  const dataLo = Math.min(...tempVals.map((t) => t.min));
  const dataHi = Math.max(...tempVals.map((t) => t.max));
  const tLo = Math.floor((dataLo - 1) / 5) * 5;
  const tHi = Math.max(tLo + 10, Math.ceil((dataHi + 1) / 5) * 5);
  const tTicks: number[] = [];
  for (let v = tLo; v <= tHi; v += 5) tTicks.push(v);
  const tpct = (v: number) => ((v - tLo) / (tHi - tLo)) * 100;
  const tempNow = d.waterTemp[month];
  const years = Object.entries(d.years).map(([y, n]) => `${y}년 ${n}`).join(' · ');
  const few = d.posts < 10;

  return (
    <div className={styles.wrap}>
      {season.own && season.area && (
        <div className={styles.scopeTabs} role="tablist">
          <button type="button" role="tab" aria-selected={which === 'own'}
            className={which === 'own' ? styles.tabOn : styles.tab} onClick={() => setWhich('own')}>
            이 포인트 {season.own.posts}건
          </button>
          <button type="button" role="tab" aria-selected={which === 'area'}
            className={which === 'area' ? styles.tabOn : styles.tab} onClick={() => setWhich('area')}>
            {season.area.label} {season.area.posts}건
          </button>
        </div>
      )}

      <div className={styles.head}>
        <div className={styles.headTitle}>
          {g.scope === 'AREA' ? `${g.label} 기준` : '이 포인트를 말한 조행기'}
        </div>
        <div className={styles.headSub}>
          본문 {d.posts}건 (워킹 {d.shore} · 선상 {d.boat}) · {years}
        </div>
        {few && <div className={styles.warn}>글이 {d.posts}건뿐이라 숫자는 참고만 하세요.</div>}
      </div>

      {d.insights.length > 0 && (
        <ul className={styles.insights}>
          {d.insights.map((t) => <li key={t}>{t}</li>)}
        </ul>
      )}

      <section className={styles.card}>
        <h4 className={styles.h}>월별 어종</h4>
        <div className={styles.cal}>
          <span />
          {MONTHS.map((m) => (
            <button key={m} type="button" onClick={() => onMonthChange?.(m)}
              className={m === month ? styles.calMonthOn : styles.calMonth}
              aria-label={`${m + 1}월 보기`}>{m + 1}</button>
          ))}
          <span className={styles.calLabel}>글 수</span>
          {d.months.map((v, m) => (
            <span key={m} className={styles.calBarCell}>
              <span className={m === month ? styles.calBarOn : styles.calBar}
                style={{ height: `${Math.max(2, Math.round((v / postsMax) * 28))}px` }} title={`${m + 1}월 ${v}건`} />
            </span>
          ))}
          {d.species.slice(0, 8).map((s) => (
            <Row key={s.code} name={label(s.code)} months={s.months} max={heatMax} month={month} />
          ))}
        </div>
      </section>

      <section className={styles.card}>
        <h4 className={styles.h}>{month + 1}월 이곳</h4>
        {d.months[month] === 0 ? (
          <div className={styles.muted}>{month + 1}월 글이 없습니다.</div>
        ) : (
          <>
            <div className={styles.bars}>
              {monthSpecies.map((s) => (
                <Bar key={s.code} name={label(s.code)} v={s.n} max={msMax} />
              ))}
            </div>
            <div className={styles.kv}>
              <span className={styles.muted}>수온</span>
              {temp ? <b>{fmt(temp.min)}~{fmt(temp.max)}℃ <span className={styles.muted}>({temp.n}건)</span></b>
                : <span className={styles.muted}>적힌 글 없음</span>}
            </div>
            {tod.some((t) => t.n > 0) && (
              <div className={styles.tod}>
                {tod.map((t) => (
                  <div key={t.k} className={styles.todCol}>
                    <span className={styles.todBarBox}>
                      <span className={styles.todBar} style={{ height: `${Math.max(3, Math.round((t.n / todMax) * 40))}px` }} />
                    </span>
                    <span className={styles.todLabel}>{L.timeOfDay[t.k]} {t.n}</span>
                  </div>
                ))}
              </div>
            )}
            <div className={styles.pills}>
              <span className={styles.pill}>글 {d.months[month]}</span>
              <span className={styles.pill}>꽝 {d.skunk[month]}</span>
              <span className={styles.pill}>바람·파도 셈 {d.windWave[month]}</span>
              <span className={styles.pill}>자리 부족 {d.crowded[month]}</span>
            </div>
          </>
        )}
      </section>

      {(d.lureTypes.length > 0 || spTackle.length > 0 || d.tackle.mostlyBoat) && (
        <section className={styles.card}>
          <h4 className={styles.h}>사용한 채비</h4>
          {spTackle.length > 0 && (
            <div className={styles.spTackle}>
              {spTackle.map((t) => (
                <div key={t.code} className={styles.spRow}>
                  <b className={styles.spName}>{label(t.code)}</b>
                  <span className={styles.spItems}>
                    {t.metalJigG && <span>메탈지그 {span(t.metalJigG)}g</span>}
                    {t.jigheadG && <span>지그헤드 {span(t.jigheadG)}g</span>}
                    {t.rodFt && <span>로드 {span(t.rodFt)}ft</span>}
                    {t.pe && <span>합사 {span(t.pe)}호</span>}
                  </span>
                </div>
              ))}
            </div>
          )}
          {d.tackle.mostlyBoat && (
            <p className={styles.note}>이곳 글은 절반 넘게 선상이라 어종별 채비는 따로 보여주지 않습니다.</p>
          )}
          {d.lureTypes.length > 0 && (
            <>
              <div className={styles.sub}>루어 종류</div>
              <div className={styles.bars}>
                {d.lureTypes.slice(0, 6).map((x) => (
                  <Bar key={x.type} name={L.lureTypes[x.type] ?? x.type} v={x.count} max={lureMax} wide />
                ))}
              </div>
            </>
          )}
          {d.techniques.length > 0 && (
            <>
              <div className={styles.sub}>기법</div>
              <div className={styles.bars}>
                {d.techniques.map((x) => (
                  <Bar key={x.type} name={L.techniques[x.type] ?? x.type} v={x.count} max={techMax} wide />
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {tempVals.length >= 3 && (
        <section className={styles.card}>
          <h4 className={styles.h}>달별 수온</h4>
          <div className={styles.tempNow}>
            <b>{month + 1}월</b>
            {tempNow
              ? <> {fmt(tempNow.min)}~{fmt(tempNow.max)}℃ <span className={styles.muted}>· 수온 적힌 글 {tempNow.n}건</span></>
              : <span className={styles.muted}> 수온이 적힌 글 없음</span>}
          </div>
          <div className={styles.tempChart}>
            {/* 왼쪽 눈금 */}
            <div className={styles.tempYAxis}>
              {tTicks.map((v) => (
                <span key={v} style={{ bottom: `${tpct(v)}%` }}>{v}℃</span>
              ))}
            </div>
            <div className={styles.tempPlot}>
              {tTicks.map((v) => (
                <span key={v} className={styles.tempGrid} style={{ bottom: `${tpct(v)}%` }} />
              ))}
              {d.waterTemp.map((t, m) => (
                <button key={m} type="button" className={styles.tempCol}
                  onClick={() => onMonthChange?.(m)}
                  aria-label={t ? `${m + 1}월 ${fmt(t.min)}~${fmt(t.max)}℃` : `${m + 1}월 수온 없음`}>
                  {t && (
                    <span className={m === month ? styles.tempBarOn : styles.tempBar}
                      style={{ bottom: `${tpct(t.min)}%`, height: `${Math.max(2, tpct(t.max) - tpct(t.min))}%` }}>
                      <span className={styles.tempHi}>{Math.round(t.max)}</span>
                      <span className={styles.tempLo}>{Math.round(t.min)}</span>
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.tempMonths}>
            {MONTHS.map((m) => (
              <span key={m} className={m === month ? styles.tempLabelOn : styles.tempLabel}>{m + 1}월</span>
            ))}
          </div>
          <div className={styles.tempNote}>막대 위 숫자는 그 달 높은 쪽, 아래 숫자는 낮은 쪽 수온(℃)입니다.</div>
        </section>
      )}

    </div>
  );
}

/** 1~2 / 같으면 1 */
function span(r: { min: number; max: number }): string {
  return r.min === r.max ? fmt(r.min) : `${fmt(r.min)}~${fmt(r.max)}`;
}

function fmt(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, '');
}

function Row({ name, months, max, month }: { name: string; months: number[]; max: number; month: number }) {
  return (
    <>
      <span className={styles.calLabel}>{name}</span>
      {months.map((v, m) => {
        const a = v === 0 ? 0.06 : 0.18 + 0.82 * (v / max);
        return (
          <span key={m} title={`${m + 1}월 ${v}건`}
            className={m === month ? styles.heatOn : styles.heat}
            style={{ background: `rgba(29,79,191,${a.toFixed(2)})`, color: a > 0.55 ? '#fff' : 'var(--color-text)' }}>
            {v || ''}
          </span>
        );
      })}
    </>
  );
}

function Bar({ name, v, max, wide }: { name: string; v: number; max: number; wide?: boolean }) {
  return (
    <div className={wide ? styles.barRowWide : styles.barRow}>
      <span className={styles.barName}>{name}</span>
      <span className={styles.barTrack}><span className={styles.barFill} style={{ width: `${Math.max(4, Math.round((v / max) * 100))}%` }} /></span>
      <span className={styles.barVal}>{v}</span>
    </div>
  );
}
