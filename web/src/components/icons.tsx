/* A small line-icon set on a 20px grid at 1.7 stroke, close to SF Symbols'
   regular weight so icons and system text share the same visual weight. */
import type { SVGProps } from 'react';

const base = (d: string) => (props: SVGProps<SVGSVGElement>) => (
  <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d={d} /></svg>
);

export const IconHistory = base('M3.5 10a6.5 6.5 0 1 0 2-4.7M3.5 3.5v3h3M10 6.5V10l2.5 1.5');
export const IconExport = base('M10 3v9M6.5 8.5 10 12l3.5-3.5M4 14.5v1A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-1');
export const IconSidebar = base('M4.5 3.5h11A1.5 1.5 0 0 1 17 5v10a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 15V5a1.5 1.5 0 0 1 1.5-1.5zM12.5 3.5v13');
export const IconCompose = base('M9 4H5.5A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16h9a1.5 1.5 0 0 0 1.5-1.5V11M14.2 3.3a1.5 1.5 0 0 1 2.1 2.1L10 11.7 7.5 12.5l.8-2.5z');
export const IconCopy = base('M7 7V4.5A1.5 1.5 0 0 1 8.5 3h7A1.5 1.5 0 0 1 17 4.5v7a1.5 1.5 0 0 1-1.5 1.5H13M4.5 7h7A1.5 1.5 0 0 1 13 8.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 15.5v-7A1.5 1.5 0 0 1 4.5 7z');
export const IconCheck = base('M4.5 10.5 8 14l7.5-8');
export const IconThumbUp = base('M6.5 9 9.5 3.5c1.1 0 2 .9 2 2V8h3.6a1.5 1.5 0 0 1 1.5 1.8l-1.2 5.5a1.5 1.5 0 0 1-1.5 1.2H6.5zM6.5 9h-2a1 1 0 0 0-1 1v5.5a1 1 0 0 0 1 1h2');
export const IconThumbDown = base('M13.5 11 10.5 16.5c-1.1 0-2-.9-2-2V12H4.9a1.5 1.5 0 0 1-1.5-1.8l1.2-5.5a1.5 1.5 0 0 1 1.5-1.2h7.4zM13.5 11h2a1 1 0 0 0 1-1V4.5a1 1 0 0 0-1-1h-2');
export const IconRetry = base('M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3h-3');
export const IconClose = base('M5 5l10 10M15 5 5 15');
export const IconArrowUp = base('M10 16V4M5 9l5-5 5 5');
export const IconDrive = base('M4 5.5h3v9H4zM13 5.5h3v9h-3zM7 10h6');
export const IconBug = base('M7 7.5a3 3 0 0 1 6 0M6.5 8.5h7v3.5a3.5 3.5 0 0 1-7 0zM3.5 10h3M13.5 10h3M4.5 15l2.3-1.5M15.5 15l-2.3-1.5M4.5 5.5 7 7.5M15.5 5.5 13 7.5');
export const IconCode = base('M7 6 3 10l4 4M13 6l4 4-4 4M11 4 9 16');
export const IconBook = base('M4 4.5A1.5 1.5 0 0 1 5.5 3H16v12H5.5A1.5 1.5 0 0 0 4 16.5zM4 16.5A1.5 1.5 0 0 0 5.5 18H16v-3');
export const IconAlert = base('M10 3.5 17.5 16.5h-15zM10 8.5v3.5M10 14.5v.01');
export const IconPaperclip = base('M15.5 9.5 10 15a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3l-6 6a1.2 1.2 0 0 1-1.7-1.7l5.4-5.4');
export const IconRobot = base('M6 7h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM10 7V4.5M8 11v.01M12 11v.01M2.5 11v2M17.5 11v2');
