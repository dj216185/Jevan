import { motion } from "framer-motion";
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion.js";

export function FolioTurn({ direction = 1 }: { direction?: number }): JSX.Element | null {
  const reduced = usePrefersReducedMotion();
  if (reduced) return null;
  const turn = direction > 0 ? -178 : 178;
  return <motion.div
    aria-hidden="true"
    className="turning-leaf"
    data-direction={direction > 0 ? "forward" : "backward"}
    style={{ transformOrigin: direction > 0 ? "left center" : "right center" }}
    initial={{ transform: "rotateY(0deg)", opacity: 1 }}
    animate={{ transform: `rotateY(${turn}deg)`, opacity: [1, 1, 1, 0] }}
    transition={{
      duration: .8,
      ease: [.77, 0, .175, 1],
      opacity: { times: [0, .72, .94, 1], duration: .8 },
    }}
  >
    <span className="turning-leaf-face turning-leaf-front" />
    <span className="turning-leaf-face turning-leaf-back" />
    <span className="turning-leaf-edge" />
  </motion.div>;
}
