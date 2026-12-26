export function FolioLogo({ className = "w-7 h-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="7"
        className="fill-zinc-950 dark:fill-zinc-100 stroke-zinc-800 dark:stroke-zinc-300"
        strokeWidth="1.2"
      />
      <path
        d="M9.5 8.5H22.5V11.8H13V15.5H20.2V18.6H13V23.5H9.5V8.5Z"
        className="fill-white dark:fill-zinc-950"
      />
      <rect x="19" y="19.5" width="4" height="4" rx="1" className="fill-indigo-500" />
    </svg>
  );
}
