const PIECES = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  left: `${(i * 17) % 100}%`,
  delay: `${(i % 5) * 0.08}s`,
  color: i % 3 === 0 ? '#14C8A5' : i % 3 === 1 ? '#F59E0B' : '#38BDF8',
}));

export function ConfettiBurst({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden z-20">
      {PIECES.map((p) => (
        <span
          key={p.id}
          className="absolute top-0 w-2 h-3 rounded-xs animate-confetti"
          style={{ left: p.left, animationDelay: p.delay, backgroundColor: p.color }}
        />
      ))}
    </div>
  );
}
