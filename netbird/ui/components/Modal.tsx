import type { ReactNode } from 'react';

export default function Modal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-center justify-center bg-hud-bg/70 p-4">
      <div className="flex max-h-full w-full max-w-lg flex-col gap-3 overflow-auto rounded-md border border-hud-accent bg-hud-surface p-4 text-hud-text shadow-hud-glow">
        <h3 className="text-hud-primary">{title}</h3>
        {children}
      </div>
    </div>
  );
}
