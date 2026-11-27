/* eslint-disable @next/next/no-img-element */
/** A token's logo, or a generated avatar (gradient from the mint + ticker initials) when it has none. */
export function TokenAvatar({ image, symbol, mint, size = 44, className = "" }: { image?: string | null; symbol?: string | null; mint: string; size?: number; className?: string }) {
  const style = { width: size, height: size };
  if (image) return <img src={image} alt={symbol ?? ""} style={style} className={`shrink-0 rounded-full object-cover ring-1 ring-line ${className}`} />;
  let h = 0;
  for (const c of mint) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  const label = (symbol ?? mint).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase();
  return (
    <span
      style={{ ...style, background: `linear-gradient(135deg, hsl(${hue} 95% 58%), hsl(${(hue + 50) % 360} 95% 48%))`, fontSize: size * 0.36 }}
      className={`grid shrink-0 place-items-center rounded-full font-bold text-white ring-1 ring-line ${className}`}
    >
      {label}
    </span>
  );
}
