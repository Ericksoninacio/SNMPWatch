import { motion } from "framer-motion";
import { Activity } from "lucide-react";

interface AnimatedLogoProps {
  /** Tamanho do container em px (define a altura e largura do quadrado). */
  size?: number;
  /**
   * layoutId único para a transição compartilhada.
   * Use o mesmo valor na tela de login e no header do dashboard.
   */
  layoutId?: string;
  /** Ícone interno. Default: Activity (o que o SNMPWatch usa). */
  icon?: React.ReactNode;
  /** Classes extras para o container. */
  className?: string;
}

/**
 * Logo reutilizável do SNMPWatch com suporte a shared layout animation
 * via framer-motion. Use o mesmo `layoutId` na tela de login e no header
 * do dashboard para que o Framer Motion interpole posição e tamanho
 * entre as duas telas durante a transição.
 */
export function AnimatedLogo({
  size = 48,
  layoutId,
  icon,
  className = "",
}: AnimatedLogoProps) {
  const iconSize = Math.round(size * 0.5);

  return (
    <motion.div
      layoutId={layoutId}
      layout
      className={`flex items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30 ${className}`}
      style={{ width: size, height: size }}
      transition={{
        layout: {
          type: "spring",
          stiffness: 180,
          damping: 26,
          duration: 0.7,
        },
      }}
    >
      {icon ?? <Activity size={iconSize} />}
    </motion.div>
  );
}