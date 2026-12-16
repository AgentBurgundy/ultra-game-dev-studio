import type { ReactNode } from 'react';

export const fmt = (n: number) => n.toLocaleString();
export const usd = (n: number) => '$' + (n >= 1 ? n.toFixed(2) : n.toFixed(4));
export const short = (s: string, n = 34) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export const SEGMENTS = ['#6ea8ff', '#4ec9a5', '#e0b055', '#c084fc', '#f0705f', '#4fd1c5'];

export const AGENT_TINT: Record<string, string> = {
  mcode: '#7c9cff',
  claude: '#e08b5b',
  codex: '#4ec9a5',
  grok: '#dedbf7',
  gemini: '#8db8ff',
  deepseek: '#779dff',
  ollama: '#f6ca81',
  magnitude: '#c9a0ff',
};
export const tintFor = (id: string) => AGENT_TINT[id] ?? '#8b94a3';

export const POLICIES = [
  { id: 'allow', label: 'auto-allow' },
  { id: 'ask', label: 'ask me' },
  { id: 'deny', label: 'auto-deny' },
];

export const ICONS = {
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  cpu: 'M9 9h6v6H9zM4 9h2M4 15h2M18 9h2M18 15h2M9 4v2M15 4v2M9 18v2M15 18v2',
  send: 'M4 12l16-8-6 16-2-6z',
  refresh: 'M20 11a8 8 0 1 0-2.6 6.5M20 5v6h-6',
  plug: 'M9 3v6M15 3v6M6 9h12v3a6 6 0 0 1-12 0zM12 18v3',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  coins:
    'M4 8c0-2.2 3.6-4 8-4s8 1.8 8 4-3.6 4-8 4-8-1.8-8-4zM4 8v8c0 2.2 3.6 4 8 4s8-1.8 8-4V8',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13',
  spark: 'M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z',
  check: 'M4 12.5l5 5L20 6.5',
  power: 'M12 3v9M6.5 7.5a8 8 0 1 0 11 0',
  x: 'M6 6l12 12M18 6L6 18',
  warn: 'M12 4l9 16H3zM12 10v4M12 17.2v.3',
};

export function Icon({ d, size = 15 }: { d: string; size?: number }) {
  return (
    <svg
      className="ico"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

export function Field({ label, icon, children }: { label: string; icon?: string; children: ReactNode }) {
  return (
    <div className="field">
      <span className="flabel">
        {icon ? <Icon d={icon} size={12} /> : null}
        {label}
      </span>
      {children}
    </div>
  );
}

export function Segmented({
  label,
  icon,
  value,
  options,
  onPick,
}: {
  label: string;
  icon?: string;
  value?: string;
  options: { id: string; label: string }[];
  onPick: (id: string) => void;
}) {
  return (
    <Field label={label} icon={icon}>
      <div className="seg">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            className={value === o.id ? 'on' : ''}
            onClick={() => onPick(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </Field>
  );
}
