import { useEffect, useState } from "react";
import { useSpring } from "framer-motion";
import { formatMoney, toNumber } from "../../lib/format";

/**
 * Smooth spring-interpolated numeric counter for monetary amounts & percentages.
 * Uses tabular-nums to avoid layout jitter during animations.
 */
export default function AnimatedCounter({
  value,
  mode = "currency",
  className = "",
  prefix = "",
  suffix = "",
}) {
  const target = toNumber(value);
  const spring = useSpring(target, {
    stiffness: 140,
    damping: 24,
    mass: 0.7,
  });
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    spring.set(target);
  }, [spring, target]);

  useEffect(() => {
    const unsubscribe = spring.on("change", (latest) => {
      setDisplay(latest);
    });
    return () => unsubscribe();
  }, [spring]);

  let formatted = "";
  if (mode === "currency") {
    formatted = formatMoney(display);
  } else if (mode === "percent") {
    formatted = `${display.toFixed(1)}%`;
  } else {
    formatted = Math.round(display).toString();
  }

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
