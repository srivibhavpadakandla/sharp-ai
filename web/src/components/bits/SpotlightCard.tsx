// Spotlight card, after React Bits' SpotlightCard: a soft light follows the
// pointer inside the card. Rendered as a button because every use here is one.
import { useRef, type ReactNode } from 'react';
import './bits.css';

export default function SpotlightCard({ children, className = '', onClick, disabled }: {
  children: ReactNode; className?: string; onClick?: () => void; disabled?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const move = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--sx', `${e.clientX - r.left}px`);
    el.style.setProperty('--sy', `${e.clientY - r.top}px`);
  };
  return <button ref={ref} type="button" className={`spotlight-card ${className}`}
    onPointerMove={move} onClick={onClick} disabled={disabled}>{children}</button>;
}
