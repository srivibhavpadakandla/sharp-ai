// Shiny text, after React Bits' ShinyText: a light band sweeps across the
// letters. Pure CSS, so it costs nothing while it runs and stops under
// reduced motion (see bits.css).
import './bits.css';

export default function ShinyText({ text, className = '', speed = 2.4 }: {
  text: string; className?: string; speed?: number;
}) {
  return <span className={`shiny-text ${className}`} style={{ animationDuration: `${speed}s` }}>{text}</span>;
}
