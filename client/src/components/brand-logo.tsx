/**
 * Healthy Habits Tracker primary mark — Concept B "Leaf H + check",
 * chosen by Niyi on 2026-12-13. Decorative by default because adjacent
 * visible text names the product; pass `label` only when used standalone.
 */
export function BrandLogo({
  className = "h-8 w-8",
  label,
}: {
  className?: string;
  label?: string;
}) {
  return (
    <img
      src="/brand/logo.svg"
      alt={label ?? ""}
      aria-hidden={label ? undefined : true}
      className={`${className} shrink-0 object-contain`}
      width={512}
      height={512}
      decoding="async"
    />
  );
}
