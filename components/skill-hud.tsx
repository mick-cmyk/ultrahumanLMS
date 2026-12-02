import { LEVELS, type Level } from '@/lib/mastery';

// A heads-up display of someone's skill levels: an arc-reactor ring for their
// overall level, a radar of every skill, and a readout of each one. Levels
// only, never percentages (staff see levels; managers get numbers in reports).
//
// The panel is a deep shade of the brand colour, dark like a visor in both
// themes. Its glow is the
// brand's own hue made bright (--brand-glow, brands/colour.ts), so each site
// lights it in its own colour. Amber for fading is a status colour, the same on every site.
// Motion lives in globals.css (.hud-*) and stops for prefers-reduced-motion.

export type HudSkill = { id: string; name: string; level: Level; fading: boolean };

const short = (s: string, n = 18) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function Reactor({ level }: { level: Level }) {
  const step = LEVELS[level].step;
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 160 160" className="h-28 w-28 shrink-0" aria-hidden="true">
      <defs>
        <filter id="hud-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {/* Outer ticks, turning slowly. */}
      <g className="hud-spin" style={{ transformOrigin: '80px 80px' }}>
        {Array.from({ length: 60 }, (_, i) => (
          <line
            key={i}
            x1="80"
            y1="4"
            x2="80"
            y2={i % 5 === 0 ? 12 : 8}
            transform={`rotate(${i * 6} 80 80)`}
            stroke="var(--hud)"
            strokeOpacity={i % 5 === 0 ? 0.9 : 0.35}
            strokeWidth="1.2"
          />
        ))}
      </g>
      {/* Dashed middle ring, turning the other way. */}
      <circle cx="80" cy="80" r="64" fill="none" stroke="var(--hud)" strokeOpacity="0.45" strokeDasharray="3 7" className="hud-spin-rev" style={{ transformOrigin: '80px 80px' }} />
      {/* The level arc: a quarter per level. */}
      <circle cx="80" cy="80" r={r} fill="none" stroke="var(--hud)" strokeOpacity="0.15" strokeWidth="9" />
      <circle
        cx="80"
        cy="80"
        r={r}
        fill="none"
        stroke="var(--hud)"
        strokeWidth="9"
        strokeLinecap="round"
        strokeDasharray={`${(step / 4) * c} ${c}`}
        transform="rotate(-90 80 80)"
        filter="url(#hud-glow)"
        className="hud-arc"
        style={{ '--hud-len': `${c}` } as React.CSSProperties}
      />
      {[0, 1, 2, 3].map((q) => (
        <line key={q} x1="80" y1="22" x2="80" y2="33" transform={`rotate(${q * 90} 80 80)`} stroke="var(--hud-bg)" strokeWidth="3" />
      ))}
      <circle cx="80" cy="80" r="36" fill="var(--hud)" fillOpacity="0.08" stroke="var(--hud)" strokeOpacity="0.5" className="hud-pulse" />
      <text x="80" y="76" textAnchor="middle" className="fill-[#e6edf3] font-mono text-[9px] tracking-[0.2em]">
        LEVEL
      </text>
      <text x="80" y="94" textAnchor="middle" className="fill-[#e6edf3] font-mono text-[17px] font-bold">
        {step}/4
      </text>
    </svg>
  );
}

function Radar({ skills }: { skills: HudSkill[] }) {
  const n = skills.length;
  const cx = 180;
  const cy = 128;
  const R = 92;
  const pt = (i: number, v: number) => {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2;
    return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v] as const;
  };
  // Every skill shows a sliver, so "not enough yet" still has a point.
  const poly = skills.map((s, i) => pt(i, Math.max(0.08, LEVELS[s.level].step / 4)).join(',')).join(' ');
  return (
    <svg viewBox="-80 -6 520 268" className="hidden w-full max-w-[300px] sm:block" aria-hidden="true">
      {[1, 2, 3, 4].map((ring) => (
        <polygon
          key={ring}
          points={skills.map((_, i) => pt(i, ring / 4).join(',')).join(' ')}
          fill="none"
          stroke="var(--hud)"
          strokeOpacity={ring === 4 ? 0.5 : 0.18}
          strokeDasharray={ring === 4 ? undefined : '2 4'}
        />
      ))}
      {skills.map((_, i) => {
        const [x, y] = pt(i, 1);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--hud)" strokeOpacity="0.2" />;
      })}
      {/* A sweep turning round the radar. */}
      <g className="hud-spin-fast" style={{ transformOrigin: `${cx}px ${cy}px` }}>
        <path d={`M${cx},${cy} L${cx},${cy - R} A${R},${R} 0 0,1 ${cx + R * Math.sin(0.5)},${cy - R * Math.cos(0.5)} Z`} fill="var(--hud)" fillOpacity="0.12" />
      </g>
      <polygon points={poly} fill="var(--hud)" fillOpacity="0.22" stroke="var(--hud)" strokeWidth="2" filter="url(#hud-glow)" className="hud-grow" style={{ transformOrigin: `${cx}px ${cy}px` }} />
      {skills.map((s, i) => {
        const [x, y] = pt(i, Math.max(0.08, LEVELS[s.level].step / 4));
        return <circle key={s.id} cx={x} cy={y} r="3.2" fill={s.fading ? '#f59e0b' : 'var(--hud)'} className={s.fading ? 'hud-blink' : undefined} />;
      })}
      {skills.map((s, i) => {
        const [x, y] = pt(i, 1.17);
        const anchor = Math.abs(x - cx) < 8 ? 'middle' : x > cx ? 'start' : 'end';
        return (
          <text key={s.id} x={x} y={y + 3} textAnchor={anchor} className={`font-mono text-[9.5px] ${s.fading ? 'fill-[#f59e0b]' : 'fill-[#c9d4df]'}`}>
            {short(s.name).toUpperCase()}
          </text>
        );
      })}
    </svg>
  );
}

export function SkillHud({ overall, skills, sample = false }: { overall: Level; skills: HudSkill[]; sample?: boolean }) {
  const fading = skills.filter((s) => s.fading).length;
  return (
    <div
      className="relative overflow-hidden rounded-xl border border-[color-mix(in_srgb,var(--hud)_45%,transparent)] bg-[var(--hud-bg)] px-4 py-3 text-[#e6edf3] shadow-[0_0_32px_-14px_var(--hud)]"
      style={
        {
          '--hud': 'var(--brand-glow, var(--brand-ink-dark))',
          '--hud-bg': 'color-mix(in srgb, var(--brand) 26%, #05070a)',
        } as React.CSSProperties
      }
    >
      {/* Dot grid and a scan line, for the visor feel. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.16] [background-image:radial-gradient(var(--hud)_1px,transparent_1px)] [background-size:14px_14px]" />
      <div aria-hidden="true" className="hud-scan pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-transparent via-[color-mix(in_srgb,var(--hud)_16%,transparent)] to-transparent" />
      {['left-1.5 top-1.5 border-l-2 border-t-2', 'right-1.5 top-1.5 border-r-2 border-t-2', 'bottom-1.5 left-1.5 border-b-2 border-l-2', 'bottom-1.5 right-1.5 border-b-2 border-r-2'].map((c) => (
        <span key={c} aria-hidden="true" className={`pointer-events-none absolute h-3 w-3 border-[var(--hud)] ${c}`} />
      ))}

      <div className="relative flex items-center justify-between gap-3 font-mono text-[9.5px] uppercase tracking-[0.2em] text-[#aab7c4]">
        <span>
          Skills <span className="text-[var(--hud)]">{'//'}</span> {sample ? 'sample data' : 'live'}
        </span>
        <span className="flex items-center gap-1.5">
          <span className={`h-1.5 w-1.5 rounded-full ${sample ? 'bg-[#f59e0b]' : 'bg-[var(--hud)]'} hud-blink`} />
          {skills.length} tracked{fading ? ` · ${fading} fading` : ''}
        </span>
      </div>

      <div className="relative mt-1 grid items-center gap-x-4 gap-y-2 [grid-template-columns:auto_minmax(0,1fr)] md:[grid-template-columns:auto_minmax(0,0.9fr)_minmax(0,1fr)]">
        <div className="flex flex-col items-center">
          <Reactor level={overall} />
          <p className="-mt-1 font-mono text-[10px] uppercase tracking-[0.25em] text-[var(--hud)]">{LEVELS[overall].label}</p>
        </div>
        {skills.length >= 3 && (
          <div className="hidden justify-center md:flex">
            <Radar skills={skills} />
          </div>
        )}
        <ul className="space-y-1.5">
          {skills.map((s) => {
            const step = LEVELS[s.level].step;
            return (
              <li key={s.id}>
                <div className="flex items-baseline justify-between gap-2 font-mono text-[10px] uppercase tracking-wider">
                  <span className={`truncate ${s.fading ? 'text-[#f59e0b]' : 'text-[#d3dce5]'}`}>
                    {s.name}
                    {s.fading && <span className="hud-blink"> ▲</span>}
                  </span>
                  <span className="shrink-0 text-[#aab7c4]">{LEVELS[s.level].label}</span>
                </div>
                <span className="mt-0.5 flex gap-1" aria-hidden="true">
                  {[1, 2, 3, 4].map((i) => (
                    <span
                      key={i}
                      className={`h-1 flex-1 skew-x-[-20deg] ${
                        i <= step ? (s.fading ? 'bg-[#f59e0b]' : 'bg-[var(--hud)] shadow-[0_0_5px_var(--hud)]') : 'bg-white/10'
                      }`}
                    />
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      {fading > 0 && (
        <p className="relative mt-2 font-mono text-[9.5px] uppercase tracking-[0.15em] text-[#f59e0b]">▲ Fading: answer a few questions on it soon</p>
      )}
    </div>
  );
}
