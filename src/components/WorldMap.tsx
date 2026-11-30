'use client';

import { useMemo } from 'react';
import {
  ComposableMap,
  Geographies,
  Geography,
  Marker,
  ZoomableGroup,
} from 'react-simple-maps';
// useMapContext is not in the type declarations but is exported at runtime
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useMapContext } = require('react-simple-maps') as { useMapContext: () => { projection: (coords: [number, number]) => [number, number] | null } };

// CDN URL — avoids basePath issues on GitHub Pages deployments
const geoUrl = 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json';

export interface CategoryArc {
  categoryId: string;
  color: string;
  label: string;
  bestCost: number | null;
}

interface FeeToggles {
  sendingInUSD: boolean;
  receivingInUSD: boolean;
}

interface WorldMapProps {
  toCountry: string;
  bestCost: number | null;
  amount: number;
  onCountryClick?: (countryCode: string) => void;
  categoryArcs?: CategoryArc[];
  hoveredCategory?: string | null;
  expandedProviderFlow?: { onRamp?: string; network?: string; offRamp?: string; settlement?: string };
  expandedMethodName?: string;
  feeToggles?: FeeToggles;
  fullWorld?: boolean;
  legendBottom?: number;
  /**
   * Phone card: no legend or panel labels (the caller draws its own), and no
   * drag/pinch — inside a scrolling page a one-finger swipe should scroll.
   */
  compact?: boolean;
}

// ISO 3166-1 numeric → two-letter code for supported corridors
const ISO_NUMERIC_TO_CODE: Record<string, string> = {
  '484': 'MX', '356': 'IN', '608': 'PH', '076': 'BR', '792': 'TR',
  '320': 'GT', '214': 'DO', '032': 'AR', '566': 'NG', '360': 'ID',
};

// Geographic coordinates [longitude, latitude] per the react-simple-maps convention
const COORDS: Record<string, [number, number]> = {
  US: [ -96.0,  38.5],
  MX: [-102.5,  24.0],
  BR: [ -51.9, -14.2],
  PH: [ 121.8,  12.9],
  IN: [  78.9,  20.6],
  TR: [  35.2,  38.9],
  GT: [ -90.2,  15.8],
  DO: [ -70.2,  18.7],
  AR: [ -64.2, -34.6],
  NG: [   8.7,   9.1],
  ID: [ 113.9,  -0.8],
};

const FROM_COUNTRY = 'US';
const fromCoords = COORDS[FROM_COUNTRY];

// Perpendicular offset (SVG px) per category — creates the fan effect
const CATEGORY_OFFSET: Record<string, number> = {
  traditional_methods: -90,
  digital_wallets:     -35,
  remittance_services:  35,
  crypto_routes:        90,
};

const CATEGORY_DASH: Record<string, string> = {
  traditional_methods: '8 5',
  digital_wallets:     '12 5',
  remittance_services: '4 4',
  crypto_routes:       '2 5',
};

// Inner component — must be inside ComposableMap to use useMapContext
function CurvedArcLayer({
  fromCoords,
  toCoords,
  categoryArcs,
  hoveredCategory,
  globalBestCost,
  expandedProviderFlow,
  feeToggles,
}: {
  fromCoords: [number, number];
  toCoords: [number, number];
  categoryArcs: CategoryArc[];
  hoveredCategory?: string | null;
  globalBestCost?: number | null;
  expandedProviderFlow?: { onRamp?: string; network?: string; offRamp?: string; settlement?: string };
  expandedMethodName?: string;
  feeToggles?: FeeToggles;
}) {
  const { projection } = useMapContext();
  const from = projection(fromCoords);
  const to   = projection(toCoords);
  if (!from || !to) return null;

  const [x1, y1] = from;
  const [x2, y2] = to;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  // Perpendicular unit vector (rotated 90° CCW)
  const nx = -dy / len;
  const ny =  dx / len;

  // Jump-node visualization: 4 points — sender, on-ramp, off-ramp, recipient
  const showRamps = !!(expandedProviderFlow && hoveredCategory === 'crypto_routes');
  const cryptoOff = CATEGORY_OFFSET['crypto_routes'] ?? 0;
  const ccx = mx + nx * cryptoOff;
  const ccy = my + ny * cryptoOff;

  // Parallel unit vector (along the US→dest direction in SVG space)
  const pux = dx / len, puy = dy / len;
  // Node offset: 15% of arc length, capped at 45px — keeps nodes inside their country
  const nodeDist = Math.min(45, len * 0.15);
  const orx = x1 + pux * nodeDist,  ory = y1 + puy * nodeDist;  // on-ramp SVG pos
  const ofx = x2 - pux * nodeDist,  ofy = y2 - puy * nodeDist;  // off-ramp SVG pos
  // Network arc label: bezier midpoint ≈ 0.25*from + 0.5*CP + 0.25*to, pushed perpendicular
  const netLx = (orx + ofx) / 2 + nx * cryptoOff * 0.5;
  const netLy = (ory + ofy) / 2 + ny * cryptoOff * 0.5;

  return (
    <>
      {/* Non-hovered arcs */}
      {categoryArcs
        .filter(arc => arc.categoryId !== hoveredCategory)
        .map(arc => {
          const off = CATEGORY_OFFSET[arc.categoryId] ?? 0;
          const cx = mx + nx * off;
          const cy = my + ny * off;
          return (
            <path
              key={arc.categoryId}
              d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
              stroke={arc.color}
              strokeWidth={1.2}
              strokeDasharray={CATEGORY_DASH[arc.categoryId] ?? '6 4'}
              strokeLinecap="round"
              fill="none"
              opacity={hoveredCategory ? 0.15 : 0.55}
              className="dash-animate"
            />
          );
        })
      }
      {/* Hovered arc — solid line + cost bubble, hidden when segments are shown */}
      {hoveredCategory && !showRamps && categoryArcs
        .filter(arc => arc.categoryId === hoveredCategory)
        .map(arc => {
          const off = CATEGORY_OFFSET[arc.categoryId] ?? 0;
          const cx = mx + nx * off;
          const cy = my + ny * off;
          // Bubble at bezier midpoint: (x1 + 2*cx + x2) / 4
          const bx = (x1 + 2 * cx + x2) / 4;
          const by = (y1 + 2 * cy + y2) / 4;

          // Delta vs global best
          const catBest = arc.bestCost;
          const delta = (catBest !== null && globalBestCost !== null && globalBestCost !== undefined)
            ? catBest - globalBestCost : null;
          const isBest = delta !== null && Math.abs(delta) < 0.01;
          const cheaper = delta !== null && delta < -0.01;
          const deltaLabel = isBest ? '★ BEST' : delta !== null
            ? `${cheaper ? '▼' : '▲'} $${Math.abs(delta).toFixed(2)} ${cheaper ? 'less' : 'more'}`
            : null;
          const deltaColor = isBest ? arc.color : cheaper ? 'var(--accent-green-08)' : 'var(--accent-red-02)';

          const costLine = catBest !== null ? `$${catBest.toFixed(2)}` : null;
          const bubbleW = 72;

          return (
            <g key={arc.categoryId + '-active'}>
              <path
                d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
                stroke={arc.color}
                strokeWidth={2.8}
                strokeDasharray={CATEGORY_DASH[arc.categoryId] ?? '6 4'}
                strokeLinecap="round"
                fill="none"
                opacity={1}
                className="dash-animate"
              />
              {/* Cost bubble */}
              {costLine && (
                <g>
                  <rect
                    x={bx - bubbleW / 2} y={by - 18}
                    width={bubbleW} height={deltaLabel ? 26 : 16}
                    rx={3}
                    fill="var(--accentfill-blue-17)"
                    stroke={arc.color}
                    strokeWidth={0.8}
                    opacity={0.95}
                  />
                  <text x={bx} y={by - 6} textAnchor="middle"
                    fill={arc.color} fontSize={9} fontWeight={700}
                    fontFamily="ui-monospace, monospace">
                    {costLine}
                  </text>
                  {deltaLabel && (
                    <text x={bx} y={by + 5} textAnchor="middle"
                      fill={deltaColor} fontSize={6.5} fontWeight={600}
                      fontFamily="ui-monospace, monospace">
                      {deltaLabel}
                    </text>
                  )}
                </g>
              )}
            </g>
          );
        })
      }

      {/* 4-point jump visualization — sender → on-ramp ···arc··· off-ramp → recipient */}
      {showRamps && (() => {
        const pf = expandedProviderFlow!;
        // Respect fee toggles: if sender/recipient already holds crypto, hide that ramp jump
        const showOnRamp  = !!(pf.onRamp  && feeToggles?.sendingInUSD  !== false);
        const showOffRamp = !!(pf.offRamp && feeToggles?.receivingInUSD !== false);
        const arcFromX = showOnRamp  ? orx : x1;
        const arcFromY = showOnRamp  ? ory : y1;
        const arcToX   = showOffRamp ? ofx : x2;
        const arcToY   = showOffRamp ? ofy : y2;
        return (
          <>
            {/* Jump 1: Sender → on-ramp exchange (short dashed line near origin) */}
            {showOnRamp && (
              <>
                <line x1={x1} y1={y1} x2={orx} y2={ory}
                  stroke="var(--accent-blue-10)" strokeWidth={1.5} strokeDasharray="3 2" opacity={0.75} />
                <circle cx={orx} cy={ory} r={4.5} fill="var(--accentfill-blue-17)" stroke="var(--accent-blue-10)" strokeWidth={1.5} />
                <text x={orx} y={ory - 10} textAnchor="middle"
                  fill="var(--accent-blue-10)" fontSize={7.5} fontWeight={700} fontFamily="ui-monospace, monospace">
                  {pf.onRamp}
                </text>
                <text x={orx} y={ory + 16} textAnchor="middle"
                  fill="var(--accent-blue-25)" fontSize={6} fontFamily="ui-monospace, monospace">
                  on-ramp
                </text>
              </>
            )}

            {/* Blockchain network arc: on-ramp → off-ramp */}
            <path
              d={`M ${arcFromX} ${arcFromY} Q ${ccx} ${ccy} ${arcToX} ${arcToY}`}
              stroke="var(--accent-teal-12)" strokeWidth={2.5} fill="none" strokeLinecap="round" opacity={0.9}
            />
            <text x={netLx} y={netLy - 9} textAnchor="middle"
              fill="var(--accent-teal-12)" fontSize={7.5} fontWeight={700} fontFamily="ui-monospace, monospace">
              {pf.network ?? 'Network'}
            </text>

            {/* Jump 2: off-ramp exchange → recipient (short dashed line near destination) */}
            {showOffRamp && (
              <>
                <circle cx={ofx} cy={ofy} r={4.5} fill="var(--accentfill-blue-17)" stroke="var(--accent-violet-01)" strokeWidth={1.5} />
                <line x1={ofx} y1={ofy} x2={x2} y2={y2}
                  stroke="var(--accent-violet-01)" strokeWidth={1.5} strokeDasharray="3 2" opacity={0.75} />
                <text x={ofx} y={ofy - 10} textAnchor="middle"
                  fill="var(--accent-violet-01)" fontSize={7.5} fontWeight={700} fontFamily="ui-monospace, monospace">
                  {pf.offRamp}
                </text>
                <text x={ofx} y={ofy + 16} textAnchor="middle"
                  fill="var(--accent-violet-04)" fontSize={6} fontFamily="ui-monospace, monospace">
                  off-ramp
                </text>
              </>
            )}

            {/* Cost bubble — crypto arc, above the network label */}
            {(() => {
              const cryptoArc = categoryArcs.find(a => a.categoryId === 'crypto_routes');
              const catBest = cryptoArc?.bestCost ?? null;
              if (catBest === null) return null;
              const delta = globalBestCost != null ? catBest - globalBestCost : null;
              const isBest = delta !== null && Math.abs(delta) < 0.01;
              const cheaper = delta !== null && delta < -0.01;
              const deltaLabel = isBest ? '★ BEST'
                : delta !== null ? `${cheaper ? '▼' : '▲'} $${Math.abs(delta).toFixed(2)} ${cheaper ? 'less' : 'more'}`
                : null;
              const arcColor = 'var(--accent-teal-12)';
              const deltaColor = isBest ? arcColor : cheaper ? 'var(--accent-green-08)' : 'var(--accent-red-02)';
              const bw = 72;
              return (
                <g>
                  <rect x={netLx - bw / 2} y={netLy - 32} width={bw} height={deltaLabel ? 26 : 16} rx={3}
                    fill="var(--accentfill-blue-17)" stroke={arcColor} strokeWidth={0.8} opacity={0.95} />
                  <text x={netLx} y={netLy - 20} textAnchor="middle"
                    fill={arcColor} fontSize={9} fontWeight={700} fontFamily="ui-monospace, monospace">
                    ${catBest.toFixed(2)}
                  </text>
                  {deltaLabel && (
                    <text x={netLx} y={netLy - 10} textAnchor="middle"
                      fill={deltaColor} fontSize={6.5} fontWeight={600} fontFamily="ui-monospace, monospace">
                      {deltaLabel}
                    </text>
                  )}
                </g>
              );
            })()}
          </>
        );
      })()}
    </>
  );
}

/**
 * Phone framing: fit both endpoints into the full-width ~1.45:1 strip. With
 * "slice" against the 1680×560 viewBox only ~810×560 viewBox units show, so
 * zoom is solved from the Mercator distance between the points (projection
 * scale 205).
 */
const COMPACT_VISIBLE = { w: 560 * 1.45, h: 560 };
function compactView(from: [number, number], to: [number, number]) {
  const rad = Math.PI / 180;
  const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * rad) / 2));
  // No antimeridian wrap: arcs to PH/ID run east across the Atlantic, like the desktop map.
  const dx = 205 * Math.abs(to[0] - from[0]) * rad;
  const dy = 205 * Math.abs(mercY(to[1]) - mercY(from[1]));
  const zoom = Math.min(3, Math.max(0.55, Math.min((COMPACT_VISIBLE.w * 0.72) / dx, (COMPACT_VISIBLE.h * 0.62) / Math.max(dy, 1))));
  const midMerc = (mercY(to[1]) + mercY(from[1])) / 2;
  const midLat = (2 * Math.atan(Math.exp(midMerc)) - Math.PI / 2) / rad;
  // Nudge north a little so the arcs (which bow upward) stay in frame.
  return { center: [(from[0] + to[0]) / 2, midLat + 4 / zoom] as [number, number], zoom };
}

export default function WorldMap({ toCountry, bestCost, amount, onCountryClick, categoryArcs, hoveredCategory, expandedProviderFlow, expandedMethodName, feeToggles, fullWorld, legendBottom = 14, compact = false }: WorldMapProps) {
  const toCoords = COORDS[toCountry] ?? COORDS['MX'];
  const corridorMidpoint = useMemo(() => {
    const midLon = (fromCoords[0] + toCoords[0]) / 2;
    const midLat = (fromCoords[1] + toCoords[1]) / 2;
    return [midLon, midLat] as [number, number];
  }, [toCoords]);

  const { center, zoom } = useMemo(() => {
    if (fullWorld) {
      const [midLon, midLat] = corridorMidpoint;
      let dLon = Math.abs(toCoords[0] - fromCoords[0]);
      if (dLon > 180) dLon = 360 - dLon;
      // Zoom out progressively for long-haul corridors
      const fullWorldZoom = dLon > 160 ? 0.58 : dLon > 120 ? 0.65 : dLon > 90 ? 0.80 : 1;
      return { center: [midLon, midLat - 5] as [number, number], zoom: fullWorldZoom };
    }

    let dLon = Math.abs(toCoords[0] - fromCoords[0]);
    if (dLon > 180) dLon = 360 - dLon;

    const [midLon, midLat] = corridorMidpoint;
    const dLat = Math.abs(toCoords[1] - fromCoords[1]);
    const isVeryLongHaul = dLon > 130;
    const isLongHaul = dLon > 110;
    const effectiveLonSpan = isLongHaul ? dLon * 0.62 : dLon * 0.88;
    const effectiveLatSpan = isLongHaul ? dLat * 1.1 : dLat * 1.34;
    const span = Math.max(effectiveLonSpan, effectiveLatSpan) + (isLongHaul ? 12 : 24);
    const maxZoom = isVeryLongHaul ? 1.1 : isLongHaul ? 1.82 : 1.55;
    const minZoom = isVeryLongHaul ? 0.9 : isLongHaul ? 1.26 : 1.02;
    const derivedZoom = Math.min(maxZoom, Math.max(minZoom, 310 / span));

    // For very long-haul, shift center east (+15°) so the destination clears the Best Rates panel
    const centerLon = isVeryLongHaul ? midLon + 15 : isLongHaul ? midLon - 8 : midLon;
    const centerLat = isLongHaul ? midLat - 2 : midLat;

    if (compact) return compactView(fromCoords, toCoords);

    return {
      center: [centerLon, centerLat] as [number, number],
      zoom: derivedZoom,
    };
  }, [corridorMidpoint, toCoords, fullWorld, compact]);

  // Bubble sits slightly north of the geographic midpoint, above the arc
  // Offset scales down as we zoom in so it stays above the arc
  const bubbleOffset = Math.max(4, 14 / zoom);
  const bubbleCoords: [number, number] = [
    corridorMidpoint[0],
    corridorMidpoint[1] + bubbleOffset,
  ];

  const sendingLabel =
    '$' + amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div
      className="relative w-full h-full overflow-hidden"
      style={{
        background:
          'linear-gradient(180deg, var(--surfacea-a01) 0%, var(--surfacea-a02) 100%)',
      }}
    >
      <div
        aria-hidden
        style={{
          position: 'absolute',
          inset: 0,
          background: 'linear-gradient(90deg, var(--tint-a11) 0%, var(--tint-a19) 30%, var(--tint-a21) 55%, var(--tint-a14) 100%)',
          pointerEvents: 'none',
        }}
      />
      {!compact && <>
      {/* Panel labels */}
      <div className="absolute top-3 left-4 z-10 pointer-events-none select-none text-[10px] font-bold tracking-widest uppercase" style={{ color: 'var(--text-22)' }}>
        Payment Flow
      </div>
      <div className="absolute top-3 right-4 z-10 pointer-events-none select-none text-[11px] font-semibold tabular-nums" style={{ color: 'var(--text-06)' }}>
        Sending {sendingLabel}
      </div>

      {/* Map legend — bottom right */}
      <div
        className="absolute z-20 pointer-events-none select-none"
        style={{ bottom: legendBottom, right: 14, display: 'flex', flexDirection: 'column', gap: 4, transition: 'bottom 0.22s ease' }}
      >
        <div style={{ background: 'var(--surfacea-a08)', border: '1px solid var(--accentfill-blue-06)', borderRadius: 4, padding: '5px 10px', display: 'flex', flexDirection: 'column', gap: 3 }}>
          <div style={{ fontSize: 7, fontWeight: 700, letterSpacing: '0.14em', color: 'var(--accent-blue-22)', textTransform: 'uppercase', marginBottom: 2 }}>Legend</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--accent-green-08)', display: 'inline-block', flexShrink: 0 }} />
            <span style={{ fontSize: 8, color: 'var(--text-09)', fontFamily: 'ui-monospace, monospace' }}>Origin (sender, US)</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--accent-teal-03)', display: 'inline-block', flexShrink: 0 }} />
            <span style={{ fontSize: 8, color: 'var(--text-09)', fontFamily: 'ui-monospace, monospace' }}>Destination (recipient)</span>
          </div>
          {categoryArcs && categoryArcs.length > 0 ? (
            categoryArcs.map(arc => (
              <div key={arc.categoryId} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{
                  width: 16, height: 1.5,
                  background: `repeating-linear-gradient(90deg,${arc.color} 0,${arc.color} 4px,transparent 4px,transparent 8px)`,
                  display: 'inline-block', flexShrink: 0,
                  opacity: hoveredCategory && hoveredCategory !== arc.categoryId ? 0.3 : 1,
                  transition: 'opacity 0.15s',
                }} />
                <span style={{
                  fontSize: 8, color: hoveredCategory === arc.categoryId ? arc.color : 'var(--text-09)',
                  fontFamily: 'ui-monospace, monospace',
                  transition: 'color 0.15s',
                }}>
                  {arc.label}
                </span>
              </div>
            ))
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 16, height: 1.5, background: 'repeating-linear-gradient(90deg,var(--accent-green-08) 0,var(--accent-green-08) 4px,transparent 4px,transparent 8px)', display: 'inline-block', flexShrink: 0 }} />
              <span style={{ fontSize: 8, color: 'var(--text-09)', fontFamily: 'ui-monospace, monospace' }}>Transfer route (lowest cost)</span>
            </div>
          )}
        </div>
      </div>
      </>}

      {/*
        ComposableMap — follows the official react-simple-maps getting-started pattern.
        width/height define the SVG viewBox; CSS fills the container.
        scale=153 + center=[10,0] fits the full world in an 800×400 viewport.
      */}
      <ComposableMap
        projection="geoMercator"
        projectionConfig={{ scale: 205, center: [0, 12] }}
        width={1680}
        height={560}
        preserveAspectRatio="xMidYMid slice"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          background: 'transparent',
          display: 'block',
        }}
      >
        <ZoomableGroup
          center={center}
          zoom={zoom}
          minZoom={0.5}
          maxZoom={4}
          translateExtent={[[-420, -180], [2100, 760]]}
          filterZoomEvent={compact ? () => false : undefined}
        >
          {/*
            Geographies — loads the local TopoJSON file.
            Each Geography is a <path> with fill, stroke, and hover/press styles.
          */}
          <Geographies geography={geoUrl}>
            {({ geographies }) =>
              geographies.map((geo) => {
                const code = ISO_NUMERIC_TO_CODE[geo.id as string];
                const isClickable = !!code && !!onCountryClick;
                const isActive = code === toCountry;
                return (
                  <Geography
                    key={geo.rsmKey}
                    geography={geo}
                    fill={isActive ? 'var(--accent-blue-14)' : 'var(--surface-01)'}
                    stroke="var(--border-05)"
                    strokeWidth={0.36}
                    onClick={isClickable ? () => onCountryClick(code) : undefined}
                    style={{
                      default: { outline: 'none', fill: isActive ? 'var(--accent-blue-14)' : 'var(--surface-01)', cursor: isClickable ? 'pointer' : 'default' },
                      hover:   { outline: 'none', fill: isClickable ? 'var(--accent-blue-09)' : isActive ? 'var(--accent-blue-14)' : 'var(--surface-01)', cursor: isClickable ? 'pointer' : 'default' },
                      pressed: { outline: 'none', fill: isActive ? 'var(--accent-blue-14)' : 'var(--surface-01)' },
                    }}
                  />
                );
              })
            }
          </Geographies>

          {/* Curved arcs — one per category, fanned out via bezier offsets */}
          {categoryArcs && categoryArcs.length > 0 ? (
            <CurvedArcLayer
              fromCoords={fromCoords}
              toCoords={toCoords}
              categoryArcs={categoryArcs}
              hoveredCategory={hoveredCategory}
              globalBestCost={bestCost}
              expandedProviderFlow={expandedProviderFlow}
              expandedMethodName={expandedMethodName}
              feeToggles={feeToggles}
            />
          ) : (
            <CurvedArcLayer
              fromCoords={fromCoords}
              toCoords={toCoords}
              categoryArcs={[{ categoryId: 'crypto_routes', color: 'var(--accent-green-08)', label: 'Transfer route', bestCost: null }]}
              hoveredCategory={null}
            />
          )}

          {/* Best-cost callout bubble — hidden when a category is highlighted or ramp nodes shown */}
          {bestCost !== null && !hoveredCategory && !(expandedProviderFlow && hoveredCategory === 'crypto_routes') && (
            <Marker coordinates={bubbleCoords}>
              <rect x="-38" y="-12" width="76" height="22" rx="3" fill="var(--accentfill-green-07)" stroke="var(--accent-green-08)" strokeWidth="0.8" />
              <text
                textAnchor="middle"
                dy="4"
                fill="var(--accent-green-08)"
                fontSize="9.5"
                fontWeight="700"
                fontFamily="ui-monospace, 'Cascadia Code', monospace"
              >
                Best: ${bestCost.toFixed(2)}
              </text>
            </Marker>
          )}

          {/* Origin marker — US (electric green) */}
          <Marker coordinates={fromCoords}>
            <circle r={9} fill="var(--accent-green-08)" opacity={0.12} />
            <circle r={4} fill="var(--accent-green-08)" />
            <text
              textAnchor="middle"
              y={-13}
              fill="var(--accent-green-08)"
              fontSize={8}
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
              letterSpacing="1"
            >
              {FROM_COUNTRY}
            </text>
          </Marker>

          {/* Destination marker (bright cyan) — updates when corridor changes */}
          <Marker coordinates={toCoords}>
            <circle r={9} fill="var(--accent-teal-03)" opacity={0.12} />
            <circle r={4} fill="var(--accent-teal-03)" />
            <text
              textAnchor="middle"
              y={18}
              fill="var(--accent-teal-03)"
              fontSize={8}
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
              letterSpacing="1"
            >
              {toCountry}
            </text>
          </Marker>
        </ZoomableGroup>
      </ComposableMap>
    </div>
  );
}
