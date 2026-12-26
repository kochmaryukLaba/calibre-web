import type { ReactNode } from 'react';

/** Short notice at the bottom of the screen, with one optional action. */
export function Toast({
  children,
  action,
  onAction,
}: {
  children: ReactNode;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-5 z-30 mx-auto flex w-fit items-center gap-4 rounded-[8px] border border-line bg-raised px-4 py-2 text-sm text-text shadow-2xl"
    >
      <span className="py-1.5">{children}</span>
      {action && (
        <button
          type="button"
          onClick={onAction}
          className="cursor-pointer py-1.5 font-medium text-brass hover:underline"
        >
          {action}
        </button>
      )}
    </div>
  );
}
