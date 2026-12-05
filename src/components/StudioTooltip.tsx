import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface TooltipInfo {
  title: string;
  description: string;
  effect?: string;
}

interface HoverGuideContextValue {
  activeTip: TooltipInfo | null;
  setActiveTip: (tip: TooltipInfo | null) => void;
}

const HoverGuideContext = createContext<HoverGuideContextValue>({
  activeTip: null,
  setActiveTip: () => {},
});

export const HoverGuideProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeTip, setActiveTip] = useState<TooltipInfo | null>(null);
  return (
    <HoverGuideContext.Provider value={{ activeTip, setActiveTip }}>
      {children}
    </HoverGuideContext.Provider>
  );
};

export function useHoverGuide() {
  return useContext(HoverGuideContext);
}

interface StudioTooltipProps {
  title: string;
  description: string;
  effect?: string;
  children: React.ReactElement;
  placement?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
}

/**
 * Portal-rendered, zero-clipping hover/focus tooltip that explains in plain language
 * what a button, slider, or studio setting does and how changing it affects the voiceover.
 */
export const StudioTooltip: React.FC<StudioTooltipProps> = ({
  title,
  description,
  effect,
  children,
  placement = 'top',
  className = 'inline-flex max-w-full',
}) => {
  const { setActiveTip } = useHoverGuide();
  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; actualPlacement: 'top' | 'bottom' }>({
    top: 0,
    left: 0,
    actualPlacement: 'top',
  });
  const triggerRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<number | null>(null);

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const tooltipWidth = 272;
    const margin = 10;

    let left = rect.left + rect.width / 2 - tooltipWidth / 2;
    left = Math.max(margin, Math.min(window.innerWidth - tooltipWidth - margin, left));

    const preferBottom = placement === 'bottom' || rect.top < 120;
    const top = preferBottom ? rect.bottom + 8 : rect.top - 8;

    setCoords({
      top,
      left,
      actualPlacement: preferBottom ? 'bottom' : 'top',
    });
  };

  const handleEnter = () => {
    setActiveTip({ title, description, effect });
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      computePosition();
      setVisible(true);
    }, 140);
  };

  const handleLeave = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setVisible(false);
    setActiveTip(null);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <span
      ref={triggerRef}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      onFocus={handleEnter}
      onBlur={handleLeave}
      className={className}
    >
      {children}
      {visible &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: '264px',
              transform: coords.actualPlacement === 'top' ? 'translateY(-100%)' : 'translateY(0)',
            }}
            className="z-[9999] pointer-events-none bg-[#161b26] border border-[#3a4560] rounded-md px-3 py-2.5 shadow-2xl text-left"
          >
            <div className="text-xs font-semibold text-white leading-snug">{title}</div>
            <p className="text-[11px] text-[#c3cde0] mt-1 leading-relaxed">{description}</p>
            {effect && (
              <div className="mt-1.5 pt-1.5 border-t border-[#262f42] text-[11px] text-[#9bb0ff] leading-snug">
                {effect}
              </div>
            )}
          </div>,
          document.body
        )}
    </span>
  );
};
