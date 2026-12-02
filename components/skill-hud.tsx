import { LEVELS, type Level } from '@/lib/mastery';

// Someone's skill levels at a glance: a ring for their overall level, a radar
// of every skill, and a list of each one. Levels only, never percentages
// (staff see levels; managers get numbers in reports).
//
// Drawn in the site's own style: the brand ink colour (which follows light and
// dark mode), the normal font, and rounded bars like the rest of the home page.
// Amber marks a fading skill, a status colour that is the same on every site.
// The ring and radar animate in once (globals.css .hud-arc, .hud-grow); that
// stops for prefers-reduced-motion.

export type HudSkill = { id: string; name: string; level: Level; fading: boolean };

const AMBER = '#d97706';
const short = (s: string, n = 20) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function Ring({ level }: { level: Level }) {
  const step = LEVELS[level].step;
  const r = 40;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 100 100" className="h-24 w-24 shrink-0" aria-hidden="true">
      <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" className="text-gray-200" strokeWidth="9" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        stroke="var(--brand-ink)"
        strokeWidth="9"
        strokeLinecap="round"
        strokeDasharray={`${(step / 4) * c} ${c}`}
        transform="rotate(-90 50 50)"
        className="hud-arc"
        style={{ '--hud-len': `${c}` } as React.CSSProperties}
      />
      {/* Small gaps mark the four levels. */}
      {[0, 1, 2, 3].map((q) => (
        <line key={q} x1="50" y1="4" x2="50" y2="15" transform={`rotate(${q * 90} 50 50)`} stroke="var(--surface)" strokeWidth="2.5" />
      ))}
      <text x="50" y="56" textAnchor="middle" className="fill-current text-[17px] font-semibold">
        {step}/4
      </text>
    </svg>
  );
}

function Radar({ skills }: { skills: HudSkill[] }) {
  const n = skills.length;
  const cx = 180;
  const cy = 120;
  const R = 84;
  const pt = (i: number, v: number) => {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2;
    return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v] as const;
  };
  // Every skill shows a sliver, so "not enough yet" still has a point.
  const val = (s: HudSkill) => Math.max(0.08, LEVELS[s.level].step / 4);
  return (
    <svg viewBox="-70 0 500 240" className="w-full max-w-[300px]" aria-hidden="true">
      {[1, 2, 3, 4].map((ring) => (
        <polygon
          key={ring}
          points={skills.map((_, i) => pt(i, ring / 4).join(',')).join(' ')}
          fill="none"
          stroke="currentColor"
          className="text-gray-200"
        />
      ))}
      {skills.map((_, i) => {
        const [x, y] = pt(i, 1);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="currentColor" className="text-gray-200" />;
      })}
      <polygon
        points={skills.map((s, i) => pt(i, val(s)).join(',')).join(' ')}
        fill="var(--brand-ink)"
        fillOpacity="0.18"
        stroke="var(--brand-ink)"
        strokeWidth="2"
        strokeLinejoin="round"
        className="hud-grow"
        style={{ transformOrigin: `${cx}px ${cy}px` }}
      />
      {skills.map((s, i) => {
        const [x, y] = pt(i, val(s));
        return <circle key={s.id} cx={x} cy={y} r="3.5" fill={s.fading ? AMBER : 'var(--brand-ink)'} />;
      })}
      {skills.map((s, i) => {
        const [x, y] = pt(i, 1.16);
        const anchor = Math.abs(x - cx) < 8 ? 'middle' : x > cx ? 'start' : 'end';
        return (
          <text key={s.id} x={x} y={y + 4} textAnchor={anchor} fill={s.fading ? AMBER : 'currentColor'} className={`text-[12px] ${s.fading ? '' : 'text-gray-600'}`}>
            {short(s.name)}
          </text>
        );
      })}
    </svg>
  );
}

export function SkillHud({ overall, skills }: { overall: Level; skills: HudSkill[]; sample?: boolean }) {
  const fading = skills.filter((s) => s.fading).length;
  return (
    <div className="grid items-center gap-x-6 gap-y-3 [grid-template-columns:auto_minmax(0,1fr)] md:[grid-template-columns:auto_minmax(0,0.9fr)_minmax(0,1fr)]">
      <div className="flex flex-col items-center">
        <Ring level={overall} />
        <p className="mt-1 text-sm font-semibold">{LEVELS[overall].label}</p>
      </div>
      {skills.length >= 3 && (
        <div className="hidden justify-center md:flex">
          <Radar skills={skills} />
        </div>
      )}
      <ul className="space-y-2.5">
        {skills.map((s) => {
          const step = LEVELS[s.level].step;
          return (
            <li key={s.id}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className={`truncate font-medium ${s.fading ? 'text-amber-800' : ''}`}>
                  {s.name}
                  {s.fading && <span className="ml-1.5 text-xs font-normal">fading</span>}
                </span>
                <span className="shrink-0 text-xs text-gray-600">{LEVELS[s.level].label}</span>
              </div>
              <span className="mt-1 flex gap-1" aria-hidden="true">
                {[1, 2, 3, 4].map((i) => (
                  <span
                    key={i}
                    className={`h-1.5 flex-1 rounded-full ${i <= step ? (s.fading ? 'bg-amber-500' : 'bg-brand-ink') : 'bg-gray-200'}`}
                  />
                ))}
              </span>
            </li>
          );
        })}
        {fading > 0 && (
          <li className="pt-1 text-xs text-amber-800">
            Fading means you haven&apos;t answered questions on it lately. A 60-second drill helps.
          </li>
        )}
      </ul>
    </div>
  );
}
